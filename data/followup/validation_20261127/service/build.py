"""Acquire bounded public records and reproduce conditional service/visit evidence.

Run --collect once with network; default mode uses only preserved source files.
No result is interpreted as a cancellation, individual waiting time or medical advice.
"""
import argparse
import csv
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from itertools import pairwise
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
DATA = ROOT / 'data'
ROLL = DATA / 'followup/service/rolling_observations'
PUBLIC = DATA / 'followup/service/new_public_20261125'
sys.path[:0] = [str(ROLL), str(PUBLIC)]
from gbis_records import response_parts, service_timestamp
from collect_gbis import fetch

NEW_DAY = date(2026, 11, 26)
FIRST = date(2026, 11, 8)
WEEKDAYS = ('월요일','화요일','수요일','목요일','금요일','토요일','일요일')
INPUTS = set()

def read(path):
    INPUTS.add(path)
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))

def raw(path):
    INPUTS.add(path)
    with path.open(encoding='utf-8') as f:
        return [json.loads(line) for line in f if line.strip()]

def write(name, rows):
    rows = list(rows)
    path = HERE / (name+'.csv')
    assert rows, name
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        writer=csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader(); writer.writerows(rows)
    return rows

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def ref(path): return path.relative_to(ROOT).as_posix()

def collect():
    # Five established H404 points plus five preselected Thursday gap candidates.
    targets=read(ROLL/'h404/collection_targets.csv')
    profile=read(DATA/'followup/processing/service/representative_gap_screen/weekday_service_hour_recurrence.csv')
    selected=[]
    seen=set()
    ranked=sorted((r for r in profile if r['weekday']=='목' and 8<=int(r['service_hour'])<=19
                   and int(r['assessable_dates'])>=2 and int(r['days_ge_60'] or 0)>=2),
                  key=lambda r:(-float(r['max_recorded_gap_min']),r['route_id'],int(r['service_hour'])))
    for row in ranked:
        if row['route_id'] not in seen:
            selected.append(row); seen.add(row['route_id'])
        if len(selected)==5:break
    write('new_representative_targets', selected)
    for scope, tasks in [('h404',targets), ('representative',selected)]:
        path=HERE/f'gbis_{scope}_2026-11-26.source.jsonl'
        saved={ (r['routeId'],r['stationId'],r['staOrder']):r for r in raw(path)} if path.exists() else {}
        output=[]
        for t in tasks:
            key=(t['route_id'],t['station_id'],t['stop_sequence'])
            existing=saved.get(key)
            if existing and response_parts(existing)[0] in ('events_returned','no_records_returned'):
                row=existing
            else:
                row=fetch(dict(routeId=key[0],stationId=key[1],staOrder=key[2],sDay=NEW_DAY.isoformat(),
                               station_name=t['station_name'],route_name=t.get('route_name','H404')))
            output.append(row)
            # Save each bounded request, including an error, for resumability.
            path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in output),encoding='utf-8')
            print(scope,key[0],key[2],response_parts(row)[0],flush=True)

def append_archive(rows, source, by_key):
    for row in rows:
        key=(row['sDay'], str(row['routeId']),str(row['stationId']),str(row['staOrder']))
        status,code,events,_=response_parts(row)
        day=date.fromisoformat(row['sDay'])
        for e in events:
            assert (str(e['routeId']),str(e['stationId']),str(e['staOrder']))==key[1:]
            assert str(e['infotm'])==day.strftime('%Y%m%d')
        times=set()
        for e in events:
            t=service_timestamp(e.get('depatureDate'),day)
            if t:
                midnight=datetime.combine(day,datetime.min.time(),tzinfo=t.tzinfo)
                times.add(int((t-midnight).total_seconds()/60))
        # Next-day departures retain 24h+ service clocks.
        by_key[key]=dict(status=status,code=code,events=events,times=sorted(times),source=ref(source))

def hourly(times,hour):
    if len(times)<2 or times[0]>hour*60 or times[-1]<(hour+1)*60:return None
    return max((b-a for a,b in pairwise(times) if a<(hour+1)*60 and b>hour*60),default=None)

