"""One exploratory fixed quantile/CQR model; departure-known H404 segment only."""
from pathlib import Path
from datetime import datetime,timezone
from collections import defaultdict
import hashlib,json,math,sqlite3
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import GradientBoostingRegressor
import h404_segment_poc as H

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'manse_model_uncertainty_20261205'
CONFIG=dict(loss='quantile',max_depth=2,n_estimators=80,learning_rate=.05,min_samples_leaf=10,random_state=20261205)
FEATURES=['departure_sin','departure_cos','departure_weekday_div6','departure_is_weekend']

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def features(frame):
    start=pd.to_datetime(frame['day'])+pd.to_timedelta(frame['depart'],unit='s')
    seconds=start.dt.hour*3600+start.dt.minute*60+start.dt.second
    phase=2*np.pi*seconds/86400
    return np.column_stack([np.sin(phase),np.cos(phase),start.dt.weekday.to_numpy()/6,(start.dt.weekday>=5).to_numpy().astype(float)])
def ordered_predictions(models,X):return np.sort(np.column_stack([models[q].predict(X) for q in [.1,.5,.9]]),axis=1)
def training_rows(lock):
    d=sqlite3.connect(H.DB.resolve().as_uri()+'?mode=ro',uri=True);d.execute('BEGIN')
    source=pd.read_sql_query(H.SQL,d);d.rollback();d.close()
    fingerprint=hashlib.sha256(pd.util.hash_pandas_object(source,index=False).values.tobytes()).hexdigest()
    if fingerprint!=lock['source_rows_fingerprint_sha256']:raise RuntimeError('Frozen original training source changed')
    rows=[]
    for key,g in source.groupby(['service_date','vehicle_id','route_sequence'],dropna=False):
        if pd.isna(key[1]) or pd.isna(key[2]):continue
        start=set(g.loc[g.stop_sequence.eq(28),'departure_seconds'].dropna());end=set(g.loc[g.stop_sequence.eq(61),'arrival_seconds'].dropna())
        if len(start)!=1 or len(end)!=1:continue
        a,b=next(iter(start)),next(iter(end))
        if 0<b-a<=21600 and pd.Timestamp(key[0]).weekday()<5 and key[0]<'2026-11-28':rows.append(dict(day=key[0],depart=a,duration=b-a))
    frame=pd.DataFrame(rows).sort_values(['day','depart']).reset_index(drop=True)
    if len(frame)!=293:raise RuntimeError('Original training population changed')
    return frame
def test_rows():
    ledger=json.loads((ROOT/'h404_extra_sources.json').read_text(encoding='utf-8'));groups=defaultdict(list)
    for record in ledger['sources']:
        if record['status']!='received':continue
        path=ROOT/'raw_h404'/record['path']
        if sha(path)!=record['sha256']:raise RuntimeError('New source hash changed')
        body=json.loads(path.read_text(encoding='utf-8'))['response'];values=body['msgBody']['pastArrivalList'];values=values if isinstance(values,list) else [values]
        for row in values:
            if str(row['routeId'])!='233000378' or str(row['stationId'])!=record['expected_station_id'] or int(row['staOrder'])!=record['provider_stop_sequence']:raise RuntimeError('New endpoint identity mismatch')
            groups[(record['service_date'],str(row['vehId']),str(row['routeSeq']))].append(row)
    rows=[];unmatched=0
    for key,g in groups.items():
        starts={r.get('depatureDate') for r in g if int(r['staOrder'])==28 and r.get('depatureDate')}
        ends={r.get('arrivalDate') for r in g if int(r['staOrder'])==61 and r.get('arrivalDate')}
        if len(starts)!=1 or len(ends)!=1:unmatched+=1;continue
        a=datetime.strptime(next(iter(starts)),'%Y-%m-%d %H:%M');b=datetime.strptime(next(iter(ends)),'%Y-%m-%d %H:%M');duration=(b-a).total_seconds()
        if not 0<duration<=21600:unmatched+=1;continue
        rows.append(dict(day=key[0],depart=(a-datetime.strptime(key[0],'%Y-%m-%d')).total_seconds(),duration=duration))
    frame=pd.DataFrame(rows).sort_values(['day','depart']).reset_index(drop=True)
    if len(frame)!=60:raise RuntimeError('Fixed new-test population changed')
    return frame,unmatched
