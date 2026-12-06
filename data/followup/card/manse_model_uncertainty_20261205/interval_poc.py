"""Offline day-held-out arrival-range diagnostic, using provider past arrivals.

This is one fixed route/two-stop weekday segment, not a production ETA model.
No vehicle identifiers or individual observation rows are logged or exported.
"""
from pathlib import Path
from collections import defaultdict
import hashlib,json
import numpy as np

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
SOURCE=DATA/'transit'/'route_audit_20261202'

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def sec(text,day):
    from datetime import datetime
    if not text:return None
    return (datetime.strptime(text,'%Y-%m-%d %H:%M')-datetime.strptime(day,'%Y-%m-%d')).total_seconds()
def pairs(day,files):
    groups=defaultdict(list)
    for item in files:
        path=SOURCE/item['path']
        if sha(path)!=item['sha256']:raise RuntimeError('Provider source hash mismatch')
        body=json.loads(path.read_text(encoding='utf-8'))['response']
        if str(body['msgHeader']['resultCode']) not in {'0','00'}:raise RuntimeError('Provider response unsuccessful')
        rows=body['msgBody'].get('pastArrivalList',[])
        rows=rows if isinstance(rows,list) else [rows]
        for row in rows:
            if str(row['routeId'])!='216000079':raise RuntimeError('Route mismatch')
            order=int(row['staOrder'])
            if order not in {1,3}:continue
            groups[(str(row['vehId']),str(row['routeSeq']))].append((order,sec(row.get('arrivalDate'),day),sec(row.get('depatureDate'),day)))
    result=[]
    for values in groups.values():
        starts={v[2] for v in values if v[0]==1 and v[2] is not None}
        ends={v[1] for v in values if v[0]==3 and v[1] is not None}
        if len(starts)==len(ends)==1:
            start,end=next(iter(starts)),next(iter(ends))
            if 0<=end-start<=86400:result.append(dict(day=day,depart=start,arrival=end,ride=end-start))
    return result
def quant(values):return {f'p{int(q*100)}':float(np.quantile(values,q,method='linear')) for q in [.1,.5,.9]}
def metrics(actual,point,lower,upper):
    actual,point,lower,upper=map(lambda x:np.asarray(x,dtype=float),[actual,point,lower,upper])
    return dict(n=len(actual),mae_seconds=float(np.abs(point-actual).mean()),
                median_absolute_error_seconds=float(np.median(np.abs(point-actual))),
                central80_coverage=float(((actual>=lower)&(actual<=upper)).mean()),
                below_lower_count=int((actual<lower).sum()),above_upper_count=int((actual>upper).sum()),
                mean_interval_width_seconds=float((upper-lower).mean()),
                upper_p90_coverage=float((actual<=upper).mean()))
def main():
    manifest=json.loads((SOURCE/'endpoint_training_sources.json').read_text(encoding='utf-8'))
    profile=json.loads((SOURCE/'route737_weekday_endpoint_profile.json').read_text(encoding='utf-8'))
    train=[]
    for day in manifest['training_dates']:
        train.extend(pairs(day,[x for x in manifest['sources'] if x['service_date']==day]))
    holdout='2026-12-01'
    if holdout in manifest['training_dates']:raise RuntimeError('Heldout date overlaps training')
    test=pairs(holdout,profile['source_files']['holdout'])
    profiles=profile['profiles']
    assignments=defaultdict(list)
    for row in train:
        closest=min(profiles,key=lambda p:abs(p['departure_seconds']-row['depart']))
        if abs(closest['departure_seconds']-row['depart'])>600:raise RuntimeError('Training cluster mismatch')
        assignments[closest['id']].append(row)
    residuals=[]
    for identifier,rows in assignments.items():
        for row in rows:
            other=[x for x in rows if x['day']!=row['day']]
            if len(other)<2:raise RuntimeError('Insufficient leave-one-day-out support')
            prediction=np.median([x['depart'] for x in other])+np.median([x['ride'] for x in other])
            residuals.append(row['arrival']-prediction)
    rq=quant(residuals);rideq=quant([x['ride'] for x in train])
    actual,points,lower,upper=[],[],[],[]
    remaining=list(test);matched=[]
    for p in profiles:
        if not remaining:break
        best=min(remaining,key=lambda x:abs(x['depart']-p['departure_seconds']))
        if abs(best['depart']-p['departure_seconds'])>900:continue
        remaining.remove(best);base=p['departure_seconds']+p['ride_seconds']
        actual.append(best['arrival']);points.append(base)
        lower.append(base+rq['p10']);upper.append(base+rq['p90']);matched.append(best)
    if len(train)!=24 or len(test)!=5 or len(matched)!=5:raise RuntimeError('Prespecified source population differs')
    point_corrected=[x+rq['p50'] for x in points]
    ride_actual=[x['ride'] for x in matched]
    result=dict(status='completed_offline_retrospective_poc',route='737',segment='Jeongok Port to 365 Camping City, provider sequences 1 to 3',
                training_dates=manifest['training_dates'],holdout_dates=[holdout],training_segments=len(train),holdout_segments=len(test),
                independent_of_live_prediction_fields=True,truth_basis='Provider pastArrival arrivalDate/depatureDate, minute resolution; not independent field survey',
                methods=dict(ride_quantiles='P10/P50/P90 of 24 same-segment weekday travel times; actual departure must already be known',
                             preboarding_arrival='Previously fixed departure-cluster median + ride median; add leave-one-training-day-out arrival residual quantiles pooled over 24 training segments',
                             quantile_interpolation='numpy linear',nominal_central_interval=0.8,nominal_upper_quantile=0.9,
                             holdout_matching='One-to-one fixed profile departure match <=900 seconds, inherited prior source protocol',
                             holdout_used_for_model_or_interval_selection=False),
                observed_training_ride_quantiles_seconds=rideq,training_leave_one_day_out_arrival_residual_quantiles_seconds=rq,
                preboarding_baseline=metrics(actual,points,lower,upper),
                preboarding_residual_median_corrected=metrics(actual,point_corrected,lower,upper),
                boarded_segment_median=metrics(ride_actual,[rideq['p50']]*len(matched),[rideq['p10']]*len(matched),[rideq['p90']]*len(matched)),
                boarded_segment_mean_baseline_mae_seconds=float(np.mean(np.abs(np.asarray(ride_actual)-np.mean([x['ride'] for x in train])))),
                unmatched_holdout_segments=len(remaining),
                source_files={str(p.relative_to(DATA)):sha(p) for p in [SOURCE/'endpoint_training_sources.json',SOURCE/'endpoint_training_observations.json',SOURCE/'route737_weekday_endpoint_profile.json']},
                code_sha256=sha(Path(__file__)),
                limits=['Five weekdays and one held-out Tuesday only; already previously inspected dataset, not a fresh external validation.',
                        'Minute-resolution provider passage records are not passenger boarding success or a complete trip outcome.',
                        'Empirical quantiles do not guarantee calibrated 80/90 percent future coverage.',
                        'This is one short local segment; no long rural route, transfer, waiting or final-destination ETA validation.',
                        'No user-facing fixed 15/25 minute claim or application deployment.'])
    (ROOT/'interval_poc.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:result[k] for k in ['status','training_segments','holdout_segments','observed_training_ride_quantiles_seconds','training_leave_one_day_out_arrival_residual_quantiles_seconds','preboarding_baseline','preboarding_residual_median_corrected','boarded_segment_median','boarded_segment_mean_baseline_mae_seconds']},ensure_ascii=False))
if __name__=='__main__':main()