def service_analysis():
    histories={}
    for name in ('gbis_manse_samples_2026-11-08_to_2026-11-24.jsonl',):
        p=PUBLIC/name; append_archive(raw(p),p,histories)
    for p in sorted((ROLL/'daily/representative_routes').glob('*.jsonl')):
        if p.stem<=NEW_DAY.isoformat():append_archive(raw(p),p,histories)
    p=HERE/'gbis_representative_2026-11-26.source.jsonl'
    if p.exists():append_archive(raw(p),p,histories)
    baseline_keys={(r,s,o) for day,r,s,o in histories if day=='2026-11-08'}
    assert len(baseline_keys)==155
    targets={ (r['route_id'],r['station_id'],r['stop_sequence']):r
              for r in read(PUBLIC/'gbis_manse_samples_2026-11-08_to_2026-11-24_coverage.csv') if r['service_date']=='2026-11-08'}
    dates=[FIRST+timedelta(days=i) for i in range((NEW_DAY-FIRST).days+1)]
    coverage=[]; recurrence=[]
    for day in dates:
        for key in sorted(baseline_keys):
            record=histories.get((day.isoformat(),*key))
            coverage.append(dict(service_date=day,route_id=key[0],station_id=key[1],stop_sequence=key[2],
                                 status=record['status'] if record else 'not_collected',
                                 distinct_departure_minutes=len(record['times']) if record else None,
                                 source=record['source'] if record else ''))
    for key in sorted(baseline_keys):
        target=targets[key]
        for weekday in range(7):
            days=[d for d in dates if d.weekday()==weekday]
            for hour in range(26):
                assessed=[]; state=Counter()
                for day in days:
                    record=histories.get((day.isoformat(),*key))
                    status=record['status'] if record else 'not_collected'
                    gap=hourly(record['times'],hour) if record else None
                    if gap is None:state[status if status!='events_returned' else 'outside_bracket_or_insufficient_clock']+=1
                    else:assessed.append((day.isoformat(),gap))
                recurrence.append(dict(route_id=key[0],route_name=target['route_name'],station_id=key[1],
                    station_name=target['station_name'],stop_sequence=key[2],weekday=weekday,service_hour=hour,
                    eligible_calendar_dates=len(days),assessable_dates=len(assessed),unverified_dates=len(days)-len(assessed),
                    missing_archive_dates=state['not_collected'],empty_response_dates=state['no_records_returned'],
                    other_unverified_dates=sum(v for k,v in state.items() if k not in ('not_collected','no_records_returned')),
                    days_ge_60=sum(g>=60 for _,g in assessed) if assessed else None,
                    dates_ge_60='|'.join(d for d,g in assessed if g>=60),
                    max_gap_min=max((g for _,g in assessed),default=None)))
    baseline_profile=read(DATA/'followup/processing/service/representative_gap_screen/weekday_service_hour_recurrence.csv')
    baseline_repeated=sum(int(r['days_ge_60'] or 0)>=2 for r in baseline_profile)
    write('representative_point_day_coverage',coverage)
    write('same_weekday_hour_recurrence',recurrence)
    target_path=HERE/'new_representative_targets.csv'
    confirmation=[]
    if target_path.exists():
        for target in read(target_path):
            key=(target['route_id'],target['station_id'],target['stop_sequence'])
            hour=int(target['service_hour'])
            for day in (date(2026,11,12),date(2026,11,19),NEW_DAY):
                record=histories.get((day.isoformat(),*key))
                gap=hourly(record['times'],hour) if record else None
                confirmation.append(dict(route_id=key[0],route_name=target['route_name'],station_id=key[1],
                    station_name=target['station_name'],stop_sequence=key[2],service_hour=hour,service_date=day.isoformat(),
                    role='confirmation' if day==NEW_DAY else 'discovery',gap_min=gap,
                    ge_60=gap>=60 if gap is not None else None,
                    status=record['status'] if record else 'not_collected'))
        write('selected_thursday_confirmation',confirmation)
    # H404 established five points through the same new completed day.
    h404={}
    p=ROLL/'h404/baseline_2026-11-08_to_2026-11-24.jsonl';append_archive(raw(p),p,h404)
    for p in sorted((ROLL/'daily/h404').glob('*.jsonl')):
        if p.stem<=NEW_DAY.isoformat():append_archive(raw(p),p,h404)
    p=HERE/'gbis_h404_2026-11-26.source.jsonl'
    if p.exists():append_archive(raw(p),p,h404)
    hrows=[]
    for (day,route,station,order),record in sorted(h404.items()):
        hrows.append(dict(service_date=day,route_id=route,station_id=station,stop_sequence=order,status=record['status'],
                          departure_minutes=len(record['times']),first_minute=min(record['times'],default=None),
                          last_minute=max(record['times'],default=None),
                          max_gap_min=max((b-a for a,b in pairwise(record['times'])),default=None),source=record['source']))
    write('h404_fixed_point_day',hrows)
    return dict(period=[dates[0].isoformat(),dates[-1].isoformat()],representative_points=155,
                calendar_point_days=len(coverage),point_day_status=dict(Counter(r['status'] for r in coverage)),
                repeated_60min_groups_at_least_2_dates=sum((r['days_ge_60'] or 0)>=2 for r in recurrence),
                repeated_60min_groups_at_least_3_dates=sum((r['days_ge_60'] or 0)>=3 for r in recurrence),
                baseline_17day_repeated_60min_groups=baseline_repeated,
                change_in_repeated_60min_groups=sum((r['days_ge_60'] or 0)>=2 for r in recurrence)-baseline_repeated,
                selected_thursday_confirmation_rows=confirmation,
                h404_point_days=len(hrows),h404_status=dict(Counter(r['status'] for r in hrows)),
                limitation='Sparse 2–3 same-weekday observations; not long-run regularity or cancellation evidence.')

