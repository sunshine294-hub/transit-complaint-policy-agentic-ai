"""Reproduce archived capacity evidence; never infer a current queue or route OD."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
DATA = ROOT / 'data'
ARCHIVES = sorted((DATA / 'followup/service/manse_all_routes_20261125').glob('*.jsonl'))
ARCHIVES += [DATA / 'transit/schedules/gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.jsonl']
DEMAND = DATA / '만세구_시간대별_수요공급_분석/정류소_시간대별_수요공급.csv'
REGISTRY = DATA / 'followup/service/manse_route_registry_20261125/manse_route_terminal_service.csv'


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def write_csv(name, rows):
    assert rows, name
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def valid_count(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def main():
    names = {r['route_id']: r['routeName'] for r in read_csv(REGISTRY)}
    seats, densities, queries, raw_rows = [], [], [], []
    seen = set()
    seen_queries = set()
    duplicate_queries = 0
    duplicate_events = 0
    for source in ARCHIVES:
        rel = source.relative_to(ROOT).as_posix()
        with source.open(encoding='utf-8-sig') as f:
            for line_number, line in enumerate(f, 1):
                query = json.loads(line)
                response = query.get('payload', {}).get('response', {})
                header = response.get('msgHeader') or {}
                events = (response.get('msgBody') or {}).get('pastArrivalList') or []
                events = [events] if isinstance(events, dict) else events
                params = parse_qs(urlsplit(query.get('url', '')).query)
                def metadata(primary, alternate, url_key):
                    values = [str(v) for v in (query.get(primary), query.get(alternate), (params.get(url_key) or [None])[0]) if v is not None and str(v) != '']
                    assert values and len(set(values)) == 1, (rel, line_number, primary, values)
                    return values[0]
                rid = metadata('routeId', 'route_id', 'routeId')
                day = metadata('sDay', 'service_date', 'sDay')
                station = metadata('stationId', 'station_id', 'stationId')
                sequence = metadata('staOrder', 'stop_sequence', 'staOrder')
                query_row = dict(route_id=rid, route_name=names.get(rid, ''), service_date=day,
                                 station_id=station, stop_sequence=sequence,
                                 provider_result_code=header.get('resultCode', ''), event_count=len(events),
                                 seat_field_count=sum('remainSeatCnt' in e for e in events),
                                 valid_seat_count=sum(valid_count(e.get('remainSeatCnt')) for e in events),
                                 density_field_count=sum('density' in e for e in events),
                                 fetched_at_kst=query.get('fetched_at_kst', ''), provider_query_time=header.get('queryTime', ''), source=rel, source_line=line_number)
                qkey = (day, rid, station, sequence)
                query_row['selected_for_extraction'] = int(qkey not in seen_queries)
                queries.append(query_row)
                if qkey in seen_queries:
                    duplicate_queries += 1
                    continue
                seen_queries.add(qkey)
                for e in events:
                    assert str(e.get('routeId', '')) == rid and str(e.get('stationId', '')) == station and str(e.get('staOrder', '')) == sequence, (rel, line_number, 'event_query_key_mismatch')
                    assert str(e.get('infotm')) == day.replace('-', ''), (rel, line_number, 'event_query_date_mismatch')
                    signature = (day, str(e.get('routeId')), str(e.get('stationId')), str(e.get('staOrder')),
                                 str(e.get('vehId')), str(e.get('routeSeq')), str(e.get('runSeq')),
                                 e.get('arrivalDate'), e.get('depatureDate'), e.get('RArrivalDate'))
                    if signature in seen:
                        duplicate_events += 1
                        continue
                    seen.add(signature)
                    rid = str(e.get('routeId', rid))
                    timestamp = e.get('arrivalDate') or e.get('depatureDate') or e.get('RArrivalDate') or ''
                    hour = datetime.fromisoformat(timestamp).hour if timestamp else ''
                    # Vehicle identifiers are replaced by a nonreversible group token; no plate numbers copied.
                    token = hashlib.sha256(('capacity-audit-v1|' + str(e.get('vehId'))).encode()).hexdigest()[:16] if e.get('vehId') is not None else ''
                    common = dict(route_id=rid, route_name=names.get(rid, ''), service_date=day,
                                  event_time=timestamp, clock_hour=hour, station_id=e.get('stationId', ''),
                                  stop_sequence=e.get('staOrder', ''), vehicle_token=token,
                                  route_sequence=e.get('routeSeq', ''), run_sequence=e.get('runSeq', ''),
                                  arrival_time=e.get('arrivalDate', ''), departure_time=e.get('depatureDate', ''),
                                  provider_rarrival_time=e.get('RArrivalDate', ''),
                                  fetched_at_kst=query.get('fetched_at_kst', ''), provider_query_time=header.get('queryTime', ''), source=rel, source_line=line_number,
                                  evidence_type='archived_observation_not_current')
                    if 'remainSeatCnt' in e:
                        value = e['remainSeatCnt']
                        seats.append(dict(common, remain_seat_raw=value, remaining_seats=value if valid_count(value) else '',
                                          value_status='reported_nonnegative_integer' if valid_count(value) else 'unknown_or_invalid'))
                    if rid == '233000378' and 'density' in e:
                        densities.append(dict(common, density_raw=e['density'], interpretation='unverified_raw_code'))
                    if 'remainSeatCnt' in e or rid == '233000378' and 'density' in e:
                        clean = {k: v for k, v in e.items() if k not in ('vehId', 'plateNo', 'plateNo1', 'plateNo2')}
                        raw_rows.append(dict(source=rel, source_line=line_number, service_date=day,
                                             vehicle_token=token, fetched_at_kst=query.get('fetched_at_kst', ''), event=clean))
    write_csv('archived_remaining_seats.csv', seats)
    write_csv('h404_density_raw_events.csv', densities)
    write_csv('query_coverage.csv', queries)
    grouped = Counter((r['service_date'], r['clock_hour'], str(r['density_raw'])) for r in densities)
    write_csv('h404_density_raw_distribution.csv', [dict(service_date=d, clock_hour=h, density_raw=v, event_count=n,
              interpretation='unverified_raw_code_not_passenger_count') for (d, h, v), n in sorted(grouped.items())])
    summary = defaultdict(Counter)
    for q in queries:
        if not q['selected_for_extraction']:
            continue
        g = summary[(q['route_id'], q['service_date'])]
        for key in ('event_count', 'seat_field_count', 'valid_seat_count', 'density_field_count'):
            g[key] += q[key]
        g['queried_points'] += 1
        g['points_with_seat_field'] += int(q['seat_field_count'] > 0)
    write_csv('route_day_coverage.csv', [dict(route_id=rid, route_name=names.get(rid, ''), service_date=d, **c)
              for (rid, d), c in sorted(summary.items())])
    with (OUT / 'sanitized_source_events.jsonl').open('w', encoding='utf-8') as f:
        for row in raw_rows:
            f.write(json.dumps(row, ensure_ascii=False) + '\n')
    demand = read_csv(DEMAND)
    scenarios = []
    for r in demand:
        boardings = int(r['정류소전체_승차인원'])
        count = r['관측출발기록수']
        observed_departures = int(count) if count != '' else None
        start = datetime.fromisoformat(r['일자']) + timedelta(hours=int(r['시간']))
        overlap = None
        if r['간격시작'] and r['간격종료'] and int(r['시간']) >= 4:
            a, b = datetime.fromisoformat(r['간격시작']), datetime.fromisoformat(r['간격종료'])
            overlap = max(0, (min(b, start + timedelta(hours=1)) - max(a, start)).total_seconds() / 60)
        scenarios.append(dict(service_date=r['일자'], hour=r['시간'], station_id=r['정류소ID'], station_name=r['정류소명'],
            demand_scope='all_routes_at_station_no_route_allocation', observed_hour_boardings=boardings,
            observed_departures=observed_departures if observed_departures is not None else '', supply_coverage_status=r['대조상태'],
            catalog_points=r['목록상경유순번수'], queried_points=r['조회경유순번수'], points_returning_events=r['이벤트반환경유순번수'],
            boardings_per_recorded_departure=round(boardings/observed_departures, 6) if observed_departures else '',
            uniform_boarding_scenario_15min=boardings/4, uniform_boarding_scenario_30min=boardings/2,
            recorded_gap_minutes=r['관측출발최대간격_분'], gap_start=r['간격시작'], gap_end=r['간격종료'],
            gap_overlap_with_hour_minutes=overlap if overlap is not None else '',
            uniform_boardings_in_gap_hour_overlap=round(boardings*overlap/60, 6) if overlap is not None else '',
            observed_queue_people='', scenario_assumption='uniform_served_boarding_intensity_not_arrival_rate_or_queue',
            source=DEMAND.relative_to(ROOT).as_posix()))
    write_csv('station_demand_intensity_scenarios.csv', scenarios)
    write_csv('station_demand_supply_source_snapshot.csv', demand)
    manifest = [dict(path=p.relative_to(ROOT).as_posix(), bytes=p.stat().st_size, sha256=digest(p))
                for p in ARCHIVES + [DEMAND, REGISTRY]]
    (OUT / 'source_manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    assert all(r['remaining_seats'] == '' or valid_count(r['remaining_seats']) for r in seats)
    assert all(r['route_id'] == '233000378' for r in densities)
    assert all(r['observed_queue_people'] == '' for r in scenarios)
    assert len(scenarios) == len(demand)
    result = dict(status='PASS', archived_seat_events=len(seats), archived_seat_routes=len({r['route_id'] for r in seats}),
                  h404_density_events=len(densities), query_rows=len(queries), duplicate_events_excluded=duplicate_events, duplicate_queries_excluded=duplicate_queries,
                  demand_scenario_rows=len(scenarios), stations=len({r['station_id'] for r in scenarios}),
                  days=sorted({r['service_date'] for r in scenarios}), current_observations_collected=0,
                  queue_observations_collected=0, note='Archives are historical; scenario values are not observed queues.')
    (OUT / 'verification.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
