"""Read-only adversarial audit of service results; writes only beside this file.

Does not import the producer. Reconstructs every hospital scenario, including
unknown-hours and over-hours rows, directly from HIRA and GBIS source records.
"""
import contextlib
import csv
import hashlib
import io
import json
import math
import re
import zipfile
from collections import Counter,defaultdict
from datetime import date,datetime,timedelta
from pathlib import Path

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[4]
OLD=ROOT/'data/followup/validation_20261127/service'
PUBLIC=ROOT/'data/followup/service/new_public_20261125'
ROLL=ROOT/'data/followup/service/rolling_observations'
REPORT={};FINDINGS=[]
INPUTS=set()

def read(path):
    INPUTS.add(path)
    with path.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def raw(path):
    INPUTS.add(path)
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def write(name,rows):
    rows=list(rows)
    if not rows:return
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,list(rows[0]));w.writeheader();w.writerows(rows)
def dump(name,obj):(HERE/name).write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def stamp(s):return datetime.fromisoformat(s).replace(tzinfo=None) if s else None
def minute(s,day):return (stamp(s)-datetime.combine(day,datetime.min.time())).total_seconds()/60 if s else None
def num(s):return float(s) if s!='' else None
def hhmm(s):
    # Reject fractional times instead of silently truncating them.
    if not re.fullmatch(r'\d{1,4}(?:\.0+)?',s or ''):return None
    n=int(float(s));h,m=divmod(n,100)
    return h*60+m if 0<=h<=24 and 0<=m<60 and (h!=24 or m==0) else None
def periods(text):
    # Only interpret unambiguous two-clock 24-hour text; retain all other text.
    if not text or '오전' in text or '오후' in text:return None
    clocks=re.findall(r'(\d{1,2})\s*[:시]\s*(\d{1,2})\s*분?',text)
    if len(clocks)!=2:return None
    values=[int(h)*60+int(m) for h,m in clocks if int(h)<24 and int(m)<60]
    return values if len(values)==2 and values[0]<values[1] else None
def hav(x,y,a,b):
    y,b=math.radians(y),math.radians(b)
    h=math.sin((b-y)/2)**2+math.cos(y)*math.cos(b)*math.sin(math.radians(a-x)/2)**2
    return 12742017.6*math.asin(min(1,math.sqrt(h)))
def compare(row,field,value):
    actual=num(row[field])
    assert actual==value,(field,actual,value,row.get('hospital_name'),row.get('service_date'))

def rerun_existing():
    source=OLD/'verify.py';INPUTS.add(source)
    target=HERE/'original_verify_rerun.json'
    code=source.read_text(encoding='utf-8')
    old="(HERE/'independent_verification.json')"
    assert code.count(old)==1
    code=code.replace(old,'Path('+repr(str(target))+')')
    output=io.StringIO()
    with contextlib.redirect_stdout(output):
        exec(compile(code,str(source),'exec'),{'__file__':str(source),'__name__':'__main__'})
    (HERE/'original_verify_rerun.log').write_text(output.getvalue(),encoding='utf-8')
    REPORT['existing_offline_verifier']=json.loads(target.read_text(encoding='utf-8'))

def new_raw_audit(registry):
    stopids={(r['route_id'],r['stationSeq']):r['stationId'] for r in registry}
    reports=[];items=[]
    for p in sorted(OLD.glob('gbis_*.source.jsonl')):
        rows=raw(p);total=0
        for row in rows:
            assert row['http_status']==200
            day=date.fromisoformat(row['sDay']);assert day==date(2026,11,26)
            response=row['payload']['response'];assert response['msgHeader']['resultCode']==0
            events=response['msgBody']['pastArrivalList'];events=[events] if isinstance(events,dict) else events
            for event in events:
                assert str(event['routeId'])==str(row['routeId'])
                assert str(event['stationId'])==str(row['stationId'])
                assert str(event['staOrder'])==str(row['staOrder'])
                assert str(event['infotm'])==day.strftime('%Y%m%d')
                assert stopids[(str(row['routeId']),str(row['staOrder']))]==str(event['stationId'])
                assert str(event['vehId']) and str(event['routeSeq'])
                for field in ('arrivalDate','depatureDate','RArrivalDate'):
                    if event.get(field):assert 0<=(stamp(event[field]).date()-day).days<=1
            total+=len(events)
            items.append(dict(file=p.name,route_id=row['routeId'],station_id=row['stationId'],stop_sequence=row['staOrder'],
                service_date=row['sDay'],event_rows=len(events),fetched_at=row.get('fetched_at_kst'),sha256=sha(p)))
        reports.append(dict(file=p.name,responses=len(rows),events=total))
    write('new_raw_identity.csv',items)
    assert sum(r['responses'] for r in reports)==10
    assert sum(r['events'] for r in reports)==127
    REPORT['new_raw_identity']=dict(status='PASS',files=reports,
        checks='HTTP, resultCode, request/event route-station-sequence-service-date, registry station identity, timestamp date')