def distance(x,y,a,b):
    # Great circle distance, used as a screen only; never asserted to be a walk route.
    p1,p2=math.radians(y),math.radians(b)
    dp=math.radians(b-y);dl=math.radians(a-x)
    h=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 6371008.8*2*math.asin(min(1,math.sqrt(h)))

def hhmm(value):
    try:
        n=int(float(value)); h,m=divmod(n,100)
        assert 0<=h<=24 and 0<=m<60 and (h<24 or m==0)
        return h*60+m
    except (ValueError,TypeError,AssertionError):return None

def minute(value,day):
    if not value:return None
    t=datetime.fromisoformat(value)
    return (t-datetime.combine(day,datetime.min.time())).total_seconds()/60

def visit_analysis():
    basic=read(DATA/'destinations/hira_hwaseong_hospitals_202609.csv')
    details={r['암호화요양기호']:r for r in read(DATA/'destinations/hira_hwaseong_hospital_details_202609.csv')}
    stops=[r for r in read(DATA/'followup/service/manse_route_registry_20261125/manse_route_stations.csv')
           if r['route_id']=='233000378' and r['explicit_nonboarding_label']=='0']
    selected=[]
    for h in basic:
        if h['시군구코드명']!='화성만세구' or h['암호화요양기호'] not in details or not h['좌표(X)'] or not h['좌표(Y)']:continue
        near={}
        for direction,low,high in [('outbound',2,60),('inbound',62,123)]:
            d,s=min(((distance(float(h['좌표(X)']),float(h['좌표(Y)']),float(s['x']),float(s['y'])),s)
                    for s in stops if low<=int(s['stationSeq'])<=high),key=lambda item:item[0])
            near[direction]=(d,s)
        if max(pair[0] for pair in near.values())<=500:
            selected.append((h,details[h['암호화요양기호']],near))
    registry=[]
    for h,dt,near in selected:
        for direction,(d,s) in near.items():
            registry.append(dict(hospital_name=h['요양기관명'],hospital_key=h['암호화요양기호'],
                direction=direction,station_id=s['stationId'],stop_sequence=s['stationSeq'],station_name=s['stationName'],
                straight_distance_m=round(d,1),coordinate_type='facility_representative_not_entrance',
                walking_path_status='unverified',hours_reference='2026-09 quarterly HIRA extract'))
    write('hospital_stop_screen',registry)
    runs=defaultdict(dict)
    source=PUBLIC/'gbis_h404_2026-11-08_to_2026-11-24.csv'
    source_rows=read(source)
    for r in source_rows:
        day=date.fromisoformat(r['service_date']); key=(day,r['vehId'],r['routeSeq'])
        assert r['routeId']=='233000378' and r['infotm']==day.strftime('%Y%m%d')
        order=int(r['staOrder']); observed=(minute(r['arrivalDate'],day),minute(r['depatureDate'],day))
        if order in runs[key]: assert runs[key][order]==observed
        runs[key][order]=observed
    by_day=defaultdict(list)
    for key,record in runs.items():by_day[key[0]].append((key,record))
    rows=[]
    for h,dt,near in selected:
        for day,dayruns in sorted(by_day.items()):
            weekday=WEEKDAYS[day.weekday()]
            opens=hhmm(dt['진료시작시간_'+weekday]); closes=hhmm(dt['진료종료시간_'+weekday])
            for origin,direction,return_direction,origin_order,end_order in [
                ('bio_valley','outbound','inbound',1,124),('suwon','inbound','outbound',61,61)]:
                arrival_order=int(near[direction][1]['stationSeq'])
                return_order=int(near[return_direction][1]['stationSeq'])
                departures=[]; returns=[]
                for key,record in dayruns:
                    if origin_order in record and arrival_order in record:
                        dep=record[origin_order][1]; arr=record[arrival_order][0]
                        if dep is not None and arr is not None and dep<=arr:
                            departures.append((dep,arr,key))
                    if return_order in record and end_order in record:
                        dep=record[return_order][1]; end=record[end_order][0]
                        if dep is not None and end is not None and dep<=end:
                            returns.append((dep,end,key))
                returns.sort()
                for dep,arr,key in sorted(departures):
                    # Sensitivity inputs, never silently converted from straight distance.
                    for walk in (5,10,15):
                        for dwell in (30,60,120):
                            state='hours_unknown'; start=finish=ready=ret=end=waiting=None;rkey=None
                            if opens is not None and closes is not None and opens<closes:
                                start=max(arr+walk,opens);finish=start+dwell;ready=finish+walk
                                if finish>closes:state='visit_exceeds_published_hours'
                                else:
                                    candidate=next((item for item in returns if item[0]>=ready),None)
                                    if candidate:
                                        ret,end,rkey=candidate;waiting=ret-ready;state='recorded_roundtrip_candidate'
                                    else:state='no_later_return_record'
                            rows.append(dict(service_date=day,weekday=weekday,hospital_name=h['요양기관명'],
                                hospital_key=h['암호화요양기호'],origin=origin,outbound_vehicle=key[1],outbound_route_sequence=key[2],
                                outbound_departure_min=dep,hospital_stop_arrival_min=arr,arrival_stop_order=arrival_order,
                                return_stop_order=return_order,assumed_each_walk_min=walk,assumed_visit_min=dwell,
                                published_open_min=opens,published_close_min=closes,visit_start_min=start,visit_finish_min=finish,
                                ready_at_return_stop_min=ready,return_departure_min=ret,return_origin_arrival_min=end,
                                conditional_return_wait_min=waiting,status=state,lunch_and_reception='not_enforced_unstructured_or_unknown',
                                return_vehicle=rkey[1] if rkey else '',return_route_sequence=rkey[2] if rkey else '',
                                boarding_and_entrance='not_observed'))
    write('hospital_roundtrip_scenarios',rows)
    grouped=defaultdict(Counter)
    for r in rows:
        k=(r['origin'],r['assumed_each_walk_min'],r['assumed_visit_min'])
        grouped[k][r['status']]+=1
    summaries=[]
    for (origin,walk,dwell),c in sorted(grouped.items()):
        evaluable=sum(c.values())-c['hours_unknown']
        summaries.append(dict(origin=origin,walk_min=walk,visit_min=dwell,recorded_outbound_slots=sum(c.values()),
            unknown_hours_slots=c['hours_unknown'],published_hours_slots=evaluable,
            recorded_roundtrip_candidates=c['recorded_roundtrip_candidate'],
            exceeds_published_hours=c['visit_exceeds_published_hours'],no_later_return_record=c['no_later_return_record']))
    write('hospital_roundtrip_summary',summaries)
    return dict(hospitals_with_both_direction_stops_within_500m=len(selected),matched_stop_rows=len(registry),
        source_events=len(source_rows),source_runs=len(runs),service_dates=len(by_day),scenario_rows=len(rows),
        scenario_status=dict(Counter(r['status'] for r in rows)),
        main_scenario_10min_walk_60min_visit=[r for r in summaries if r['walk_min']==10 and r['visit_min']==60],
        limitation='Conditional recorded-time candidates only; hospital entrances, lunch/reception exceptions, queues, boarding capacity and actual visits were not observed.')