def metrics(y,p):
    lo,med,hi=p[:,0],p[:,1],p[:,2]
    return dict(n=len(y),median_mae_seconds=float(np.abs(y-med).mean()),
                central80_coverage=float(((y>=lo)&(y<=hi)).mean()),upper_bound_coverage=float((y<=hi).mean()),
                mean_interval_width_seconds=float(np.mean(hi-lo)),median_interval_width_seconds=float(np.median(hi-lo)),
                below_lower_count=int((y<lo).sum()),above_upper_count=int((y>hi).sum()))
def main():
    started=datetime.now(timezone.utc).isoformat()
    lock=json.loads((ROOT/'h404_extra_lock.json').read_text(encoding='utf-8'))
    frame=training_rows(lock);dates=sorted(frame.day.unique());cut=max(1,min(len(dates)-1,math.floor(.75*len(dates))))
    fit_dates,cal_dates=dates[:cut],dates[cut:]
    fit=frame[frame.day.isin(fit_dates)].copy();cal=frame[frame.day.isin(cal_dates)].copy()
    if max(fit_dates)>=min(cal_dates) or max(cal_dates)>='2026-12-02':raise RuntimeError('Chronological split overlap')
    Xfit,Xcal=features(fit),features(cal);yfit,ycal=fit.duration.to_numpy(),cal.duration.to_numpy()
    models={}
    for q in [.1,.5,.9]:
        model=GradientBoostingRegressor(alpha=q,**CONFIG);model.fit(Xfit,yfit);models[q]=model
    cp=ordered_predictions(models,Xcal)
    scores=np.maximum(cp[:,0]-ycal,ycal-cp[:,2]);k=math.ceil((len(scores)+1)*.8)
    if k>len(scores):raise RuntimeError('Calibration size insufficient for finite-sample order statistic')
    offset=max(0.,float(np.sort(scores)[k-1]))
    # Configuration and calibration are fixed before this script reads new test
    # rows. Their summaries were seen in prior work, hence exploratory labeling.
    fit_lock=dict(status='fixed_one_configuration_before_test_read',created_utc=datetime.now(timezone.utc).isoformat(),
                  configuration=CONFIG,quantiles=[.1,.5,.9],features=FEATURES,fit_dates=fit_dates,calibration_dates=cal_dates,
                  fit_n=len(fit),calibration_n=len(cal),finite_sample_order_k=k,cqr_offset_seconds=offset,
                  prior_test_summaries_already_seen=True,exploratory_followup=True,hyperparameter_search=False,
                  training_source_fingerprint_sha256=lock['source_rows_fingerprint_sha256'],code_sha256=sha(Path(__file__)))
    (ROOT/'h404_quantile_fit_lock.json').write_text(json.dumps(fit_lock,indent=2),encoding='utf-8')
    PRIVATE.mkdir(parents=True,exist_ok=True);artifact=PRIVATE/'h404_quantile_model.joblib'
    bundle=dict(models=models,cqr_offset_seconds=offset,features=FEATURES,configuration=CONFIG,
                fit_dates=fit_dates,calibration_dates=cal_dates,training_source_fingerprint_sha256=lock['source_rows_fingerprint_sha256'])
    joblib.dump(bundle,artifact,compress=3);loaded=joblib.load(artifact)
    if not np.array_equal(ordered_predictions(models,Xcal),ordered_predictions(loaded['models'],Xcal)):raise RuntimeError('Saved model predictions changed')
    test,unmatched=test_rows();Xtest=features(test);y=test.duration.to_numpy();raw=ordered_predictions(loaded['models'],Xtest);corrected=raw.copy();corrected[:,0]-=offset;corrected[:,2]+=offset
    q=lock['train_quantiles_seconds'];baseline=np.tile([q['p10'],q['p50'],q['p90']],(len(test),1))
    corrected_cal=cp.copy();corrected_cal[:,0]-=offset;corrected_cal[:,2]+=offset
    result=dict(status='completed_exploratory_one_config_quantile_cqr',route='H404',sequence_pair=[28,61],
                started_utc=started,training_total_n=293,training_dates=dates,fit_dates=fit_dates,calibration_dates=cal_dates,
                fit_n=len(fit),calibration_n=len(cal),test_dates=sorted(test.day.unique()),test_n=len(test),
                configuration=CONFIG,quantiles=[.1,.5,.9],features=FEATURES,sorting_crossed_quantiles=True,
                cqr=dict(alpha=.2,score='max(q10-y, y-q90)',finite_sample_order_k=k,calibration_n=len(cal),offset_seconds=offset,
                         order_rule='ceil((n_cal+1)*0.8)-th smallest score; max(0,score)',future_coverage_guaranteed=False,
                         upper_bound_interpretation='Upper bound of the symmetrically expanded central-80-percent candidate interval; not a calibrated P90 quantile'),
                calibration_uncorrected=metrics(ycal,cp),calibration_cqr=metrics(ycal,corrected_cal),
                test_constant_quantile_baseline_all293=metrics(y,baseline),test_quantile_model_uncorrected=metrics(y,raw),test_quantile_model_cqr=metrics(y,corrected),
                test_raw_sorted_q90_upper_coverage=float((y<=raw[:,2]).mean()),
                test_cqr_central80_upper_bound_coverage=float((y<=corrected[:,2]).mean()),
                test_sorted_q50_point_mae_seconds=float(np.abs(y-raw[:,1]).mean()),
                point_prediction_unchanged_by_cqr=True,
                quantile_label_note='Sort the three raw quantile estimates per row to remove crossing; raw-q90 coverage refers to the sorted upper estimate. CQR-expanded upper is reported separately.',
                test_daily_metrics={day:dict(n=int(mask.sum()),baseline=metrics(y[mask],baseline[mask]),quantile_cqr=metrics(y[mask],corrected[mask])) for day in sorted(test.day.unique()) for mask in [test.day.eq(day).to_numpy()]},
                unmatched_endpoint_groups=unmatched,artifact_path=str(artifact.relative_to(DATA)),model_sha256=sha(artifact),
                reload_prediction_check=True,code_sha256=sha(Path(__file__)),fit_lock_sha256=sha(ROOT/'h404_quantile_fit_lock.json'),
                source_training_lock_sha256=sha(ROOT/'h404_extra_lock.json'),new_source_ledger_sha256=sha(ROOT/'h404_extra_sources.json'),
                test_used_for_fitting_calibration_or_hyperparameter_search=False,prior_test_summaries_already_seen=True,
                same_run_matching_note='date+vehId+routeSeq; runSeq equals station order in all new records and is not a trip join key',
                limitations=['Exploratory follow-up after seeing the N60 summary; not a fresh external final validation.',
                             'Quantile model fits oldest 75 percent of training dates; calibration uses latest 25 percent, while constant baseline uses all 293 training rows.',
                             'One route/direction/segment, actual upstream departure known; no initial waiting, transfer or final-journey ETA claim.',
                             'Minute-resolution provider past events; model output decimals are statistical values, not finer measurement precision.',
                             'Chronological calibration may drift and is not exchangeable iid; conformal nominal level is not a guaranteed future coverage.',
                             'Single fixed configuration, no additional data collection, no production deployment.'])
    (ROOT/'h404_quantile_model.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:result[k] for k in ['status','fit_dates','calibration_dates','fit_n','calibration_n','test_n','cqr','test_constant_quantile_baseline_all293','test_quantile_model_uncorrected','test_quantile_model_cqr','reload_prediction_check']},ensure_ascii=False))
if __name__=='__main__':main()
