"""Independent checks for newly acquired H404 essential evidence; no producer imports."""
import csv,hashlib,json
from collections import Counter
from pathlib import Path
from bs4 import BeautifulSoup

OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[1]
DATA=ROOT/'data'
def js(p):return json.loads(p.read_text(encoding='utf-8'))
def rows(p):
    with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

schedule=DATA/'transit/h404_essential_schedule_20261128'
new_csv=rows(schedule/'gbis_h404_2026-11-27.csv')
raw=[json.loads(line) for line in (schedule/'gbis_h404_2026-11-27.source.jsonl').read_text(encoding='utf-8').splitlines()]
assert len(raw)==124 and {int(r['staOrder']) for r in raw}==set(range(1,125))
expected=[]
for query in raw:
    assert query['sDay']=='2026-11-27' and query['http_status']==200
    body=query['payload']['response']; assert body['msgHeader']['resultCode']==0
    for e in body['msgBody']['pastArrivalList']:
        assert str(e['infotm'])=='20261127'
        assert all(str(e[k])==str(query[k]) for k in ('routeId','stationId','staOrder'))
        tok='vehicle_'+hashlib.sha256(('H404-public-research-v1|'+str(e['vehId'])).encode()).hexdigest()[:16]
        expected.append((str(e['routeId']),str(e['stationId']),str(e['staOrder']),tok,str(e.get('routeSeq') or ''),str(e.get('runSeq') or ''),str(e.get('arrivalDate') or ''),str(e.get('depatureDate') or '')))
actual=[tuple(r[k] for k in ('routeId','stationId','staOrder','vehId','routeSeq','runSeq','arrivalDate','depatureDate')) for r in new_csv]
assert Counter(expected)==Counter(actual) and len(new_csv)==2729
sr=js(schedule/'essential_schedule_verification.json')
for name,digest in sr['output_hashes'].items():assert sha(schedule/name)==digest

operating=DATA/'transit/h404_operating_constraints_20261128'
op=js(operating/'verification.json')
daily=rows(operating/'daily_observed_operations.csv')
assert len(daily)==20 and sum(int(r['observation_event_rows']) for r in daily)==53625
latest=next(r for r in daily if r['service_date']=='2026-11-27')
assert int(latest['observation_event_rows'])==len(new_csv)
assert int(latest['distinct_observed_vehicle_tokens'])==len({r['vehId'] for r in new_csv})==5
for seq,col in [('1','observed_biovalley_departures'),('61','observed_suwon_departures')]:
    assert int(latest[col])==sum(r['staOrder']==seq and bool(r['depatureDate']) for r in new_csv)==22
assert all(not r['actual_driver_count'] and not r['actual_assigned_vehicle_count'] for r in daily)
for name,digest in op['outputs'].items():assert sha(operating/name)==digest
gaps=rows(operating/'observed_terminal_event_gaps.csv')
assert sum(bool(r['observed_terminal_event_gap_minutes']) for r in gaps)==796
assert all(not r['driver_rest_minutes'] and r['legal_compliance_status']=='not_assessable_without_driver_and_operating_plan' for r in gaps)
law=js(operating/'statutory_lower_bounds.json')
assert sha(operating/'law_current_body.source.html')==law['source_sha256']
assert law['actual_h404_driver_roster'] is None
fare=js(DATA/'transit/h404_essential_fare_20261128/schema_audit.json')
assert fare['h404_fare_distance_matrix'] is None and fare['journey_fare'] is None
for r in fare['checked_sources']:assert sha(ROOT/r['path'])==r['sha256']

demand=DATA/'ridership/h404_essential_demand_20261128'
new_demand=rows(demand/'new_h404_stop_hour_onboard_20261115_to_17.csv')
all_demand=rows(demand/'h404_stop_hour_onboard_20261114_to_17.csv')
assert len(new_demand)==8928 and len(all_demand)==11904
assert {r['service_date_requested'] for r in new_demand}=={'2026-11-15','2026-11-16','2026-11-17'}
keys=[(r['service_date_requested'],r['stcis_stop_sequence'],r['hour_start_kst']) for r in all_demand]
assert len(set(keys))==len(keys)
value_hashes={}
for day in ('2026-11-14','2026-11-15','2026-11-16','2026-11-17'):
    source=demand/f'stcis_h404_onboard_{day}.source.html'
    soup=BeautifulSoup(source.read_bytes(),'html.parser')
    tables=[t for t in soup.find_all('table') if len(t.find_all('tr',recursive=False))==124]
    values=next(t for t in tables if len(t.find('tr').find_all('td',recursive=False))==24)
    hours=[d.get_text(strip=True) for d in soup.select('.tableHeader')]
    assert hours==[f'{x:02d}' for x in list(range(4,24))+list(range(4))]
    cells={}
    for seq,tr in enumerate(values.find_all('tr',recursive=False)):
        numeric=[int(td.get_text(strip=True).replace(',','')) for td in tr.find_all('td',recursive=False)]
        assert len(numeric)==24
        for hour,n in zip(hours,numeric):cells[(str(seq),hour)]=n
    selected=[r for r in all_demand if r['service_date_requested']==day]
    assert len(selected)==2976 and len(cells)==2976
    for r in selected:
        assert r['source_sha256']==sha(source)
        assert int(r['onboard_reported_people'])==cells[(r['stcis_stop_sequence'],r['hour_start_kst'])]
        assert r['gbis_route_id']=='233000378' and r['stcis_route_id']=='41111014'
        assert not r['boardings'] and not r['alightings'] and not r['vehicle_or_trip_id']
        assert r['date_basis']=='requested_date_not_repeated_in_result_header'
    value_hashes[day]=hashlib.sha256(json.dumps(sorted(cells.items())).encode()).hexdigest()
assert len(set(value_hashes.values()))==4
coverage=rows(demand/'query_coverage.csv')
no_data=[r['service_date_requested'] for r in coverage if r['status']=='no_data_returned']
assert not {r['service_date_requested'] for r in all_demand}&set(no_data)

result=dict(status='PASS',new_schedule_queries=124,new_observed_events=2729,total_observation_days=20,total_observed_events=53625,
            new_demand_reported_cells=len(new_demand),existing_demand_cells_revalidated=2976,demand_raw_cells_checked=len(all_demand),
            distinct_demand_value_matrices=len(set(value_hashes.values())),demand_date_basis='request_date_not_echoed_in_result',demand_exact_formula_verified=False,
            new_day_observed_vehicle_tokens=5,new_day_terminal_departures_each=22,observed_terminal_event_gaps=796,
            actual_driver_roster_acquired=False,current_full_intermediate_schedule_acquired=False,exact_fare_distance_acquired=False,
            note='Observed event gaps are not driver rest. Legal lower bounds are not a duty roster. Historical observations are not current schedules.')
(OUT/'independent_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
