"""Check demand against original dated HTML and verify exported evidence boundaries."""
import csv
import hashlib
import importlib.util
import json
import sys
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
sys.path.insert(0, str(ROOT / 'data'))
from collect_manse_stop_hourly import parse_report


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


spec = importlib.util.spec_from_file_location('original_demand', ROOT / 'data/build_manse_hourly_demand_supply.py')
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)
legacy = [r for p in original.DEMAND_FILES for r in original.read(p)]
original.verify_demand(legacy)
verified = {(r['service_date'], r['gbis_station_id'], str(int(r['hour']))): int(r['boardings']) for r in legacy}
additional_path = original.OUT / '추가수집_20261127/ui_payload_retry/stcis_stop_hour_verified.csv'
additional = read(additional_path)
groups = {}
for r in additional:
    groups.setdefault((r['service_date'], r['stcis_station_id']), []).append(r)
for (day, station), rows in groups.items():
    source = additional_path.parent / 'raw' / f'{station}_{day}.html'
    raw = source.read_bytes()
    first = rows[0]
    choice = f'08|11100|{station}|41591|{first["station_name"]}|{first["ars"]}|1'
    parsed, status = parse_report(raw, choice)
    assert status == 'published' and len(parsed) == len(rows) == 24
    by_hour = {str(int(r['hour'])): r for r in parsed}
    for r in rows:
        assert r['source_sha256'] == hashlib.sha256(raw).hexdigest()
        assert int(by_hour[str(int(r['hour']))]['boardings']) == int(r['boardings'])
        verified[(day, r['gbis_station_id'], str(int(r['hour'])))] = int(r['boardings'])
scenarios = read(OUT / 'station_demand_intensity_scenarios.csv')
for r in scenarios:
    assert verified[(r['service_date'], r['station_id'], r['hour'])] == int(r['observed_hour_boardings'])
    assert not r['observed_queue_people']
    if int(r['hour']) < 4:
        assert not r['observed_departures'] and not r['boardings_per_recorded_departure']
    if not r['observed_departures'] or int(r['observed_departures']) == 0:
        assert not r['boardings_per_recorded_departure']
seats = read(OUT / 'archived_remaining_seats.csv')
densities = read(OUT / 'h404_density_raw_events.csv')
assert len({tuple(r.values()) for r in seats}) == len(seats)
queries = read(OUT / 'query_coverage.csv')
selected_keys = set()
for q in queries:
    assert all(q[k] for k in ('route_id', 'service_date', 'station_id', 'stop_sequence'))
    if q['selected_for_extraction'] == '1':
        key = tuple(q[k] for k in ('service_date', 'route_id', 'station_id', 'stop_sequence'))
        assert key not in selected_keys
        selected_keys.add(key)
for r in seats + densities:
    assert all(r[k] for k in ('route_id', 'service_date', 'station_id', 'stop_sequence'))
    assert tuple(r[k] for k in ('service_date', 'route_id', 'station_id', 'stop_sequence')) in selected_keys
for r in seats:
    assert 'vehId' not in r and 'plateNo' not in r
    assert not r['remaining_seats'] or int(r['remaining_seats']) >= 0
for r in densities:
    assert r['route_id'] == '233000378' and r['interpretation'] == 'unverified_raw_code'
for line in (OUT / 'sanitized_source_events.jsonl').open(encoding='utf-8'):
    event = json.loads(line)['event']
    assert not ({'vehId', 'plateNo', 'plateNo1', 'plateNo2'} & set(event))
for item in json.loads((OUT / 'source_manifest.json').read_text(encoding='utf-8')):
    assert hashlib.sha256((ROOT / item['path']).read_bytes()).hexdigest() == item['sha256']
result = dict(status='PASS', query_rows=len(queries), selected_query_keys=len(selected_keys), incomplete_query_keys=0, event_query_key_mismatches=0, original_html_demand_rows_verified=len(legacy) + len(additional),
              exported_demand_rows_verified=len(scenarios), demand_supply_coverage=dict(Counter(r['supply_coverage_status'] for r in scenarios)),
              ratio_rows=sum(bool(r['boardings_per_recorded_departure']) for r in scenarios),
              gap_scenario_rows=sum(bool(r['uniform_boardings_in_gap_hour_overlap']) for r in scenarios),
              seat_observation_dates=sorted({r['service_date'] for r in seats}),
              seat_events=len(seats), h404_density_events=len(densities), queue_observations=0)
(OUT / 'independent_verification.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=False, indent=2))
