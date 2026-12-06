"""Observed vehicle chains and legal lower bounds, never driver duty/rest records."""
import argparse
import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from statistics import median

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
BASE=ROOT/'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv'
NEW=ROOT/'data/transit/schedule_alternatives_20261128/gbis_h404_2026-11-25_to_2026-11-26.csv'
LEGAL_URL='https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=289863&efYd=20260915&chrClsCd=010202'

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def token(value): return value if value.startswith('vehicle_') else 'vehicle_'+hashlib.sha256(('H404-public-research-v1|'+value).encode()).hexdigest()[:16]
def read(path): return list(csv.DictReader(path.open(encoding='utf-8-sig',newline='')))
def write(name,rows):
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as stream:
        w=csv.DictWriter(stream,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
def dump(name,value): (HERE/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def stamp(value):
    try: return datetime.fromisoformat(value) if value else None
    except ValueError: return None
def gap(a,b): return (stamp(b)-stamp(a)).total_seconds()/60 if stamp(a) and stamp(b) else None

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--source',action='append',default=[]); args=parser.parse_args()
    sources=[BASE,NEW]+[ROOT/p for p in args.source]
    groups=defaultdict(dict); counts=Counter(); duplicates=0; conflicts=[]
    for source in sources:
        for row in read(source):
            if row['routeId']!='233000378': continue
            day=row['service_date']; vehicle=token(row['vehId']); seq=int(row['routeSeq']); order=int(row['staOrder'])
            assert 1<=order<=124
            k=(day,vehicle,seq)
            value={f:row.get(f,'') for f in ['stationId','arrivalDate','depatureDate']}
            if order in groups[k]:
                duplicates+=1
                if groups[k][order]!=value: conflicts.append([day,vehicle,seq,order])
                continue
            groups[k][order]=value; counts[day]+=1
    assert not conflicts, conflicts[:3]
    legs=[]; dwell=[]
    for (day,vehicle,seq),stops in sorted(groups.items()):
        for direction,origin,destination in [('toward_suwon',1,61),('toward_biovalley',61,124)]:
            present=any(origin<o<destination for o in stops)
            departure=stops.get(origin,{}).get('depatureDate','')
            if not present and not departure: continue
            arrival=stops.get(destination,{}).get('arrivalDate','')
            duration=gap(departure,arrival)
            legs.append({'service_date':day,'vehicle_token':vehicle,'route_sequence':seq,'direction':direction,'origin_sequence':origin,'destination_sequence':destination,'origin_departure_kst':departure or None,'destination_arrival_kst':arrival or None,'observed_leg_minutes':duration if duration is not None and duration>=0 else None,'origin_record_present':origin in stops,'destination_record_present':destination in stops,'status':'terminal_pair_observed' if duration is not None and duration>=0 else 'terminal_pair_incomplete_or_reversed','driver_id':None,'driver_shift_start_kst':None,'driver_shift_end_kst':None,'driver_rest_minutes':None,'actual_revenue_service_confirmed':False})
        for terminal,arrival_order,departure_run,departure_order in [('suwon',61,seq,61),('biovalley',124,seq+1,1)]:
            arrival=stops.get(arrival_order,{}).get('arrivalDate','')
            next_stops=groups.get((day,vehicle,departure_run),{})
            departure=next_stops.get(departure_order,{}).get('depatureDate','')
            value=gap(arrival,departure)
            if arrival or departure:
                dwell.append({'service_date':day,'vehicle_token':vehicle,'terminal':terminal,'arrival_route_sequence':seq,'departure_route_sequence':departure_run,'arrival_sequence':arrival_order,'departure_sequence':departure_order,'observed_arrival_kst':arrival or None,'observed_next_departure_kst':departure or None,'observed_terminal_event_gap_minutes':value if value is not None and value>=0 else None,'status':'observed_event_gap' if value is not None and value>=0 else 'incomplete_or_reversed','driver_rest_minutes':None,'same_driver_confirmed':False,'legal_compliance_status':'not_assessable_without_driver_and_operating_plan'})
    daily=[]
    for day in sorted(counts):
        dg={k:v for k,v in groups.items() if k[0]==day}; dl=[r for r in legs if r['service_date']==day]; dd=[r for r in dwell if r['service_date']==day]; valid=[r['observed_terminal_event_gap_minutes'] for r in dd if r['observed_terminal_event_gap_minutes'] is not None]
        daily.append({'service_date':day,'observation_event_rows':counts[day],'distinct_observed_vehicle_tokens':len({k[1] for k in dg}),'vehicle_route_sequence_groups':len(dg),'observed_biovalley_departures':sum(bool(v.get(1,{}).get('depatureDate')) for v in dg.values()),'observed_suwon_departures':sum(bool(v.get(61,{}).get('depatureDate')) for v in dg.values()),'complete_terminal_legs':sum(r['status']=='terminal_pair_observed' for r in dl),'incomplete_terminal_legs':sum(r['status']!='terminal_pair_observed' for r in dl),'terminal_gaps_available':len(valid),'terminal_gap_min_minutes':min(valid) if valid else None,'terminal_gap_median_minutes':median(valid) if valid else None,'terminal_gap_max_minutes':max(valid) if valid else None,'actual_assigned_vehicle_count':None,'actual_driver_count':None,'driver_roster_status':'not_acquired','data_kind':'historical_observed_vehicle_events_not_driver_duties'})
    write('daily_observed_operations.csv',daily); write('vehicle_direction_legs.csv',legs); write('observed_terminal_event_gaps.csv',dwell)
    prior_dates={r['service_date'] for p in (BASE,NEW) for r in read(p)}
    write('daily_derived_from_prior_archive.csv',[r for r in daily if r['service_date'] in prior_dates])
    newly_added=[r for r in daily if r['service_date'] not in prior_dates]
    if newly_added: write('daily_newly_acquired_dates.csv',newly_added)
    legal_text=(HERE/'law_current_body.extracted.txt').read_text(encoding='utf-8')
    start=legal_text.index('제44조의6(운수종사자의 휴식시간 보장)'); end=legal_text.index('제45조(',start)
    article=legal_text[start:end]; (HERE/'article44_6.extracted.txt').write_text(article,encoding='utf-8')
    assert all(term in article for term in ['10분','15분','30분','8시간','마을버스운송사업자는','탄력'])
    rules={'kind':'statutory_lower_bound_not_actual_roster','checked_date':'2026-11-28','law_name':'여객자동차 운수사업법 시행규칙','version_effective_date':'2026-09-15','ministerial_order':1621,'article':'44-6','source_url':LEGAL_URL,'source_sha256':sha(HERE/'law_current_body.source.html'),'h404_route_type_code':13,'h404_classification':'ordinary_city_bus','rest_after_one_operation':{'less_than_120_minutes':10,'at_least_120_less_than_240_minutes':15,'at_least_240_minutes':30,'minimum_minutes':True,'operation_boundary':'origin to destination, or back to origin when no rest at destination'},'between_duty_operating_events':{'ordinary_city_bus_minimum_hours':8,'express_and_metropolitan_express_minimum_hours':10,'basis':'previous duty final driving end to next duty first driving start'},'village_exception':'paragraph 2 allows ordinance-based flexibility for village buses; not automatically applicable to H404 ordinary city bus','not_inferable_from_vehicle_events':['driver identity','actual rest','shift change','daily work hours','law compliance'],'actual_h404_driver_roster':None}
    dump('statutory_lower_bounds.json',rules)
    recruitment=(HERE/'hu_driver_recruitment_attachment.extracted.txt').read_text(encoding='utf-8')
    assert '2교대 또는 전일제' in recruitment
    dump('operator_employment_conditions.json',{'kind':'company_wide_recruitment_conditions_not_h404_duty_roster','notice_date':'2026-08-25','notice_number':'2026-348','source_url':'https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1005&q_bbscttSn=20260825131111091','attachment_sha256':sha(HERE/'hu_driver_recruitment_attachment.source.pdf'),'shift_options':['two_shifts_per_day','full_day'],'staggered_start_possible':True,'overtime_or_weekend_work_possible':True,'h404_specific_assignment':None,'h404_actual_shift_change_time':None})
    assert len(daily)==len(counts) and len({r['service_date'] for r in daily})==len(daily)
    assert sum(r['observation_event_rows'] for r in daily)==sum(len(v) for v in groups.values())
    assert all(r['driver_rest_minutes'] is None for r in dwell+legs)
    report={'status':'PASS','input_sources':[{'path':str(p.relative_to(ROOT)).replace('\\','/'),'sha256':sha(p)} for p in sources],'service_dates':[r['service_date'] for r in daily],'days':len(daily),'input_unique_events':sum(counts.values()),'duplicate_event_keys':duplicates,'conflicting_event_keys':len(conflicts),'vehicle_direction_legs':len(legs),'terminal_gap_rows':len(dwell),'valid_terminal_gap_rows':sum(r['status']=='observed_event_gap' for r in dwell),'actual_driver_roster_acquired':False,'new_collection_vs_derivation':'this script derives from archived original events; newly downloaded dates have separate source acquisition records','outputs':{p.name:sha(p) for p in HERE.glob('*.csv')}}
    dump('verification.json',report)
    print(json.dumps({k:report[k] for k in ['status','days','input_unique_events','vehicle_direction_legs','valid_terminal_gap_rows','actual_driver_roster_acquired']}))

if __name__=='__main__': main()