def verify_outputs():
    rows=read(HERE/'hospital_roundtrip_scenarios.csv')
    for r in rows:
        if r['status']=='recorded_roundtrip_candidate':
            assert float(r['outbound_departure_min'])<=float(r['hospital_stop_arrival_min'])
            assert float(r['visit_finish_min'])<=float(r['published_close_min'])
            assert float(r['return_departure_min'])>=float(r['ready_at_return_stop_min'])
            assert float(r['return_origin_arrival_min'])>=float(r['return_departure_min'])
            assert float(r['conditional_return_wait_min'])>=0
    recurrence=read(HERE/'same_weekday_hour_recurrence.csv')
    for r in recurrence:
        assert int(r['assessable_dates'])+int(r['unverified_dates'])==int(r['eligible_calendar_dates'])
        if r['days_ge_60']:assert int(r['days_ge_60'])<=int(r['assessable_dates'])
        else:assert int(r['assessable_dates'])==0
    # A longer assumed visit/walk must never turn a failed slot into a candidate.
    groups=defaultdict(dict)
    for r in rows:
        k=tuple(r[x] for x in ('service_date','hospital_key','origin','outbound_vehicle','outbound_route_sequence','outbound_departure_min'))
        groups[k][(int(r['assumed_each_walk_min']),int(r['assumed_visit_min']))]=r['status']=='recorded_roundtrip_candidate'
    for scenario in groups.values():
        for (w,d),success in scenario.items():
            if success:
                assert all(scenario[(ww,dd)] for ww in (5,10,15) for dd in (30,60,120) if ww<=w and dd<=d)
    return dict(status='PASS',scenario_timing_rows_checked=len(rows),same_weekday_groups_checked=len(recurrence),
                monotonic_sensitivity_base_slots=len(groups),checks=['period/key consistency','complete denominator partition','nonnegative return waiting','same-day chronological legs','walk and visit monotonicity'])

