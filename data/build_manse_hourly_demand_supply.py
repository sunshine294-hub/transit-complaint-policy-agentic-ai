"""Compare actual stop-hour demand with recorded service, without allocating passengers."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

from bs4 import BeautifulSoup
from shapely.geometry import Point, shape
from shapely.ops import unary_union

DATA = Path(__file__).resolve().parent
OUT = DATA / '만세구_시간대별_수요공급_분석'
CARD = DATA / 'followup/card/new_public_20261125'
SERVICE = DATA / 'followup/service/new_public_20261125'
REGISTRY = DATA / 'followup/service/manse_route_registry_20261125'
DEMAND_FILES = sorted(CARD.glob('stcis_h404_corridor_stop_hour_*.csv'))
SERVICE_PREFIXES = ['gbis_h404', 'gbis_connections', 'gbis_manse_samples']
BOUNDARY = DATA / 'geography/manse_gu_boundary_2026-10-01.geojson'
inputs = set()


def read(path):
    inputs.add(path)
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def write(name, rows, fields=None):
    assert rows or fields, name
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields or list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def query_key(r):
    return r['service_date'], r['route_id'], r['station_id'], int(r['stop_sequence'])


def event_key(r):
    return r['service_date'], r['routeId'], r['stationId'], int(r['staOrder'])


def parse_time(text):
    if not text:
        return None
    return datetime.fromisoformat(text)


def verify_demand(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[(r['service_date'], r['ars'])].append(r)
    for (day, ars), group in groups.items():
        source = CARD / 'stcis' / f'{ars}_{day}.source.html'
        inputs.add(source)
        doc = BeautifulSoup(source.read_bytes(), 'html.parser')
        name, actual_ars, actual_day = list(doc.select_one('#firstcol').stripped_strings)
        assert (actual_ars, actual_day[:10]) == (ars, day)
        assert len(group) == 24 and {int(r['hour']) for r in group} == set(range(24))
        hours = [c.get_text(strip=True) for c in doc.select('#table_header td[colspan="2"]')]
        if not hours:
            hours = [c.get_text(strip=True) for c in doc.select('td[colspan="2"].header_style')]
        values = [c.get_text(strip=True).replace(',', '') for c in doc.select('#table_div tr#firstTr td')]
        assert len(hours) == 24 and len(values) == 48
        by_hour = {r['hour']: r for r in group}
        for i, hour in enumerate(hours):
            assert by_hour[hour]['boardings'] == values[i * 2]
            assert by_hour[hour]['alightings'] == values[i * 2 + 1]
            assert by_hour[hour]['station_name'] == name


def main():
    OUT.mkdir(exist_ok=True)
    demand = [r for p in DEMAND_FILES for r in read(p)]
    verify_demand(demand)
    additional = OUT / '추가수집_20261127/ui_payload_retry/stcis_stop_hour_verified.csv'
    merged = {(r['service_date'], r['gbis_station_id'], r['hour']): r for r in demand}
    additional_count = 0
    duplicate_demand_rows = 0
    if additional.exists():
        from collect_manse_stop_hourly import parse_report
        new_rows = read(additional)
        groups = defaultdict(list)
        for r in new_rows:
            groups[(r['service_date'], r['stcis_station_id'])].append(r)
        for (day, stcis_id), group in groups.items():
            source = additional.parent / 'raw' / f'{stcis_id}_{day}.html'
            inputs.add(source)
            raw = source.read_bytes()
            first = group[0]
            choice = f'08|11100|{stcis_id}|41591|{first["station_name"]}|{first["ars"]}|1'
            parsed, status = parse_report(raw, choice)
            assert status == 'published' and len(parsed) == len(group) == 24
            actual = {r['hour']: r for r in parsed}
            assert len({r['gbis_station_id'] for r in group}) == 1
            for r in group:
                assert r['source_sha256'] == sha(source)
                assert all(str(actual[r['hour']][k]) == r[k] for k in ('boardings','alightings'))
                key = r['service_date'], r['gbis_station_id'], r['hour']
                if key in merged:
                    assert all(merged[key][k] == r[k] for k in ('boardings','alightings')), f'Conflicting source versions: {key}'
                    duplicate_demand_rows += 1
                else:
                    merged[key] = r
                    additional_count += 1
        demand = list(merged.values())
    assert len({(r['service_date'], r['gbis_station_id'], r['hour']) for r in demand}) == len(demand)
    stop_ids = {r['gbis_station_id'] for r in demand}
    metadata = {r['route_id']: r for r in read(REGISTRY / 'manse_route_terminal_service.csv')}
    sequence_rows = read(REGISTRY / 'manse_route_stations.csv')
    max_sequence = defaultdict(int)
    expected = defaultdict(dict)
    for r in sequence_rows:
        max_sequence[r['route_id']] = max(max_sequence[r['route_id']], int(r['stationSeq']))
        if r['stationId'] in stop_ids:
            expected[r['stationId']][(r['route_id'], int(r['stationSeq']))] = r
    assert set(expected).issubset(stop_ids)
    catalog_check = OUT / 'catalog_independent_check.json'
    if catalog_check.exists():
        inputs.add(catalog_check)
        independent = json.loads(catalog_check.read_text(encoding='utf-8'))
        global_keys = {(r['station_id'], r['route_id'], int(r['stop_sequence'])) for r in independent['catalog_keys']}
        checked_ids = {r['station_id'] for r in independent['catalog_keys']}
        assert global_keys == {(sid, rid, seq) for sid, keys in expected.items() if sid in checked_ids for rid, seq in keys}
        for name, evidence in independent['input_raw_bytes_hashes'].items():
            original = DATA.parent / name
            assert sha(original) == evidence['sha256']
            inputs.add(original)
    boundary_json = json.loads(BOUNDARY.read_text(encoding='utf-8'))
    inputs.add(BOUNDARY)
    boundary = unary_union([shape(f['geometry']) for f in boundary_json['features']])
    within = {}
    points = {}
    for sid, catalog in expected.items():
        values = {boundary.covers(Point(float(r['x']), float(r['y']))) for r in catalog.values()}
        assert len(values) == 1
        within[sid] = values.pop()
        first = next(iter(catalog.values()))
        points[sid] = float(first['x']), float(first['y'])
    if stop_ids - set(within):
        from openpyxl import load_workbook
        station_file = REGISTRY / 'GGD_StationInfo_M.xlsx'
        inputs.add(station_file)
        book = load_workbook(station_file, read_only=True, data_only=True)
        for sheet in book:
            sheet.reset_dimensions()
            iterator = sheet.iter_rows(values_only=True)
            headers = next(iterator)
            for values in iterator:
                item = dict(zip(headers, values))
                sid = str(item.get('STATION_ID', ''))
                if sid in stop_ids and sid not in within and item.get('X') and item.get('Y'):
                    points[sid] = float(item['X']), float(item['Y'])
                    within[sid] = boundary.covers(Point(*points[sid]))
        book.close()
    for sid in stop_ids - set(within):
        within[sid] = None

    # One archived query per date/route/stop/sequence. Reused archives cannot double the service.
    coverage, events = {}, defaultdict(list)
    duplicate_queries = 0
    ignored_duplicate_events = 0
    for prefix in SERVICE_PREFIXES:
        stem = prefix + '_2026-11-08_to_2026-11-24'
        new_keys = set()
        for r in read(SERVICE / (stem + '_coverage.csv')):
            if r['station_id'] not in stop_ids:
                continue
            key = query_key(r)
            if key in coverage:
                duplicate_queries += 1
                continue
            coverage[key] = dict(r, archive=stem)
            new_keys.add(key)
        for r in read(SERVICE / (stem + '.csv')):
            if r['stationId'] not in stop_ids:
                continue
            key = event_key(r)
            if key not in new_keys:
                ignored_duplicate_events += 1
                continue
            events[key].append(r)
    deduplicated_events = 0
    for key, records in events.items():
        signatures = {}
        for r in records:
            signature = tuple(r.get(f, '') for f in ('vehId', 'routeSeq', 'runSeq', 'arrivalDate', 'depatureDate'))
            signatures.setdefault(signature, r)
        deduplicated_events += len(records) - len(signatures)
        assert len(records) == int(coverage[key]['event_count'])
        events[key] = list(signatures.values())

    observed = []
    candidates = []
    route_hour = []
    day_keys = sorted({(r['service_date'], r['gbis_station_id']) for r in demand})
    route_day_cache = {}
    for day, sid in day_keys:
        for (rid, seq), catalog in sorted(expected[sid].items()):
            key = day, rid, sid, seq
            cov = coverage.get(key)
            arrivals, departures = [], []
            for r in events.get(key, []):
                a, d = parse_time(r['arrivalDate']), parse_time(r['depatureDate'])
                if a:
                    arrivals.append((a, r['vehId']))
                if d:
                    departures.append((d, r['vehId']))
            status = cov['status'] if cov else 'not_queried'
            route_day_cache[key] = status, arrivals, departures
            for hour in range(24):
                start = datetime.fromisoformat(day) + timedelta(hours=hour)
                end = start + timedelta(hours=1)
                align = hour >= 4
                route_hour.append(dict(일자=day, 정류소ID=sid, 정류소명=catalog['stationName'],
                    만세구내=int(within[sid]), 시간=hour, 노선ID=rid, 노선번호=metadata[rid]['routeName'],
                    정류소순번=seq, 노선최종순번여부=int(seq == max_sequence[rid]),
                    조회상태=status, 날짜시간대조상태='04~23시_실제시각대조' if align else '00~03시_날짜기준미확인',
                    도착기록수=sum(start <= t < end for t, _ in arrivals) if cov and align else '',
                    출발기록수=sum(start <= t < end for t, _ in departures) if cov and align else '',
                    원본이벤트수=cov['event_count'] if cov else '', 출처=cov['archive'] if cov else ''))

    for r in sorted(demand, key=lambda x: (x['service_date'], x['gbis_station_id'], int(x['hour']))):
        day, sid, hour = r['service_date'], r['gbis_station_id'], int(r['hour'])
        start = datetime.fromisoformat(day) + timedelta(hours=hour)
        end = start + timedelta(hours=1)
        catalog = expected[sid]
        statuses = Counter()
        arrivals, departures = {}, {}
        missing, no_records = [], []
        for rid, seq in sorted(catalog):
            status, aa, dd = route_day_cache[(day, rid, sid, seq)]
            statuses[status] += 1
            label = f'{metadata[rid]["routeName"]}({rid})#{seq}'
            if status == 'not_queried':
                missing.append(label)
            elif status != 'events_returned':
                no_records.append(label)
            for t, vehicle in aa:
                arrivals[(rid, vehicle, t)] = t
            for t, vehicle in dd:
                departures[(rid, vehicle, t)] = t
        queried = len(catalog) - statuses['not_queried']
        complete = bool(catalog) and statuses['events_returned'] == len(catalog)
        align = hour >= 4
        # A recorded gap needs two actual bounding departures; no first/last-edge extrapolation.
        times = sorted(set(departures.values()))
        gaps = [(a, b, (b - a).total_seconds() / 60) for a, b in zip(times, times[1:]) if a < end and b > start]
        gap = max(gaps, key=lambda x: x[2]) if gaps and align else None
        dep_count = sum(start <= t < end for t in departures.values()) if queried and align else ''
        arr_count = sum(start <= t < end for t in arrivals.values()) if queried and align else ''
        if not align:
            comparison = '00~03시_날짜기준미확인'
        elif not queried:
            comparison = '노선목록미연결' if not catalog else '동일일자_운행자료미수집'
        elif complete:
            comparison = '목록전부_이벤트반환_완전포착보장없음'
        else:
            comparison = '일부노선_미조회또는무기록응답'
        item = dict(일자=day, 요일=['월','화','수','목','금','토','일'][start.weekday()], 시간=hour,
            정류소ID=sid, 정류소ARS=r['ars'], 정류소명=r['station_name'], 만세구내=int(within[sid]) if within[sid] is not None else '',
            정류소전체_승차인원=int(r['boardings']), 정류소전체_하차인원=int(r['alightings']),
            목록상경유노선수=len({rid for rid, seq in catalog}), 목록상경유순번수=len(catalog),
            조회경유순번수=queried, 이벤트반환경유순번수=statuses['events_returned'],
            무기록응답경유순번수=statuses['no_records_returned'], 미조회경유순번수=statuses['not_queried'],
            관측도착기록수=arr_count, 관측출발기록수=dep_count, 대조상태=comparison,
            관측출발최대간격_분=round(gap[2], 3) if gap else '',
            간격시작=gap[0].isoformat(sep=' ', timespec='minutes') if gap else '',
            간격종료=gap[1].isoformat(sep=' ', timespec='minutes') if gap else '',
            미조회노선순번=';'.join(missing), 무기록응답노선순번=';'.join(no_records))
        observed.append(item)
        if within[sid] and complete and align and queried and int(r['boardings']) > 0 and gap and gap[2] >= 60:
            candidates.append(dict(item, 확인사유='승차수요관측_출발기록간격60분이상_정밀확인필요'))
    main_rows = [r for r in observed if r['만세구내'] == 1]
    reference_rows = [r for r in observed if r['만세구내'] == 0]
    unknown_location_rows = [r for r in observed if r['만세구내'] == '']
    write('정류소_시간대별_수요공급.csv', main_rows)
    write('관외_연결정류소_참고.csv', reference_rows)
    write('위치미확인_시간대수요.csv', unknown_location_rows, list(observed[0]))
    write('노선별_정류소별_시간대_운행기록.csv', route_hour)
    candidates.sort(key=lambda r: (-r['정류소전체_승차인원'], -r['관측출발최대간격_분'], r['일자'], r['정류소ID'], r['시간']))
    write('수요와_긴_운행기록간격_확인대상.csv', candidates, list(observed[0]) + ['확인사유'])

    # Keep route totals separate: they cover the full route, not this stop or this district.
    gits = [r for r in read(DATA / 'followup/card/manse_all_routes_20261125/gits_route_hour_2026-10_to_11.csv')
            if r['year_month'] == '2026-11' and r['route_id']]
    write('노선별_대표요일_시간대_이용량.csv', gits)
    scope = []
    observed_stops = {r['정류소ID'] for r in main_rows}
    known_dates = defaultdict(set)
    for r in main_rows:
        known_dates[r['정류소ID']].add(r['일자'])
    for r in read(DATA / '화성시_만세구.csv'):
        sid = r['정류소아이디']
        scope.append(dict(정류소ID=sid, 정류소명=r['정류소명'], 시간대수요상태='실제자료확보' if sid in observed_stops else '시간대자료미확보',
                          시간대수요확보일수=len(known_dates[sid]), 확보일자=';'.join(sorted(known_dates[sid]))))
    write('만세구_정류소별_자료확보범위.csv', scope)
    coverage_days = read(CARD / 'stcis_station_day_query_coverage.csv')
    coverage_rows=[dict(service_date=r['service_date'],ars=r['ars'],query_status=r['query_status'],
                        published_hour_count=r['published_hour_count'],source='기존표본',
                        source_sha256=r['sanitized_response_sha256'],error='') for r in coverage_days]
    new_coverage=additional.parent/'query_coverage.csv'
    if new_coverage.exists():
        for r in read(new_coverage):
            coverage_rows.append(dict(service_date=r['service_date'],ars=r['ars'],query_status=r['status'],
                                      published_hour_count=r['rows'],source='추가수집_20261127',
                                      source_sha256='',error=r['error']))
    write('정류소_일자별_수요조회상태.csv', coverage_rows)
    if (additional.parent/'summary.json').exists():
        inputs.add(additional.parent/'summary.json')
    assert len(main_rows) + len(reference_rows) + len(unknown_location_rows) == len(demand)
    assert len({(r['일자'], r['정류소ID'], r['시간']) for r in observed}) == len(demand)
    assert all(r['관측출발기록수'] == '' for r in observed if r['시간'] < 4)
    assert all(r['관측출발기록수'] == '' for r in observed if r['조회경유순번수'] == 0)
    assert all(r['미조회경유순번수'] == 0 and r['무기록응답경유순번수'] == 0 for r in candidates)
    stats = dict(관내정류소수=len(observed_stops), 관내시간행=len(main_rows), 관외시간행=len(reference_rows),
        추가수집으로확대된수요행수=additional_count, 중복수요동일값확인행수=duplicate_demand_rows,
        위치미확인시간행=len(unknown_location_rows),
        동일날짜시간대조행=sum(r['시간'] >= 4 and r['조회경유순번수'] > 0 for r in main_rows),
        목록전부이벤트반환시간행=sum(r['시간'] >= 4 and r['대조상태'].startswith('목록전부') for r in main_rows),
        확인대상시간행=len(candidates), 노선시간대이용량행=len(gits), 노선시간대이용량노선수=len({r['route_id'] for r in gits}),
        확인대상고유기록간격수=len({(r['일자'], r['정류소ID'], r['간격시작'], r['간격종료']) for r in candidates}),
        원본정류소범위=len(scope), 시간대수요미확보정류소수=sum(r['시간대수요상태'] == '시간대자료미확보' for r in scope),
        중복조회제외=duplicate_queries, 중복조회이벤트제외=ignored_duplicate_events, 완전동일이벤트제외=deduplicated_events)
    stats['inputs_sha256'] = {str(p.relative_to(DATA)): sha(p) for p in sorted(inputs)}
    (OUT / '검증결과.json').write_text(json.dumps(stats, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    make_report(stats, main_rows, candidates)
    make_plot(main_rows)
    print(json.dumps({k: v for k, v in stats.items() if k != 'inputs_sha256'}, ensure_ascii=False, indent=2))


def make_report(stats, rows, candidates):
    progress_file=OUT/'추가수집_20261127/ui_payload_retry/summary.json'
    progress=json.loads(progress_file.read_text(encoding='utf-8')) if progress_file.exists() else {}
    pages=progress.get('cached_picker_pages',0)
    verified_stops=progress.get('statuses',{}).get('published',0)
    failed_stops=progress.get('statuses',{}).get('request_error',0)
    lines = ['# 만세구 정류소 시간대 수요·운행기록 대조', '',
        '실제 정류소별 시간대 승하차에 같은 날짜·같은 정류소의 노선별 도착·출발 기록을 연결했습니다. 승하차를 노선에 배분하지 않았습니다.', '',
        '## 확인된 범위', '',
        f'- 관내 정류소 {stats["관내정류소수"]}곳, 시간대 수요 {len(rows):,}행입니다. 추가 수집은 2026-11-14 하루이며 기존 여러 날짜의 표본을 함께 보존했습니다.',
        f'- 새로 결합한 수요는 {stats["추가수집으로확대된수요행수"]:,}행이고, 기존 자료와 겹치는 {stats["중복수요동일값확인행수"]}행은 값이 같은지 확인한 뒤 한 번만 사용했습니다.',
        f'- 관외 수요 {stats["관외시간행"]:,}행은 참고 파일, 위치 미확인 {stats["위치미확인시간행"]:,}행은 별도 파일에 분리했습니다.',
        f'- 동일 날짜 운행기록을 대조한 관내 04~23시 행은 {stats["동일날짜시간대조행"]:,}개입니다.',
        f'- 기존 만세구 CSV의 1,194곳 중 시간대 수요가 없는 곳은 {stats["시간대수요미확보정류소수"]:,}곳입니다. 자료 부재를 수요 0으로 채우지 않았습니다.',
        f'- 별도 노선 시간대 이용량은 2026년 11월 {stats["노선시간대이용량노선수"]}개 노선 {stats["노선시간대이용량행"]:,}행입니다. 대표 수요일·토요일의 노선 전체 이용량으로 정류소 표에 복제하지 않았습니다.', '',
        '## 해석 방법', '',
        '`정류소_시간대별_수요공급.csv`의 승하차는 정류소 전체 이용량입니다. 출발·도착은 조회된 노선의 GBIS 기록 수입니다. 기록 수는 차량 정원, 실제 탑승 가능 좌석 또는 운행계획 대비 이행률이 아닙니다. 승객/출발 비율과 과밀·결행 판정은 산출하지 않았습니다.', '',
        '`조회경유순번수`와 `이벤트반환경유순번수`를 목록상 경유 순번 수와 비교해야 합니다. `목록전부_이벤트반환`도 기록의 완전 포착이나 과거 노선구성의 동일성을 보장하지 않습니다. 노선 목록 기준일은 2026-11-25입니다.', '',
        '바이오단지종점 정류소 233000295의 20-4 순번 28은 이 날짜의 보유 운행이력에 없습니다. 233000297의 20-3·20-4 등 일부 조회는 11월 8~9일 무기록 응답입니다. 미조회와 무기록 응답을 실제 미운행으로 바꾸지 않았습니다. H404 순번 124의 도착만 있는 기록은 출발로 대체하지 않았습니다.', '',
        '04~23시는 실제 이벤트의 날짜·시각과 수요 날짜를 대조했습니다. STCIS 표의 00~03시가 달력일인지 다음날 운행시간인지 확인되지 않아 그 시간의 공급 대조값은 공란으로 남겼습니다. 10월 수요에는 같은 날짜 운행이력이 없어 공급을 공란으로 남겼습니다. 다른 날짜·대표요일로 채우지 않았습니다.', '',
        '같은 노선·정류소·경유 순번·운행일의 중복 조회는 한 번만 사용했습니다. 정류소 합계에서는 같은 노선·차량·실제 출발시각의 반복을 제거했습니다. 도착과 출발을 더해 운행횟수로 세지 않았습니다.', '',
        '연속 출발 기록 두 개 사이의 간격만 계산했습니다. 그 간격이 해당 시간대와 겹치면 최대간격으로 기록합니다. 첫 기록 이전과 마지막 기록 이후의 대기시간은 추정하지 않았습니다. 여러 노선의 기록을 합친 간격은 어느 목적지로든 갈 수 있는 간격을 뜻하지 않습니다.', '',
        '## 정밀 확인 대상', '',
        '선별 조건은 관내, 04~23시, 목록상 모든 경유 순번의 같은 날짜 이벤트 반환, 승차수요 1명 이상, 해당 시간대와 겹치는 연속 출발기록 간격 60분 이상입니다. 60분은 탐색용 기준이며 법정·서비스 기준이 아닙니다. 기록 누락과 실제 승객 대기·탑승 여부는 별도 확인해야 합니다.', '',
        f'이 조건에 해당하는 시간대는 {len(candidates)}행이며, 서로 다른 기록 간격은 {stats["확인대상고유기록간격수"]}개입니다. 같은 출발 간격이 여러 시간대와 겹칠 수 있어 시간대 행 수를 독립적인 운행 공백 건수로 해석하지 않습니다.', '']
    for r in candidates[:10]:
        lines.append(f'- {r["일자"]} {r["시간"]:02d}시, {r["정류소명"]}({r["정류소ARS"]}): 정류소 전체 승차 {r["정류소전체_승차인원"]}명, 관측 출발 {r["관측출발기록수"]}건, 연속 기록 간격 {r["관측출발최대간격_분"]:g}분 ({r["간격시작"]}~{r["간격종료"]}).')
    lines += ['', '## 파일과 재현', '',
        '- `정류소_시간대별_수요공급.csv`: 관내 실제 수요와 운행기록 대조.',
        '- `노선별_정류소별_시간대_운행기록.csv`: 관내외 5곳의 노선·경유 순번별 공급 세부사항. 수요를 노선마다 반복 기재하지 않았습니다.',
        '- `수요와_긴_운행기록간격_확인대상.csv`: 위 기준에 따른 확인 목록.',
        '- `만세구_정류소별_자료확보범위.csv`: 기존 1,194곳의 시간대 수요 확보 여부.',
        '- `정류소_일자별_수요조회상태.csv`: 기존 표본과 추가 수집의 조회 상태입니다. 같은 정류소·날짜가 출처별로 반복될 수 있으며 독립 관측으로 합산하지 않습니다.',
        '- `관외_연결정류소_참고.csv`, `노선별_대표요일_시간대_이용량.csv`: 비교 범위가 다른 자료를 별도 보관.',
        '- `시간대_수요와_운행기록.png`: 11월 14일 관내 수요 상위 최대 6곳의 수요와 출발기록.',
        '- `검증결과.json`: 입력 SHA-256, 중복 처리와 행 수.', '',
        '프로젝트 루트에서 `python data/build_manse_hourly_demand_supply.py`를 실행합니다. 입력 원본을 수정하거나 외부 요청을 보내지 않습니다. CSV는 UTF-8 BOM입니다.', '',
        '수요 원본: `data/followup/card/new_public_20261125/stcis/`의 STCIS 정류장별 이용량 HTML 41개와 파생 CSV를 날짜·ARS·시간·값 전체 대조했습니다. 공급 원본은 `data/followup/service/new_public_20261125/`의 H404·연결편·만세구 대표 순번 이벤트 및 조회 범위 CSV입니다. 노선명·경유 순번은 `data/followup/service/manse_route_registry_20261125/`를 사용했습니다.', '',
        '## 추가 수집 실행 상태', '',
        f'초기 연결 시간 초과 이후 공식 HTTP 조회가 다시 응답했습니다. 공개 UI의 월 필드 형식과 선택 필드를 맞춘 재조회에서 실제 수치가 반환됐습니다. 공식 목록 135페이지 중 현재 {pages}페이지를 저장했고, 수요 조회 성공은 {verified_stops}곳, 현재 연결 오류 상태는 {failed_stops}곳입니다. 전역 수집은 완료되지 않았습니다. `추가수집_20261127/ui_payload_retry/`에 성공 원본과 실패 상태를 분리 저장했습니다. 오류 화면과 연결 실패를 수요 0으로 쓰지 않았습니다.', '',
        '보관된 공식 공개 UI는 정류장별 이용량 지표에서 한 정류장씩 선택하도록 제한합니다. 전역 확장에는 정류소별 순차 수집이 필요합니다. `data/ridership/stcis_openapi_20261127/manse_bus_stations.csv`의 정류장 목록은 탐색용 사전으로 활용할 수 있습니다. 이번 분석은 추가 API 키·개인 로그인·기관 신청을 수행하지 않았습니다.']
    (OUT / '분석결과.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def make_plot(rows):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.font_manager import FontProperties
    prop = FontProperties(fname='C:/Windows/Fonts/malgun.ttf')
    plt.rcParams['font.family'] = prop.get_name()
    plt.rcParams['axes.unicode_minus'] = False
    selected = [r for r in rows if r['일자'] == '2026-11-14' and r['시간'] >= 4]
    totals = Counter()
    for r in selected:
        totals[r['정류소ID']] += r['정류소전체_승차인원']
    station_ids = [sid for sid, _ in totals.most_common(6)]
    fig, axes = plt.subplots(len(station_ids), 2, figsize=(14, 3 * len(station_ids) + 1), sharex=True, squeeze=False)
    for idx, sid in enumerate(station_ids):
        group = sorted((r for r in selected if r['정류소ID'] == sid), key=lambda r: r['시간'])
        hours = [r['시간'] for r in group]
        axes[idx, 0].bar(hours, [r['정류소전체_승차인원'] for r in group], width=.7, color='#315a91', label='승차')
        axes[idx, 0].plot(hours, [r['정류소전체_하차인원'] for r in group], color='#bc5723', marker='.', label='하차')
        axes[idx, 0].set_title(f'{group[0]["정류소명"]} · ARS {group[0]["정류소ARS"]}', loc='left', fontsize=11)
        axes[idx, 0].set_ylabel('정류소 전체 이용량(명)')
        supply = [float(r['관측출발기록수']) if r['관측출발기록수'] != '' else float('nan') for r in group]
        axes[idx, 1].bar(hours, supply, width=.7, color='#338775')
        if all(r['관측출발기록수'] == '' for r in group):
            axes[idx,1].text(.5,.5,'같은 날짜 운행기록 미수집',ha='center',va='center',transform=axes[idx,1].transAxes)
        axes[idx, 1].set_ylabel('관측 출발 기록(건)')
        if not any(r['목록상경유순번수'] for r in group):
            supply_title='노선 목록 미연결'
        elif not any(r['조회경유순번수'] for r in group):
            supply_title='같은 날짜 운행자료 미수집'
        elif all(r['목록상경유순번수'] > 0 and r['이벤트반환경유순번수'] == r['목록상경유순번수'] for r in group):
            supply_title='목록상 전 순번 이벤트 반환'
        else:
            supply_title='일부 노선만 조회됨 · 전체 공급 아님'
        axes[idx, 1].set_title(supply_title, loc='left', fontsize=11)
        for ax in axes[idx]:
            ax.set_xticks(range(4, 24, 2))
            ax.grid(axis='y', alpha=.2)
            ax.set_axisbelow(True)
            ax.spines[['top', 'right']].set_visible(False)
    axes[0, 0].legend(frameon=False)
    axes[-1, 0].set_xlabel('시각(시)')
    axes[-1, 1].set_xlabel('실제 기록 시각(시)')
    fig.suptitle('2026-11-14 만세구 정류소 시간대별 수요와 운행기록', fontsize=17, y=.99)
    fig.text(.05, .018, '승하차는 모든 노선의 합계입니다. 출발은 GBIS 반환 기록이며 실제 운행의 완전 포착·수송 정원을 보장하지 않습니다.\n'
             '00~03시는 날짜 기준 미확인으로 제외했습니다. 두 열의 세로축 단위와 눈금은 서로 다릅니다.', fontsize=10)
    fig.tight_layout(rect=(0, .06, 1, .97))
    fig.savefig(OUT / '시간대_수요와_운행기록.png', dpi=160)
    plt.close(fig)


if __name__ == '__main__':
    main()