def hospital_audit(registry):
    fields=('infotm','routeId','vehId','routeSeq','runSeq','staOrder','stationId','arrivalDate','depatureDate','RArrivalDate','density')
    source=PUBLIC/'gbis_h404_2026-11-08_to_2026-11-24.csv'
    events=read(source)
    canonical_csv=Counter(tuple(r.get(f,'') for f in fields) for r in events)
    canonical_raw=Counter()
    for row in raw(PUBLIC/'gbis_h404_2026-11-08_to_2026-11-24.jsonl'):
        body=row['payload']['response'].get('msgBody') or {}
        rr=body.get('pastArrivalList') or [];rr=[rr] if isinstance(rr,dict) else rr
        for e in rr:canonical_raw[tuple(str(e.get(f,'')) if e.get(f) is not None else '' for f in fields)]+=1
    assert canonical_csv==canonical_raw
    runs=defaultdict(dict);identities=defaultdict(set)
    for e in events:
        day=date.fromisoformat(e['service_date']);key=(e['service_date'],e['vehId'],e['routeSeq'])
        order=int(e['staOrder']);assert order not in runs[key]
        runs[key][order]=(minute(e['arrivalDate'],day),minute(e['depatureDate'],day),e)
        identities[(key[0],key[1])].add(key[2])
    monotonic_bad=[];leg_durations=[];run_summary=[]
    for key,stops in sorted(runs.items()):
        ordered=[t for order,row in sorted(stops.items()) for t in row[:2] if t is not None]
        if ordered!=sorted(ordered):monotonic_bad.append(key)
        assert not any(t<0 or t>=2880 for t in ordered)
        run_summary.append(dict(service_date=key[0],vehicle_id=key[1],route_sequence=key[2],
            events=len(stops),first_order=min(stops),last_order=max(stops),first_min=min(ordered),last_min=max(ordered),
            has_1=1 in stops,has_61=61 in stops,has_124=124 in stops))
        for begin,end in ((1,61),(61,124)):
            if begin in stops and end in stops and stops[begin][1] is not None and stops[end][0] is not None:
                leg_durations.append(stops[end][0]-stops[begin][1])
    assert not monotonic_bad
    vehicle_spans=defaultdict(list)
    for r in run_summary:
        vehicle_spans[(r['service_date'],r['vehicle_id'])].append((r['first_min'],r['last_min'],r['route_sequence']))
    overlapping_groups=[]
    for vehicle,spans in vehicle_spans.items():
        spans.sort()
        for previous,current in zip(spans,spans[1:]):
            if current[0]<previous[1]:overlapping_groups.append(dict(vehicle_day=vehicle,previous=previous,current=current))
    write('h404_run_group_audit.csv',run_summary)
    h404=[r for r in registry if r['route_id']=='233000378']
    by_order={int(r['stationSeq']):r for r in h404}
    assert len(by_order)==124
    direction_anchors=[dict(stop_sequence=k,station_id=by_order[k]['stationId'],station_name=by_order[k]['stationName'],
                            turn_seq=by_order[k]['turnSeq'],nonboarding=by_order[k]['explicit_nonboarding_label']) for k in (1,61,124)]
    write('route_direction_anchors.csv',direction_anchors)
    details={r['암호화요양기호']:r for r in read(ROOT/'data/destinations/hira_hwaseong_hospital_details_202609.csv')}
    basics=read(ROOT/'data/destinations/hira_hwaseong_hospitals_202609.csv')
    archive=ROOT/'data/destinations/hira_15051059.zip';INPUTS.add(archive)
    zip_checked={}
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        for prefix,extracted in [('1.',basics),('4.',list(details.values()))]:
            member=next(n for n in z.namelist() if n.startswith(prefix))
            data=z.read(member)
            try:text=data.decode('utf-8-sig')
            except UnicodeDecodeError:text=data.decode('cp949')
            source_hira={r['암호화요양기호']:r for r in csv.DictReader(io.StringIO(text))}
            for r in extracted:
                assert r['암호화요양기호'] in source_hira
                assert all(str(value)==source_hira[r['암호화요양기호']][field] for field,value in r.items()),(member,r['요양기관명'])
            zip_checked[member]=len(extracted)
    selected={};screen=[];hours=[]
    for h in basics:
        key=h['암호화요양기호']
        if h['시군구코드명']!='화성만세구' or key not in details or not h['좌표(X)'] or not h['좌표(Y)']:continue
        neighbors={}
        for direction,a,b in (('outbound',2,60),('inbound',62,123)):
            options=[(hav(float(h['좌표(X)']),float(h['좌표(Y)']),float(s['x']),float(s['y'])),s)
                     for s in h404 if a<=int(s['stationSeq'])<=b and s['explicit_nonboarding_label']=='0']
            neighbors[direction]=min(options,key=lambda t:t[0])
        if max(d for d,s in neighbors.values())>500:continue
        selected[key]=(h,details[key],neighbors)
        for direction,(d,s) in neighbors.items():
            screen.append((key,direction,s['stationId'],s['stationSeq'],round(d,1)))
        dt=details[key]
        for weekday in ('월요일','화요일','수요일','목요일','금요일','토요일','일요일'):
            a=dt['진료시작시간_'+weekday];b=dt['진료종료시간_'+weekday]
            hours.append(dict(hospital_name=h['요양기관명'],hospital_key=key,weekday=weekday,
                source_start=a,source_close=b,parsed_start=hhmm(a),parsed_close=hhmm(b),
                lunch_weekday=dt['점심시간_평일'],lunch_saturday=dt['점심시간_토요일'],
                reception_weekday=dt['접수시간_평일'],reception_saturday=dt['접수시간_토요일'],
                sunday_closure=dt['휴진안내_일요일'],holiday_closure=dt['휴진안내_공휴일']))
    assert len(selected)==17
    actual=read(OLD/'hospital_stop_screen.csv')
    actual_screen={(r['hospital_key'],r['direction'],r['station_id'],r['stop_sequence'],float(r['straight_distance_m'])) for r in actual}
    assert actual_screen==set(screen)
    write('hospital_published_hours_audit.csv',hours)
    weekday_names=('월요일','화요일','수요일','목요일','금요일','토요일','일요일')
    by_day=defaultdict(list)
    for key,stops in runs.items():by_day[key[0]].append((key,stops))
    expected_slots=set();return_options={}
    for hkey,(h,dt,near) in selected.items():
        for day,dayruns in by_day.items():
            for origin,direction,back,start,end in [('bio_valley','outbound','inbound',1,124),('suwon','inbound','outbound',61,61)]:
                arr_order=int(near[direction][1]['stationSeq']);back_order=int(near[back][1]['stationSeq'])
                returns=[]
                for key,stops in dayruns:
                    if start in stops and arr_order in stops:
                        dep=stops[start][1];arr=stops[arr_order][0]
                        if dep is not None and arr is not None and dep<=arr:expected_slots.add((hkey,origin,*key,dep))
                    if back_order in stops and end in stops:
                        dep=stops[back_order][1];endtime=stops[end][0]
                        if dep is not None and endtime is not None and dep<=endtime:returns.append((dep,endtime,key[1],key[2]))
                return_options[(hkey,origin,day)]=sorted(returns)
    rows=read(OLD/'hospital_roundtrip_scenarios.csv');seen=set();states=Counter();risk=Counter();risk_main=defaultdict(Counter)
    examples=[];main_cases=[];main=defaultdict(Counter);boundary=Counter();closure_rules=Counter()
    for row in rows:
        hkey=row['hospital_key'];origin=row['origin'];day=row['service_date'];dt=selected[hkey][1]
        dayobj=date.fromisoformat(day);weekday=weekday_names[dayobj.weekday()]
        walk=int(row['assumed_each_walk_min']);dwell=int(row['assumed_visit_min'])
        key=(day,row['outbound_vehicle'],row['outbound_route_sequence'])
        dep=float(row['outbound_departure_min']);arr=float(row['hospital_stop_arrival_min'])
        slot=(hkey,origin,*key,dep);assert slot in expected_slots
        scenario=(*slot,walk,dwell);assert scenario not in seen;seen.add(scenario)
        assert walk in (5,10,15) and dwell in (30,60,120)
        arr_order=int(selected[hkey][2]['outbound' if origin=='bio_valley' else 'inbound'][1]['stationSeq'])
        back_order=int(selected[hkey][2]['inbound' if origin=='bio_valley' else 'outbound'][1]['stationSeq'])
        assert int(row['arrival_stop_order'])==arr_order and int(row['return_stop_order'])==back_order
        assert runs[key][1 if origin=='bio_valley' else 61][1]==dep
        assert runs[key][arr_order][0]==arr
        opens=hhmm(dt['진료시작시간_'+weekday]);closes=hhmm(dt['진료종료시간_'+weekday])
        compare(row,'published_open_min',opens);compare(row,'published_close_min',closes)
        start=finish=ready=None;candidate=None;state='hours_unknown'
        if opens is not None and closes is not None and opens<closes:
            start=max(arr+walk,opens);finish=start+dwell;ready=finish+walk
            if finish>closes:state='visit_exceeds_published_hours'
            else:
                candidate=next((r for r in return_options[(hkey,origin,day)] if r[0]>=ready),None)
                state='recorded_roundtrip_candidate' if candidate else 'no_later_return_record'
        assert row['status']==state,(row['status'],state,hkey,day)
        compare(row,'visit_start_min',start);compare(row,'visit_finish_min',finish);compare(row,'ready_at_return_stop_min',ready)
        compare(row,'return_departure_min',candidate[0] if candidate else None)
        compare(row,'return_origin_arrival_min',candidate[1] if candidate else None)
        compare(row,'conditional_return_wait_min',candidate[0]-ready if candidate else None)
        assert row['return_vehicle']==(candidate[2] if candidate else '')
        assert row['return_route_sequence']==(candidate[3] if candidate else '')
        states[state]+=1
        if walk==10 and dwell==60:main[origin][state]+=1
        if finish is not None and finish==closes:boundary['finish_equals_close']+=1
        if candidate and candidate[0]==ready:boundary['return_equals_ready']+=1
        # Quantify advertised but unimplemented constraints; do not reinterpret as observed failures.
        if candidate:
            lunch_text=dt['점심시간_토요일'] if dayobj.weekday()==5 else dt['점심시간_평일'] if dayobj.weekday()<5 else ''
            reception_text=dt['접수시간_토요일'] if dayobj.weekday()==5 else dt['접수시간_평일'] if dayobj.weekday()<5 else ''
            lunch=periods(lunch_text);reception=periods(reception_text)
            tags=[]
            if lunch and start<lunch[1] and finish>lunch[0]:tags.append('overlaps_parsable_lunch')
            if lunch_text and not lunch:tags.append('unparsed_lunch_text')
            if reception and start>reception[1]:tags.append('starts_after_parsable_reception_close')
            if reception_text and not reception:tags.append('unparsed_reception_text')
            if dayobj.weekday()==6 and '휴진' in dt['휴진안내_일요일']:
                tags.append('sunday_closure_rule_present')
                # The only published-open Sunday facility says first Sunday closed.
                if dt['휴진안내_일요일']=='첫째주 일요일 휴진':
                    closure_rules['first_sunday_rule_evaluated']+=1
                    closure_rules['first_sunday_rule_matches_date']+=dayobj.day<=7
            for tag in tags:
                risk[tag]+=1
                if walk==10 and dwell==60:risk_main[origin][tag]+=1
            if tags and len(examples)<30:
                examples.append(dict(hospital_name=row['hospital_name'],date=day,origin=origin,walk=walk,visit=dwell,
                    visit_start_min=start,visit_finish_min=finish,lunch=lunch_text,reception=reception_text,flags='|'.join(tags)))
            review_tags=[tag for tag in tags if tag in ('overlaps_parsable_lunch','starts_after_parsable_reception_close')]
            if walk==10 and dwell==60 and review_tags:
                main_cases.append(dict(hospital_name=row['hospital_name'],hospital_key=hkey,service_date=day,origin=origin,
                    outbound_vehicle=row['outbound_vehicle'],outbound_route_sequence=row['outbound_route_sequence'],
                    outbound_departure_min=dep,arrival_stop_order=arr_order,return_stop_order=back_order,
                    visit_start_min=start,visit_finish_min=finish,lunch_source=lunch_text,reception_source=reception_text,
                    parsed_lunch_start=lunch[0] if lunch else None,parsed_lunch_end=lunch[1] if lunch else None,
                    parsed_reception_close=reception[1] if reception else None,review_flags='|'.join(review_tags),
                    conditional_only_not_measured_failure=True))
    assert len(expected_slots)==12458 and len(rows)==112122 and len(selected)==17
    assert len(seen)==len(expected_slots)*9
    assert states==Counter(hours_unknown=23607,recorded_roundtrip_candidate=51248,visit_exceeds_published_hours=37267)
    write('conditional_candidate_omitted_constraint_examples.csv',examples)
    write('main_scenario_review_cases.csv',main_cases)
    FINDINGS.append(dict(kind='FINDING',severity='interpretation',
        detail='Published lunch/reception are not enforced by the original conditional model; quantified examples are not actual observed visit failures.',
        candidate_flag_counts=dict(risk),main_10min_60min_by_origin={k:dict(v) for k,v in risk_main.items()},
        unique_main_review_rows=len(main_cases),sunday_rule_date_check=dict(closure_rules)))
    REPORT['hospital_scenario_rederivation']=dict(status='PASS',producer_imported=False,
        raw_to_csv_all_field_event_multiset_match=True,source_events=len(events),source_run_groups=len(runs),
        temporal_monotonicity_violations=len(monotonic_bad),run_group_anchor_counts=dict(Counter((r['has_1'],r['has_61'],r['has_124']) for r in run_summary)),
        same_vehicle_run_span_overlap_count=len(overlapping_groups),same_vehicle_run_span_overlap_examples=overlapping_groups[:10],
        terminal_direction_anchors=direction_anchors,recorded_terminal_leg_duration_min_max=[min(leg_durations),max(leg_durations)],
        hospitals=len(selected),unique_slots=len(expected_slots),scenario_rows=len(rows),statuses=dict(states),
        hira_original_zip_rows_checked=zip_checked,
        main_10min_walk_60min_visit={k:dict(v) for k,v in main.items()},included_boundaries=dict(boundary),
        limitations='403 groups are internally consistent observed traversals; the official operational meaning of routeSeq is not independently established. Public-holiday overrides, September-to-November hour validity, actual entrances and boarding remain unverified.')
    # JSON requires string keys for tuple-group counts.
    REPORT['hospital_scenario_rederivation']['run_group_anchor_counts']={str(k):v for k,v in REPORT['hospital_scenario_rederivation']['run_group_anchor_counts'].items()}

