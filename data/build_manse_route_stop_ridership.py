"""Join the Manse-gu stop totals to archived route stop sequences, without allocation."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent
REGISTRY = DATA / 'followup/service/manse_route_registry_20261125'
INPUT = DATA / '화성시_만세구.csv'
SEQUENCES = REGISTRY / 'manse_route_stations.csv'
META = REGISTRY / 'manse_route_terminal_service.csv'
AUDIT = DATA / '화성시_만세구_정류소판정.csv'
OUTPUT = DATA / '화성시_만세구_노선별_정류소별.csv'
UNMATCHED = DATA / '화성시_만세구_노선미연결.csv'
SUMMARY = DATA / '화성시_만세구_노선별_정류소요약.csv'
COUNTS = ['승차인원합계', '최초승차인원수', '환승인원수', '하차인원합계']


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        return reader.fieldnames, list(reader)


def write(path, fields, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main():
    fields, demand = read(INPUT)
    metadata = {r['route_id']: r for r in read(META)[1]}
    towns = {r['정류소아이디']: r['읍면동'] for r in read(AUDIT)[1] if r['판정'] == '만세구'}
    stops = {r['정류소아이디']: r for r in demand}
    assert len(stops) == len(demand), 'Expected one source date per stop'
    sequences = [r for r in read(SEQUENCES)[1] if r['stationId'] in stops]
    assert len({(r['route_id'], r['stationSeq']) for r in sequences}) == len(sequences)
    assert all(r['mansegu_candidate_stop'] == '1' and r['explicit_nonboarding_label'] == '0' for r in sequences)
    assert not any(any(word in r['stationName'] for word in ('경유', '미정차', '미운행')) for r in sequences)
    stop_routes = defaultdict(set)
    for r in sequences:
        stop_routes[r['stationId']].add(r['route_id'])
    sequences.sort(key=lambda r: (r['route_id'], int(r['stationSeq'])))
    output = []
    for r in sequences:
        sid, rid = r['stationId'], r['route_id']
        source, meta = stops[sid], metadata[rid]
        item = dict(승하차기준일=source['일자'], 노선자료확보일='20261125',
                    노선ID=rid, 노선번호=meta['routeName'], 노선유형=meta['routeTypeName'],
                    운수사=meta['companyName'], 노선관할=meta['adminName'],
                    기점정류소=meta['startStationName'], 종점정류소=meta['endStationName'],
                    정류소순번=r['stationSeq'], 회차정류소순번=r['turnSeq'], 회차정류소여부=r['turnYn'],
                    정류소ID=sid, 정류소ARS=source['정류소ARS'], 정류소명=source['정류소명'],
                    GBIS정류소명=r['stationName'], 만세구읍면동=towns[sid],
                    경도=r['x'], 위도=r['y'], 정류소경유노선수=len(stop_routes[sid]))
        item.update({'정류소전체_' + k: source[k] for k in COUNTS})
        output.append(item)
    unmatched = [r for r in demand if r['정류소아이디'] not in stop_routes]
    write(OUTPUT, list(output[0]), output)
    write(UNMATCHED, fields, unmatched)
    summary = []
    for rid in sorted({r['route_id'] for r in sequences}):
        route_rows = [r for r in sequences if r['route_id'] == rid]
        meta = metadata[rid]
        summary.append(dict(노선ID=rid, 노선번호=meta['routeName'], 노선유형=meta['routeTypeName'],
                            운수사=meta['companyName'], 노선관할=meta['adminName'],
                            연결된만세구고유정류소수=len({r['stationId'] for r in route_rows}),
                            연결된만세구정류소경유행수=len(route_rows)))
    write(SUMMARY, list(summary[0]), summary)
    saved = read(OUTPUT)[1]
    assert len(saved) == len(sequences)
    for r in saved:
        source = stops[r['정류소ID']]
        assert all(r['정류소전체_' + k] == source[k] for k in COUNTS)
    assert {r['정류소ID'] for r in saved} | {r['정류소아이디'] for r in unmatched} == set(stops)
    report = dict(source_stops=len(stops), matched_stops=len(stop_routes), unmatched_stops=len(unmatched),
                  routes=len(summary), rows=len(saved), unique_route_stop_pairs=len({(r['노선ID'], r['정류소ID']) for r in saved}),
                  preserved_repeated_visits=len(saved) - len({(r['노선ID'], r['정류소ID']) for r in saved}),
                  inputs_sha256={str(p.relative_to(DATA)): hashlib.sha256(p.read_bytes()).hexdigest() for p in (INPUT, SEQUENCES, META, AUDIT)},
                  note='2026-11-25 노선 정류소 순서에 2025-06-01 정류소 전체 승하차를 ID로 연결. 노선별 실제 승하차 자료가 아니며 여러 노선/경유순번에 같은 값이 반복되므로 전체 행 합산 금지. 미연결 2행은 별도 보관.')
    (DATA / '화성시_만세구_노선별_처리결과.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
