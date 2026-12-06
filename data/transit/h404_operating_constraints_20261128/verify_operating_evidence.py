"""Independent raw-CSV counts and preserved unknown driver fields."""
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
report=json.loads((HERE/'verification.json').read_text(encoding='utf-8'))
source_counts=defaultdict(lambda:{'rows':0,'vehicles':set(),'bio':set(),'suwon':set()})
for source in report['input_sources']:
    path=ROOT/source['path']
    assert hashlib.sha256(path.read_bytes()).hexdigest()==source['sha256']
    for r in csv.DictReader(path.open(encoding='utf-8-sig')):
        d=source_counts[r['service_date']]; d['rows']+=1; d['vehicles'].add(r['vehId'])
        if r['depatureDate'] and r['staOrder'] in ('1','61'):
            d['bio' if r['staOrder']=='1' else 'suwon'].add((r['vehId'],r['routeSeq']))
daily=list(csv.DictReader((HERE/'daily_observed_operations.csv').open(encoding='utf-8-sig')))
for r in daily:
    d=source_counts[r['service_date']]
    assert int(r['observation_event_rows'])==d['rows']
    assert int(r['distinct_observed_vehicle_tokens'])==len(d['vehicles'])
    assert int(r['observed_biovalley_departures'])==len(d['bio'])
    assert int(r['observed_suwon_departures'])==len(d['suwon'])
    assert not r['actual_assigned_vehicle_count'] and not r['actual_driver_count']
for path in (HERE/'vehicle_direction_legs.csv',HERE/'observed_terminal_event_gaps.csv'):
    rows=list(csv.DictReader(path.open(encoding='utf-8-sig')))
    assert all(r['driver_rest_minutes']=='' for r in rows)
    assert all(r['vehicle_token'].startswith('vehicle_') for r in rows)
latest=next(r for r in daily if r['service_date']=='2026-11-27')
result={'status':'PASS','independent_daily_raw_count_checks':len(daily)*4,'driver_fields_remain_unknown':True,'latest_day':latest,'source_hashes_verified':len(report['input_sources']),'no_driver_rest_or_legality_inferred':True}
(HERE/'independent_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'status':'PASS','days':len(daily),'latest_day':latest['service_date'],'latest_vehicles':latest['distinct_observed_vehicle_tokens'],'latest_bio_departures':latest['observed_biovalley_departures'],'latest_suwon_departures':latest['observed_suwon_departures']}))
