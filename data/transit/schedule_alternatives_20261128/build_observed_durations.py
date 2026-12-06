"""Historical H404 adjacent-stop duration reference; never a future timetable."""
import csv
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SOURCE = REPO / 'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv'
COVERAGE = SOURCE.with_name(SOURCE.stem + '_coverage.csv')
PARSER=argparse.ArgumentParser(description=__doc__)
PARSER.add_argument('--include-new',action='store_true')
ARGS=PARSER.parse_args()
NEW_SOURCE=HERE/'gbis_h404_2026-11-25_to_2026-11-26.csv'
if ARGS.include_new:
    HERE=HERE/'updated_through_20261126'
    HERE.mkdir(exist_ok=True)

def token(value):
    if str(value).startswith('vehicle_'): return value
    return 'vehicle_'+hashlib.sha256(('H404-public-research-v1|'+str(value)).encode()).hexdigest()[:16] if value else ''

def read(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))

def write(name, rows, fields):
    with (HERE / name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)

def dt(value, day):
    try:
        result=datetime.fromisoformat(value)
        return result if 0 <= (result.date()-date.fromisoformat(day)).days <= 1 else None
    except (TypeError,ValueError):
        return None

def quantile(values, q):
    values=sorted(values); pos=(len(values)-1)*q; low=int(pos); high=min(low+1,len(values)-1)
    return round(values[low]+(values[high]-values[low])*(pos-low),4)

groups=defaultdict(dict); rejected=Counter(); conflicts=set(); rows=read(SOURCE)
if ARGS.include_new:
    rows+=read(NEW_SOURCE)
for r in rows:
    day=r['service_date']; order=int(r['staOrder'])
    if r['routeId']!='233000378' or not r['vehId'] or not r['routeSeq']:
        rejected['invalid_identity']+=1; continue
    direction='toward_suwon' if order<=61 else 'toward_biovalley'
    key=(day,r['vehId'],r['routeSeq'],direction)
    value={'arrival':dt(r['arrivalDate'],day),'departure':dt(r['depatureDate'],day),'station_id':r['stationId'],'station_name':r['station_name']}
    previous=groups[key].get(order)
    if previous is not None and previous!=value:
        conflicts.add(key)
    groups[key][order]=value

samples=[]; expected=Counter()
for key, stops in sorted(groups.items()):
    day,vehicle,run,direction=key
    day_type='saturday' if date.fromisoformat(day).weekday()==5 else 'sunday' if date.fromisoformat(day).weekday()==6 else 'weekday'
    if key in conflicts:
        rejected['conflicting_direction_runs']+=1; continue
    for order,a in sorted(stops.items()):
        if order in (61,124): continue
        bucket=(day_type,direction,order,order+1)
        if a['departure'] is None:
            rejected['missing_start_departure']+=1; continue
        expected[bucket]+=1
        b=stops.get(order+1)
        if b is None or b['arrival'] is None:
            rejected['missing_next_arrival']+=1; continue
        minutes=(b['arrival']-a['departure']).total_seconds()/60
        if minutes<0:
            rejected['negative_duration_pairs']+=1; continue
        if a['arrival'] is not None and a['departure']<a['arrival']:
            rejected['start_departure_before_arrival']+=1; continue
        samples.append({'data_kind':'historical_observed','service_date':day,'day_type':day_type,'direction':direction,
                        'from_sequence':order,'to_sequence':order+1,'from_stop_id':a['station_id'],'to_stop_id':b['station_id'],
                        'from_stop_name':a['station_name'],'to_stop_name':b['station_name'],'vehicle_id':token(vehicle),'route_sequence':run,
                        'departure_kst':a['departure'].isoformat(),'next_arrival_kst':b['arrival'].isoformat(),'duration_minutes':minutes})
aggregated=defaultdict(list)
for r in samples: aggregated[(r['day_type'],r['direction'],r['from_sequence'],r['to_sequence'])].append(r)
summary=[]
for key,bucket in sorted(aggregated.items()):
    values=[r['duration_minutes'] for r in bucket]; days=sorted({r['service_date'] for r in bucket}); first=bucket[0]
    enough=len(values)>=20 and len(days)>=3
    summary.append({k:first[k] for k in ('data_kind','day_type','direction','from_sequence','to_sequence','from_stop_id','to_stop_id','from_stop_name','to_stop_name')} |
                   {'time_scope':'whole_observed_day','sample_count':len(values),'sample_day_count':len(days),'sample_dates':'|'.join(days),
                    'eligible_start_departures':expected[key], 'paired_fraction':round(len(values)/expected[key],6),
                    'min_minutes':min(values),'p10_minutes':quantile(values,.1),'p50_minutes':quantile(values,.5),'p90_minutes':quantile(values,.9),'max_minutes':max(values),
                    'zero_minute_count':sum(x==0 for x in values),'minimum_sample_count':20,'minimum_sample_days':3,
                    'reference_status':'sample_threshold_met' if enough else 'exploratory_low_sample'})
