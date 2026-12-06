"""Validate current-snapshot provenance, seat applicability, timings and de-identification."""
import csv
import hashlib
import json
import importlib.util
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parent
KST = timezone(timedelta(hours=9))


def read(name):
    with (OUT / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def check_identifiers(value):
    if isinstance(value, dict):
        assert not any(any(term in key.lower() for term in ('plateno', 'vehid', 'vehicleid', 'vehicleno')) for key in value)
        for child in value.values():
            check_identifiers(child)
    elif isinstance(value, list):
        for child in value:
            check_identifiers(child)


spec = importlib.util.spec_from_file_location('capacity_collector', OUT / 'collect.py')
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)
assert collector.count(0) == 0 and collector.count('0') == 0
assert all(collector.count(v) is None for v in (-1, '-1', '', None, True, 1.5))

logs = [json.loads(line) for line in (OUT / 'query_log.jsonl').open(encoding='utf-8')]
assert len(logs) == 40
by_source, station_requests = {}, defaultdict(list)
provider_clock_offsets = []
for log in logs:
    assert log['http_status'] == 200 and log['provider_result_code'] == 0
    assert 'serviceKey' not in log['url'] and 'appKey' not in log['url']
    raw = (OUT / log['sanitized_source']).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == log['sanitized_sha256']
    payload = json.loads(raw)
    check_identifiers(payload)
    items = payload['response']['msgBody']['busArrivalList'] or []
    items = [items] if isinstance(items, dict) else items
    by_source[log['sanitized_source']] = items
    requested, received = datetime.fromisoformat(log['requested_at_kst']), datetime.fromisoformat(log['response_at_kst'])
    provider = datetime.fromisoformat(log['provider_query_time']).replace(tzinfo=KST)
    offset = (provider - received).total_seconds()
    provider_clock_offsets.append(offset)
    assert abs(offset) < 10, 'provider clock differs materially from local collection clock'
    station_requests[log['station_id']].append(requested)
for times in station_requests.values():
    assert len(times) <= 2
    if len(times) == 2:
        assert (times[1] - times[0]).total_seconds() >= 60
targets = read('current_capacity.csv')
extras = read('extra_non_target_capacity.csv')
for row in targets + extras:
    assert row['remaining_seats'] == '' or int(row['remaining_seats']) >= 0
    if row['remaining_seats'] != '':
        assert row['prediction_present'] == '1' and row['seat_type_supported'] == '1'
        assert int(row['route_type']) in (11, 12, 14, 16, 17, 21, 22)
        assert row['predict_minutes'] != '' and float(row['predict_minutes']) >= 0
        source = next(item for item in by_source[row['sanitized_source']]
                      if str(item.get('routeId')) == row['route_id'] and str(item.get('staOrder')) == row['provider_stop_sequence'])
        assert float(source['remainSeatCnt' + row['candidate_index']]) == int(row['remaining_seats'])
for row in targets:
    assert row['provider_stop_sequence'] == row['catalog_stop_sequence']
    if row['route_id'] == '233000378':
        assert row['seat_type_supported'] == '0' and row['remaining_seats'] == ''
result = dict(status='PASS', queries=len(logs), stations=len(station_requests),
              two_round_stations=sum(len(times) == 2 for times in station_requests.values()),
              collection_start=min(log['requested_at_kst'] for log in logs),
              collection_end=max(log['response_at_kst'] for log in logs),
              valid_target_numeric_seat_rows=sum(row['remaining_seats'] != '' for row in targets),
              valid_target_numeric_seat_routes=len({row['route_id'] for row in targets if row['remaining_seats'] != ''}),
              valid_extra_numeric_seat_rows=sum(row['remaining_seats'] != '' for row in extras),
              target_raw_zero_values_preserved=sum(row['reported_remaining_seats'] == '0' for row in targets),
              h404_crowding_candidates=sum(row['route_id'] == '233000378' and row['crowding_category'] != '' for row in targets),
              provider_minus_local_seconds_min=min(provider_clock_offsets), provider_minus_local_seconds_max=max(provider_clock_offsets),
              independent_field_measurements=0, actual_queue_observations=0,
              http_date_used_for_freshness=False)
(OUT / 'independent_verification.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(result, indent=2))
