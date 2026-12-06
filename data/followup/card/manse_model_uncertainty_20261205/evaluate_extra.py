"""Evaluate newly collected weekdays using the frozen 24-segment intervals."""
from pathlib import Path
import hashlib,json,re
import numpy as np
import interval_poc as P

ROOT=Path(__file__).resolve().parent
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
    lock=json.loads((ROOT/'extra_interval_lock.json').read_text(encoding='utf-8'))
    if sha(ROOT/'interval_poc.json')!=lock['original_poc_sha256']:raise RuntimeError('Frozen PoC changed')
    frozen=lock['frozen_values'];rq=frozen['training_leave_one_day_out_arrival_residual_quantiles_seconds'];rideq=frozen['observed_training_ride_quantiles_seconds']
    profile=json.loads((P.SOURCE/'route737_weekday_endpoint_profile.json').read_text(encoding='utf-8'))
    collected=json.loads((ROOT/'extra_sources.json').read_text(encoding='utf-8'))['sources']
    samples={};statuses={};resolution=set()
    for day in lock['new_dates']:
        files=[x for x in collected if x['service_date']==day]
        if len(files)!=2 or any(x['status']!='received' for x in files):
            statuses[day]='unassessed_missing_or_failed_endpoint';continue
        for record in files:
            body=json.loads((ROOT/'raw'/record['path']).read_text(encoding='utf-8'))
            rows=body['response']['msgBody']['pastArrivalList']
            for row in rows:
                for field in ['arrivalDate','depatureDate']:
                    value=row.get(field)
                    if value:resolution.add('minute' if re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}',value) else 'other')
        old_source=P.SOURCE
        try:
            P.SOURCE=ROOT/'raw';samples[day]=P.pairs(day,files)
        finally:P.SOURCE=old_source
        statuses[day]='observed_endpoint_pairs'
    original=P.pairs('2026-12-01',profile['source_files']['holdout'])
    all_days={'2026-12-01':original,**samples}
    values={};evaluations={}
    for day,observed in all_days.items():
        remaining=list(observed);actual=[];point=[];lo=[];hi=[];rides=[]
        for p in profile['profiles']:
            if not remaining:continue
            best=min(remaining,key=lambda x:abs(x['depart']-p['departure_seconds']))
            if abs(best['depart']-p['departure_seconds'])>900:continue
            remaining.remove(best);base=p['departure_seconds']+p['ride_seconds']
            actual.append(best['arrival']);point.append(base);lo.append(base+rq['p10']);hi.append(base+rq['p90']);rides.append(best['ride'])
        if not actual:statuses[day]='unassessed_no_matched_profile';continue
        values[day]=dict(actual=actual,point=point,lo=lo,hi=hi,rides=rides)
        evaluations[day]=dict(matched_segments=len(actual),unmatched_observed_segments=len(remaining),
                             preboarding_baseline=P.metrics(actual,point,lo,hi),
                             preboarding_residual_median_corrected=P.metrics(actual,[p+rq['p50'] for p in point],lo,hi),
                             boarded_segment_median=P.metrics(rides,[rideq['p50']]*len(rides),[rideq['p10']]*len(rides),[rideq['p90']]*len(rides)))
    def pooled(days):
        keys=['actual','point','lo','hi','rides'];v={k:sum([values[d][k] for d in days if d in values],[]) for k in keys};n=len(v['actual'])
        return dict(days=[d for d in days if d in values],n=n,
                    preboarding_baseline=P.metrics(v['actual'],v['point'],v['lo'],v['hi']),
                    preboarding_residual_median_corrected=P.metrics(v['actual'],[p+rq['p50'] for p in v['point']],v['lo'],v['hi']),
                    boarded_segment_median=P.metrics(v['rides'],[rideq['p50']]*n,[rideq['p10']]*n,[rideq['p90']]*n)) if n else dict(n=0,status='unassessed')
    result=dict(status='completed_extra_dates_frozen_interval_diagnostic',training_dates=frozen['training_dates'],training_segments=24,
                originally_inspected_holdout=evaluations['2026-12-01'],new_dates=lock['new_dates'],source_status=statuses,
                daily_results=evaluations,new_dates_only=pooled(lock['new_dates']),combined_all_four_days=pooled(list(all_days)),
                timestamp_resolution=sorted(resolution),query_time_not_used_as_event_time=True,
                actual_fields=['arrivalDate','depatureDate'],
                interval_values_unchanged_since_before_new_collection=True,configuration_or_quantile_selection_on_new_holdout=False,
                frozen_interval_poc_sha256=lock['original_poc_sha256'],source_ledger_sha256=sha(ROOT/'extra_sources.json'),
                lock_sha256=sha(ROOT/'extra_interval_lock.json'),code_sha256=sha(Path(__file__)),
                limits=['Training five weekdays, original test one Tuesday and new test three weekdays only, single short route segment.',
                        'Provider minute-resolution historical events, not a passenger field survey or future guarantee.',
                        'Point correction and interval coverage are separate diagnostics, not a general accuracy-improvement claim.',
                        'Conditional profile matching uses fixed 900-second one-to-one tolerance; unmatched groups remain unassessed.',
                        'No 15/25 minute teacher-example values substituted; no deployed ETA model.'])
    assert result['originally_inspected_holdout']['preboarding_baseline']==frozen['preboarding_baseline']
    (ROOT/'extra_interval_results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'status':result['status'],'original_N5':result['originally_inspected_holdout']['preboarding_baseline'],'new_dates_only':result['new_dates_only'],'combined':result['combined_all_four_days'],'resolution':result['timestamp_resolution']},ensure_ascii=False))
if __name__=='__main__':main()
