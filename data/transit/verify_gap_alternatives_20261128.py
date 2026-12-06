"""Independent artifact checks: read saved evidence rather than importing its producers."""
import csv
import hashlib
import json
from collections import defaultdict, Counter
from datetime import datetime
from pathlib import Path
from statistics import median

HERE=Path(__file__).resolve().parent
OUT=HERE/'gap_alternatives_20261128'
OUT.mkdir(exist_ok=True)

def read(path):
    with path.open(encoding='utf-8-sig',newline='') as f:
        return list(csv.DictReader(f))

def js(path):
    return json.loads(path.read_text(encoding='utf-8'))

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

schedule=HERE/'schedule_alternatives_20261128'
report=js(schedule/'duration_verification.json')
for name, expected in report['output_sha256'].items():
    assert sha(schedule/name)==expected, name
anchors=read(schedule/'historical_anchor_duration_samples.csv')
for r in anchors:
    minutes=(datetime.fromisoformat(r['next_arrival_kst'])-datetime.fromisoformat(r['departure_kst'])).total_seconds()/60
    assert minutes>=0 and minutes==float(r['duration_minutes'])
train=defaultdict(list)
test=[]
for r in anchors:
    if r['day_type']!='weekday':continue
    if r['service_date']=='2026-11-24':test.append(r)
    else:
        assert r['service_date']<'2026-11-24'
        train[(r['direction'],r['from_sequence'],r['to_sequence'])].append(float(r['duration_minutes']))
mae=sum(abs(float(r['duration_minutes'])-median(train[(r['direction'],r['from_sequence'],r['to_sequence'])])) for r in test)/len(test)
holdout=next(r for r in js(schedule/'date_holdout_verification.json')['summary'] if r['segment_kind']=='anchor' and r['day_type']=='weekday')
assert round(mae,4)==holdout['mae_minutes'] and len(test)==holdout['evaluated_sample_count']

# New public acquisitions: compare each saved provider event to its exported row.
prefix=schedule/'gbis_h404_2026-11-25_to_2026-11-26'
raw=[json.loads(line) for line in Path(str(prefix)+'.source.jsonl').read_text(encoding='utf-8').splitlines()]
assert len(raw)==248
assert len({(r['sDay'],str(r['routeId']),str(r['stationId']),str(r['staOrder'])) for r in raw})==248
assert all({int(r['staOrder']) for r in raw if r['sDay']==day}==set(range(1,125)) for day in ('2026-11-25','2026-11-26'))
expected=[]
for r in raw:
    assert r['http_status']==200 and str(r['payload']['response']['msgHeader']['resultCode'])=='0'
    events=r['payload']['response']['msgBody']['pastArrivalList']
    assert isinstance(events,list) and events
    for e in events:
        assert str(e['infotm'])==r['sDay'].replace('-','')
        assert all(str(e[k])==str(r[k]) for k in ('routeId','stationId'))
        assert str(e['staOrder'])==str(r['staOrder'])
        tok='vehicle_'+hashlib.sha256(('H404-public-research-v1|'+str(e['vehId'])).encode()).hexdigest()[:16]
        expected.append((r['sDay'],str(e['routeId']),str(e['stationId']),str(e['staOrder']),tok,
                         str(e.get('routeSeq') or ''),str(e.get('runSeq') or ''),str(e.get('arrivalDate') or ''),str(e.get('depatureDate') or '')))
new_rows=read(Path(str(prefix)+'.csv'))
actual=[tuple(r[k] for k in ('service_date','routeId','stationId','staOrder','vehId','routeSeq','runSeq','arrivalDate','depatureDate')) for r in new_rows]
assert Counter(expected)==Counter(actual) and len(new_rows)==5336
updated=schedule/'updated_through_20261126'
updated_report=js(updated/'duration_verification.json')
assert updated_report['input_event_rows']==50896 and len(updated_report['source_service_dates'])==19
for name,expected_hash in updated_report['output_sha256'].items():
    assert sha(updated/name)==expected_hash
recent_samples=read(updated/'historical_anchor_duration_samples.csv')
recent_train=defaultdict(list);recent_test=[]
for r in recent_samples:
    if r['day_type']!='weekday':continue
    if r['service_date']=='2026-11-26':recent_test.append(r)
    else:
        assert r['service_date']<'2026-11-26'
        recent_train[(r['direction'],r['from_sequence'],r['to_sequence'])].append(float(r['duration_minutes']))
recent_mae=sum(abs(float(r['duration_minutes'])-median(recent_train[(r['direction'],r['from_sequence'],r['to_sequence'])])) for r in recent_test)/len(recent_test)
recent_holdout=next(r for r in js(updated/'date_holdout_verification.json')['summary'] if r['segment_kind']=='anchor' and r['day_type']=='weekday')
assert round(recent_mae,4)==recent_holdout['mae_minutes'] and len(recent_test)==recent_holdout['evaluated_sample_count']