def main():
    p=argparse.ArgumentParser();p.add_argument('--collect',action='store_true');args=p.parse_args()
    if args.collect:collect();return
    service=service_analysis();visits=visit_analysis();verification=verify_outputs()
    source_paths=[p for p in sorted(INPUTS) if p.parent!=HERE or p.name.endswith('.source.jsonl') or p.name=='new_representative_targets.csv']
    sources=[dict(path=ref(p),sha256=sha(p),bytes=p.stat().st_size) for p in source_paths]
    outputs=[dict(path=ref(p),sha256=sha(p),bytes=p.stat().st_size) for p in sorted(HERE.glob('*.csv'))]
    summary=dict(generated_at=datetime.now().astimezone().isoformat(timespec='seconds'),service=service,visits=visits,
        verification=verification,source_manifest=sources,output_manifest=outputs,
        inputs_sha256={ref(p):sha(p) for p in source_paths},
        outputs_sha256={p.name:sha(p) for p in sorted(HERE.glob('*.csv'))},
        commands=['python -B data/followup/validation_20261127/service/build.py',
                  'python -B data/followup/validation_20261127/service/verify.py'],
        counts=dict(representative_calendar_point_days=service['calendar_point_days'],
                    hospital_scenario_rows=visits['scenario_rows']),
        limitations=[service['limitation'],visits['limitation']],
        acquisition_new_vs_reused=dict(new_service_date='2026-11-26',
            new_raw_files=[p.name for p in sorted(HERE.glob('gbis_*.source.jsonl'))],
            reused_representative_dates='2026-11-08 through 2026-11-25',
            reused_hospital_visit_events='2026-11-08 through 2026-11-24'),
        source_urls=['https://m.gbis.go.kr/api/pastArrival','https://www.data.go.kr/data/15051059/fileData.do',
                     'https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1041&q_bbscttSn=20261101144140678'])
    (HERE/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    (HERE/'verification.json').write_text(json.dumps(verification,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(service=service,visits=visits,verification=verification),ensure_ascii=False,indent=2))

if __name__=='__main__':main()
