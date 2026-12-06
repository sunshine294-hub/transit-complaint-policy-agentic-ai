"""Independent source-to-output checks; does not import the producer."""
import csv,hashlib,json
from collections import defaultdict
from datetime import date,datetime,timedelta
from pathlib import Path

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
def read(path):
    with path.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def number(s):return None if s=='' else float(s)
def clock(s,day):
    if not s:return None
    t=datetime.fromisoformat(s).replace(tzinfo=None)
    return (t-datetime.combine(day,datetime.min.time())).total_seconds()/60

summary=json.loads((HERE/'summary.json').read_text(encoding='utf-8'))
for relative,digest in summary['inputs_sha256'].items():
    assert hashlib.sha256((ROOT/relative).read_bytes()).hexdigest()==digest,relative
for relative,digest in summary['outputs_sha256'].items():
    assert hashlib.sha256((HERE/relative).read_bytes()).hexdigest()==digest,relative

source=ROOT/'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv'
run={}
for row in read(source):
    key=(row['service_date'],row['vehId'],row['routeSeq'],int(row['staOrder']))
    assert key not in run
    day=date.fromisoformat(row['service_date'])
    run[key]=(clock(row['arrivalDate'],day),clock(row['depatureDate'],day))
rows=read(HERE/'hospital_roundtrip_scenarios.csv')
successes=0;unique_slots=set()
for row in rows:
    day=row['service_date'];vehicle=row['outbound_vehicle'];seq=row['outbound_route_sequence']
    origin_order=1 if row['origin']=='bio_valley' else 61
    arrival_order=int(row['arrival_stop_order'])
    assert run[(day,vehicle,seq,origin_order)][1]==float(row['outbound_departure_min'])
    assert run[(day,vehicle,seq,arrival_order)][0]==float(row['hospital_stop_arrival_min'])
    unique_slots.add((day,vehicle,seq,row['hospital_key'],row['origin'],row['outbound_departure_min']))
    if row['status']=='recorded_roundtrip_candidate':
        successes+=1
        return_key=(day,row['return_vehicle'],row['return_route_sequence'])
        end_order=124 if row['origin']=='bio_valley' else 61
        assert run[(*return_key,int(row['return_stop_order']))][1]==float(row['return_departure_min'])
        assert run[(*return_key,end_order)][0]==float(row['return_origin_arrival_min'])
        finish=max(float(row['hospital_stop_arrival_min'])+int(row['assumed_each_walk_min']),float(row['published_open_min']))+int(row['assumed_visit_min'])
        assert finish==float(row['visit_finish_min'])<=float(row['published_close_min'])
        assert float(row['return_departure_min'])>=finish+int(row['assumed_each_walk_min'])
assert len(rows)==len(unique_slots)*9

sources=[ROOT/'data/followup/service/new_public_20261125/gbis_manse_samples_2026-11-08_to_2026-11-24.jsonl']
sources+=sorted((ROOT/'data/followup/service/rolling_observations/daily/representative_routes').glob('*.jsonl'))
sources+=[HERE/'gbis_representative_2026-11-26.source.jsonl']
times={};states={}
for path in sources:
    for line in path.read_text(encoding='utf-8').splitlines():
        row=json.loads(line);day=date.fromisoformat(row['sDay'])
        if day>date(2026,11,26):continue
        k=(row['sDay'],str(row['routeId']),str(row['stationId']),str(row['staOrder']))
        header=row.get('payload',{}).get('response',{}).get('msgHeader',{})
        code=header.get('resultCode')
        body=row.get('payload',{}).get('response',{}).get('msgBody') or {}
        events=body.get('pastArrivalList') or []
        if isinstance(events,dict):events=[events]
        states[k]='events_returned' if code==0 and events else 'no_records_returned' if code==4 and not events else 'request_error'
        times[k]=sorted({int(clock(e['depatureDate'],day)) for e in events if e.get('depatureDate')})

coverage=read(HERE/'representative_point_day_coverage.csv')
assert len(coverage)==155*19
for row in coverage:
    k=tuple(row[x] for x in ('service_date','route_id','station_id','stop_sequence'))
    assert row['status']==states.get(k,'not_collected')
    if k in times:assert int(row['distinct_departure_minutes'])==len(times[k])

profiles=read(HERE/'same_weekday_hour_recurrence.csv')
for row in profiles:
    weekday=int(row['weekday']);hour=int(row['service_hour'])
    days=[date(2026,11,8)+timedelta(days=i) for i in range(19)]
    days=[day for day in days if day.weekday()==weekday]
    gaps=[]
    for day in days:
        t=times.get((day.isoformat(),row['route_id'],row['station_id'],row['stop_sequence']),[])
        if len(t)>1 and t[0]<=hour*60 and t[-1]>=(hour+1)*60:
            gaps.append(max(b-a for a,b in zip(t,t[1:]) if a<(hour+1)*60 and b>hour*60))
    assert len(gaps)==int(row['assessable_dates'])
    assert len(days)-len(gaps)==int(row['unverified_dates'])
    assert (sum(g>=60 for g in gaps) if gaps else None)==number(row['days_ge_60'])

report=dict(status='PASS',producer_imported=False,input_sha256_checked=len(summary['inputs_sha256']),
    output_sha256_checked=len(summary['outputs_sha256']),source_h404_events=len(run),
    conditional_scenario_source_legs_checked=len(rows),conditional_roundtrip_candidates_checked=successes,
    unique_hospital_origin_departure_slots=len(unique_slots),point_day_status_checked=len(coverage),
    same_weekday_hour_source_recalculations=len(profiles),
    limits='Checks arithmetic and traceability; no field measurement, actual boarding or historical hospital-hours validation.')
(HERE/'independent_verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=False,indent=2))