def gap_audit():
    paths=[PUBLIC/'gbis_manse_samples_2026-11-08_to_2026-11-24.jsonl']
    paths+=sorted((ROLL/'daily/representative_routes').glob('*.jsonl'))
    paths+=[OLD/'gbis_representative_2026-11-26.source.jsonl']
    saved={};events_by_key={}
    for p in paths:
        for row in raw(p):
            if row['sDay']>'2026-11-26':continue
            k=(row['sDay'],str(row['routeId']),str(row['stationId']),str(row['staOrder']))
            body=row.get('payload',{}).get('response',{}).get('msgBody') or {}
            events=body.get('pastArrivalList') or [];events=[events] if isinstance(events,dict) else events
            saved[k]=sorted(set(minute(e['depatureDate'],date.fromisoformat(k[0])) for e in events if e.get('depatureDate')))
            events_by_key[k]=events
    extreme=[]
    for row in read(OLD/'selected_thursday_confirmation.csv'):
        k=(row['service_date'],row['route_id'],row['station_id'],row['stop_sequence']);hour=int(row['service_hour']);t=saved[k]
        pairs=[(b-a,a,b) for a,b in zip(t,t[1:]) if a<(hour+1)*60 and b>hour*60]
        duration,a,b=max(pairs)
        assert t[0]<=hour*60 and t[-1]>=(hour+1)*60 and duration==float(row['gap_min'])
        original=[dict(vehicle=e['vehId'],route_seq=e['routeSeq'],run_seq=e['runSeq'],arrival=e.get('arrivalDate'),departure=e.get('depatureDate')) for e in events_by_key[k]]
        extreme.append(dict(route_id=k[1],route_name=row['route_name'],station_id=k[2],stop_sequence=k[3],date=k[0],
            hour=hour,distinct_departures=len(t),gap_start_min=a,gap_end_min=b,gap_min=duration,
            departures_min='|'.join(str(x) for x in t),source_events_json=json.dumps(original,ensure_ascii=False)))
    write('selected_extreme_gap_source_events.csv',extreme)
    repeated=0;groups=read(OLD/'same_weekday_hour_recurrence.csv')
    for row in groups:
        hour=int(row['service_hour']);weekday=int(row['weekday']);evaluated=[]
        for n in range(19):
            day=date(2026,11,8)+timedelta(days=n)
            if day.weekday()!=weekday:continue
            t=saved.get((day.isoformat(),row['route_id'],row['station_id'],row['stop_sequence']),[])
            if len(t)<2 or t[0]>hour*60 or t[-1]<(hour+1)*60:continue
            evaluated.append(max(b-a for a,b in zip(t,t[1:]) if a<(hour+1)*60 and b>hour*60))
        assert len(evaluated)==int(row['assessable_dates'])
        count=sum(g>=60 for g in evaluated)
        assert (count if evaluated else None)==num(row['days_ge_60'])
        repeated+=count>=2
    assert repeated==8188
    REPORT['repeated_gap_audit']=dict(status='PASS',same_weekday_hour_groups=len(groups),groups_ge60_on_at_least2_dates=repeated,
        selected_confirmation_rows=len(extreme),largest_selected_record_gap=max(r['gap_min'] for r in extreme),
        limitations='Extreme values are exact differences between a few returned vehicle events, not a measured service absence or passenger wait. No complete scheduled trips, device capture-rate ground truth or trip-level cancellation evidence is present.')
    FINDINGS.append(dict(kind='FINDING',severity='data_coverage',detail='702-minute and other extreme gaps reproduce from sparse public events; arithmetic is valid but cannot distinguish planned sparse service from lost observations or service cancellation without aligned timetable/capture evidence.'))

def main():
    HERE.mkdir(parents=True,exist_ok=True)
    before={p:sha(p) for p in OLD.iterdir() if p.is_file()}
    rerun_existing()
    registry=read(ROOT/'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv')
    new_raw_audit(registry);hospital_audit(registry);gap_audit()
    assert all(p.exists() and sha(p)==digest for p,digest in before.items()),'Original service files changed'
    REPORT['status']='PASS_WITH_LIMITATIONS'
    REPORT['findings']=FINDINGS
    REPORT['original_service_files_unchanged']=len(before)
    REPORT['input_sha256']={p.relative_to(ROOT).as_posix():sha(p) for p in sorted(INPUTS)}
    REPORT['output_sha256']={p.name:sha(p) for p in sorted(HERE.glob('*.csv'))}
    dump('audit_report.json',REPORT)
    print(json.dumps(REPORT,ensure_ascii=False,indent=2))

if __name__=='__main__':main()