assert len(samples)==sum(r['sample_count'] for r in summary)
assert all(0<=r['paired_fraction']<=1 and r['min_minutes']<=r['p10_minutes']<=r['p50_minutes']<=r['p90_minutes']<=r['max_minutes'] for r in summary)
assert all(r['to_sequence']==r['from_sequence']+1 and r['from_sequence']!=61 for r in samples)
write('historical_adjacent_duration_samples.csv',samples,list(samples[0]))
write('historical_adjacent_duration_quantiles.csv',summary,list(summary[0]))
report={'data_kind':'historical_observed_not_current_schedule','source':str(SOURCE.relative_to(REPO)).replace('\\','/'),
        'source_sha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'input_event_rows':len(rows),
        'source_service_dates':sorted({r['service_date'] for r in rows}),'coverage_status_counts':dict(Counter(r['status'] for r in read(COVERAGE))),
        'direction_run_groups':len(groups),'rejections':dict(rejected),'paired_samples':len(samples),'summary_rows':len(summary),
        'threshold_met_rows':sum(r['reference_status']=='sample_threshold_met' for r in summary),
        'summary_counts_by_day_type':dict(Counter(r['day_type'] for r in summary)),
        'minimum_sample_count':20,'minimum_sample_days':3,'zero_minute_samples':sum(r['duration_minutes']==0 for r in samples),
        'max_duration_minutes':max(r['duration_minutes'] for r in samples),'assertions_passed':True,
        'limitations':['Minute-resolution timestamps; zero minutes do not imply zero travel time.',
                       'Whole-day quantiles do not capture time-of-day traffic.',
                       'Paired fraction is among observed eligible start departures, not actual service completeness.',
                       'Observed samples do not establish current scheduled times or future predictions.',
                       'No percentile sums or synthetic end-to-end timetable are generated.']}
report['output_sha256']={name:hashlib.sha256((HERE/name).read_bytes()).hexdigest() for name in ('historical_adjacent_duration_samples.csv','historical_adjacent_duration_quantiles.csv')}
anchor_samples=[]; anchor_summary=[]
for day_type in ('weekday','saturday','sunday'):
    for start,end in ((1,28),(28,61),(62,95),(95,123)):
        candidate=0; matched=[]
        for key,stops in sorted(groups.items()):
            day,vehicle,run,direction=key
            actual_type='saturday' if date.fromisoformat(day).weekday()==5 else 'sunday' if date.fromisoformat(day).weekday()==6 else 'weekday'
            if actual_type!=day_type or key in conflicts or start not in stops or not stops[start]['departure']:
                continue
            candidate+=1
            if end not in stops or not stops[end]['arrival']:
                continue
            a,b=stops[start],stops[end]
            minutes=(b['arrival']-a['departure']).total_seconds()/60
            if minutes<0:
                continue
            row={'data_kind':'historical_observed','service_date':day,'day_type':day_type,'direction':direction,
                 'from_sequence':start,'to_sequence':end,'from_stop_name':a['station_name'],'to_stop_name':b['station_name'],
                 'vehicle_id':token(vehicle),'route_sequence':run,'departure_kst':a['departure'].isoformat(),
                 'next_arrival_kst':b['arrival'].isoformat(),'duration_minutes':minutes}
            anchor_samples.append(row); matched.append(row)
        if not matched: continue
        values=[r['duration_minutes'] for r in matched]; days=sorted({r['service_date'] for r in matched})
        anchor_summary.append({'data_kind':'historical_observed','day_type':day_type,'direction':matched[0]['direction'],
            'from_sequence':start,'to_sequence':end,'from_stop_name':matched[0]['from_stop_name'],'to_stop_name':matched[0]['to_stop_name'],
            'sample_count':len(values),'sample_day_count':len(days),'sample_dates':'|'.join(days),'eligible_start_departures':candidate,
            'paired_fraction':round(len(values)/candidate,6),'p10_minutes':quantile(values,.1),'p50_minutes':quantile(values,.5),'p90_minutes':quantile(values,.9),
            'min_minutes':min(values),'max_minutes':max(values),'minimum_sample_count':20,'minimum_sample_days':3,
            'reference_status':'sample_threshold_met' if len(values)>=20 and len(days)>=3 else 'exploratory_low_sample'})