fares=HERE/'fare_rules_20261128'
crosswalk=read(fares/'route_base_fare_crosswalk.csv')
assert len(crosswalk)==942 and len({r['route_id'] for r in crosswalk})==157
assert len({(r['route_id'],r['age_group'],r['payment']) for r in crosswalk})==942
assert all(not r['journey_total_fare_krw'] for r in crosswalk)
mapped={r['route_id'] for r in crosswalk if r['base_fare_krw']}
standard={r['route_id'] for r in crosswalk if r['standard_single_trip_fare_krw']}
assert len(mapped)==149 and len(standard)==94
assert all(r['route_type_code'] in ('11','30') for r in crosswalk if r['standard_single_trip_fare_krw'])
rules=js(fares/'published_fare_rules.json')
assert rules['conditional_adult_card_h404_bounds']['lower_krw']==1650
assert rules['conditional_adult_card_h404_bounds']['upper_krw']==2350
for item in js(fares/'download_status.json'):
    # The acquisition manifest can represent a failed request without a file.
    if item.get('http_status')==200 and item.get('file') and item.get('sha256'):
        assert sha(fares/item['file'])==item['sha256']

capacity=HERE/'capacity_alternatives_20261128'
seats=read(capacity/'archived_remaining_seats.csv')
queries=read(capacity/'query_coverage.csv')
scenarios=read(capacity/'station_demand_intensity_scenarios.csv')
assert len(seats)==30574 and len({r['route_id'] for r in seats})==14
assert all(r['remaining_seats'].isdigit() for r in seats)
assert all(all(r[k] for k in ('route_id','service_date','station_id','stop_sequence')) for r in queries)
assert all('vehId' not in r and 'vehicle_id' not in r and 'plateNo' not in r for r in seats)
selected=[(r['service_date'],r['route_id'],r['station_id'],r['stop_sequence']) for r in queries if r['selected_for_extraction']=='1']
assert len(selected)==len(set(selected))
assert len(scenarios)==696 and all(not r['observed_queue_people'] for r in scenarios)
for r in scenarios:
    b=float(r['observed_hour_boardings'])
    assert float(r['uniform_boarding_scenario_15min'])==b/4
    assert float(r['uniform_boarding_scenario_30min'])==b/2
    if not r['observed_departures'] or float(r['observed_departures'])==0:
        assert not r['boardings_per_recorded_departure']

live=HERE/'live_acquisition_20261128'
manifest=js(live/'live_probe.json')
for r in manifest:
    if r.get('file'):
        assert sha(live/r['file'])==r['sanitized_sha256']
        def check(value):
            if isinstance(value,dict):
                assert not any(any(s in k.lower() for s in ('vehid','plate','servicekey','apikey')) for k in value)
                for v in value.values():check(v)
            if isinstance(value,list):
                for v in value:check(v)
        check(js(live/r['file']))
snap=read(live/'live_station_snapshot.csv')
assert len(snap)==3 and all(not r['observed_queue_people'] for r in snap)
live_summary=js(live/'live_normalization.json')

discovery=capacity/'discovery'
if (discovery/'density_public_past_ui_codebook.csv').exists():
    codebook=read(discovery/'density_public_past_ui_codebook.csv')
    assert {r['raw_density_code']:r['public_ui_label'] for r in codebook}=={'0':'','1':'여유','2':'보통','3':'혼잡','4':'매우혼잡'}
    for r in js(discovery/'pastArrival_download_manifest.json'):
        assert r['status']==200 and sha(discovery/r['file'])==r['sha256']
    dist=read(discovery/'h404_density_public_ui_distribution.csv')
    assert sum(int(r['event_count']) for r in dist)==6291

result=dict(status='PASS', anchor_samples_recomputed=len(anchors),
            new_h404_queries=len(raw),new_h404_event_rows=len(new_rows),combined_h404_days=19,combined_h404_event_rows=50896,
            latest_weekday_holdout_date='2026-11-26',latest_anchor_test_samples=len(recent_test),latest_anchor_mae_minutes=round(recent_mae,4),
            weekday_holdout_date='2026-11-24',weekday_anchor_test_samples=len(test),weekday_anchor_mae_minutes=round(mae,4),
            fare_routes=len(mapped),conditional_standard_single_trip_routes=len(standard),
            historical_seat_events=len(seats),historical_seat_routes=14,
            historical_h404_density_events=len(read(capacity/'h404_density_raw_events.csv')),
            demand_scenario_rows=len(scenarios),actual_queue_observations=0,
            live_route_records=live_summary['route_records'],live_records_with_prediction=live_summary['records_with_prediction'],
            live_records_with_numeric_seats=live_summary['records_with_numeric_seats'],
            note='Historical records and modeled alternatives remain separate from current values and boarding guarantees.')
(OUT/'independent_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
