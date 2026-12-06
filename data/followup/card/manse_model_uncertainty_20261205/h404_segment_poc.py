"""Fixed H404 observed segment, chronological day-held-out duration ranges."""
from pathlib import Path
import hashlib,json,sqlite3
import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
DB=DATA.parent/'dashboard'/'service'/'transit.sqlite'
SQL="""SELECT service_date,route_id,stop_sequence,vehicle_id,route_sequence,run_sequence,
arrival_seconds,departure_seconds,source_id FROM observations
WHERE route_id='233000378' AND stop_sequence IN (28,61)
AND service_date BETWEEN '2026-11-08' AND '2026-12-04'"""
def main():
    db=sqlite3.connect(DB.resolve().as_uri()+'?mode=ro',uri=True)
    db.execute('BEGIN')
    rows=pd.read_sql_query(SQL,db)
    rows_hash=hashlib.sha256(pd.util.hash_pandas_object(rows,index=False).values.tobytes()).hexdigest()
    db.rollback();db.close()
    pairs=[];rejected=0
    for key,g in rows.groupby(['service_date','vehicle_id','route_sequence'],dropna=False,sort=True):
        starts=set(g.loc[g.stop_sequence.eq(28),'departure_seconds'].dropna())
        ends=set(g.loc[g.stop_sequence.eq(61),'arrival_seconds'].dropna())
        if len(starts)!=1 or len(ends)!=1:
            rejected+=1;continue
        depart,arrival=next(iter(starts)),next(iter(ends));duration=arrival-depart
        if not 0<duration<=6*3600:
            rejected+=1;continue
        date=pd.Timestamp(key[0])
        pairs.append(dict(day=key[0],depart=depart,duration=duration,weekday=date.weekday(),hourbin=int(depart//3600)//3))
    f=pd.DataFrame(pairs)
    f=f[f.weekday.lt(5)].copy()
    train=f[f.day.lt('2026-11-28')];test=f[f.day.ge('2026-11-28')]
    if len(train)<10 or len(test)<5:
        result=dict(status='insufficient_prespecified_segment_observations',source_rows=len(rows),
                    matched_weekday_pairs=len(f),train_n=len(train),test_n=len(test),
                    unmatched_or_ambiguous_groups=rejected,sql=SQL,
                    source_rows_fingerprint_sha256=rows_hash,
                    reason='Fixed endpoint observations do not meet >=10 training and >=5 later-date test threshold; no alternate pair selected after inspection.')
        (ROOT/'h404_segment_poc.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
        print(json.dumps(result));return
    actual=test.duration.to_numpy();global_q=np.quantile(train.duration,[.1,.5,.9])
    lows=[];meds=[];highs=[];conditional=0
    for row in test.itertuples():
        bucket=train[train.hourbin.eq(row.hourbin)]
        values=bucket.duration if len(bucket)>=8 else train.duration
        conditional+=len(bucket)>=8
        q=np.quantile(values,[.1,.5,.9]);lows.append(q[0]);meds.append(q[1]);highs.append(q[2])
    def metrics(point,lo,hi):
        p,l,h=map(np.asarray,[point,lo,hi]);return dict(n=len(actual),mae_seconds=float(np.abs(p-actual).mean()),central80_coverage=float(((actual>=l)&(actual<=h)).mean()),upper_p90_coverage=float((actual<=h).mean()),mean_width_seconds=float((h-l).mean()),below_lower_count=int((actual<l).sum()),above_upper_count=int((actual>h).sum()))
    result=dict(status='completed_observed_segment_day_holdout',route='H404',provider_route_id='233000378',provider_sequence_pair=[28,61],
                fixed_before_metrics=True,source='dashboard/service/transit.sqlite observations read-only snapshot',sql=SQL,
                source_rows=len(rows),source_rows_fingerprint_sha256=rows_hash,matched_weekday_pairs=len(f),unmatched_or_ambiguous_groups=rejected,
                train_dates=sorted(train.day.unique()),test_dates=sorted(test.day.unique()),train_n=len(train),test_n=len(test),
                train_duration_quantiles_seconds={k:float(v) for k,v in zip(['p10','p50','p90'],global_q)},
                train_daily_counts={k:int(v) for k,v in train.day.value_counts().sort_index().items()},
                test_daily_counts={k:int(v) for k,v in test.day.value_counts().sort_index().items()},
                median_baseline=metrics(np.repeat(global_q[1],len(test)),np.repeat(global_q[0],len(test)),np.repeat(global_q[2],len(test))),
                mean_baseline_mae_seconds=float(np.abs(actual-train.duration.mean()).mean()),
                time_bin_empirical_quantile_model=metrics(meds,lows,highs),conditional_time_bin_queries=int(conditional),
                method='Weekdays only; train through 2026-11-27; later dates held out; fixed 3-hour departure bins if >=8 training samples, global fallback. P10/P50/P90 empirical linear quantiles.',
                holdout_used_for_bin_or_threshold_selection=False,prediction_time='Actual upstream departure known; predicts downstream segment duration/arrival, not waiting-to-board ETA',
                interval_guaranteed_calibrated=False,code_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                limits=['Provider past-arrival records, not independent field observations; minute resolution.',
                        'One fixed route, direction and stop pair, weekdays only; no transfer or passenger success validation.',
                        'Vehicle/route sequence linkage used privately; missing or ambiguous endpoint groups excluded.',
                        'Empirical intervals can under-cover on later days; no guarantee or deployment.',
                        'This new retrospective check does not evaluate destination or route-choice ranking.'])
    (ROOT/'h404_segment_poc.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:result[k] for k in ['status','train_n','test_n','train_dates','test_dates','train_duration_quantiles_seconds','median_baseline','mean_baseline_mae_seconds','time_bin_empirical_quantile_model']},ensure_ascii=False))
if __name__=='__main__':main()