write('historical_anchor_duration_samples.csv',anchor_samples,list(anchor_samples[0]))
write('historical_anchor_duration_quantiles.csv',anchor_summary,list(anchor_summary[0]))
assert all(r['p10_minutes']<=r['p50_minutes']<=r['p90_minutes'] for r in anchor_summary)
report['anchor_segments']=[[1,28],[28,61],[62,95],[95,123]]
report['anchor_samples']=len(anchor_samples); report['anchor_summary_rows']=len(anchor_summary)
report['anchor_threshold_met_rows']=sum(r['reference_status']=='sample_threshold_met' for r in anchor_summary)
report['output_sha256'].update({name:hashlib.sha256((HERE/name).read_bytes()).hexdigest() for name in ('historical_anchor_duration_samples.csv','historical_anchor_duration_quantiles.csv')})
holdout_details=[]; holdout_summary=[]
for kind,all_samples in [('adjacent',samples),('anchor',anchor_samples)]:
    for day_type in ('weekday','saturday','sunday'):
        selected=[r for r in all_samples if r['day_type']==day_type]
        test_day=max(r['service_date'] for r in selected)
        train=defaultdict(list); tests=defaultdict(list)
        for r in selected:
            key=(r['direction'],r['from_sequence'],r['to_sequence'])
            (tests if r['service_date']==test_day else train)[key].append(r)
        errors=[]; hits=[]; test_total=sum(len(v) for v in tests.values()); evaluated=0; supported=0
        for key,test in sorted(tests.items()):
            training=train.get(key,[]); values=[r['duration_minutes'] for r in training]; days=sorted({r['service_date'] for r in training})
            enough=len(values)>=20 and len(days)>=3
            row={'segment_kind':kind,'day_type':day_type,'test_service_date':test_day,'direction':key[0],
                 'from_sequence':key[1],'to_sequence':key[2],'training_sample_count':len(values),'training_day_count':len(days),
                 'training_dates':'|'.join(days),'test_sample_count':len(test),'status':'evaluated' if enough else 'not_evaluated_low_training_sample',
                 'train_p10_minutes':'','train_p50_minutes':'','train_p90_minutes':'','mae_minutes':'','p10_p90_inclusion_rate':''}
            if enough:
                low,median,high=(quantile(values,p) for p in (.1,.5,.9))
                absolute=[abs(r['duration_minutes']-median) for r in test]
                included=[low<=r['duration_minutes']<=high for r in test]
                errors+=absolute; hits+=included; evaluated+=len(test); supported+=1
                row.update(train_p10_minutes=low,train_p50_minutes=median,train_p90_minutes=high,
                           mae_minutes=round(sum(absolute)/len(absolute),4),p10_p90_inclusion_rate=round(sum(included)/len(included),6))
            holdout_details.append(row)
        holdout_summary.append({'segment_kind':kind,'day_type':day_type,'test_service_date':test_day,
            'training_service_dates':sorted({r['service_date'] for r in selected if r['service_date']!=test_day}),
            'test_sample_count':test_total,'evaluated_sample_count':evaluated,'sample_coverage':round(evaluated/test_total,6) if test_total else None,
            'test_segment_count':len(tests),'evaluated_segment_count':supported,
            'mae_minutes':round(sum(errors)/len(errors),4) if errors else None,
            'p10_p90_inclusion_rate':round(sum(hits)/len(hits),6) if hits else None,
            'status':'evaluated' if evaluated else 'not_evaluated_low_training_sample'})
write('date_holdout_by_segment.csv',holdout_details,list(holdout_details[0]))
assert all(r['test_service_date'] not in r['training_dates'].split('|') for r in holdout_details)
holdout={'method':'Latest observed date held out separately within each day type; earlier dates train segment median and empirical P10/P90.',
         'minimum_training_samples':20,'minimum_training_days':3,'assert_no_training_test_date_overlap':True,
         'quantile_interpolation':'linear at (n-1)*q','summary':holdout_summary,
         'limitations':['Single held-out day per day type; no generalization to current operation established.',
                        'Empirical P10/P90 inclusion is observed coverage, not a guaranteed confidence interval.',
                        'Adjacent and anchor scores describe overlapping trips and must not be pooled.',
                        'No sums of segment quantiles are used for whole-journey intervals.']}
(HERE/'date_holdout_verification.json').write_text(json.dumps(holdout,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
report['holdout_summary']=holdout_summary
report['output_sha256']['date_holdout_by_segment.csv']=hashlib.sha256((HERE/'date_holdout_by_segment.csv').read_bytes()).hexdigest()
report['exported_vehicle_ids']='stable pseudonyms; idempotent vehicle_ prefix'
if ARGS.include_new:
    report['additional_source']=str(NEW_SOURCE.relative_to(REPO)).replace('\\','/')
    report['additional_source_sha256']=hashlib.sha256(NEW_SOURCE.read_bytes()).hexdigest()
    report['additional_coverage_status_counts']=dict(Counter(r['status'] for r in read(NEW_SOURCE.with_name(NEW_SOURCE.stem+'_coverage.csv'))))
(HERE/'duration_verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=True))
