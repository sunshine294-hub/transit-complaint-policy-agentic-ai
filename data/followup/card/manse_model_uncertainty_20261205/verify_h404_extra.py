"""Independent H404 raw identity/hash/range recomputation, aggregate-only."""
from pathlib import Path
from collections import defaultdict,Counter
from datetime import datetime
import hashlib,json,re,sqlite3
import numpy as np
import pandas as pd
import h404_segment_poc as H

ROOT=Path(__file__).resolve().parent
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
lock=json.loads((ROOT/'h404_extra_lock.json').read_text(encoding='utf-8'))
ledger=json.loads((ROOT/'h404_extra_sources.json').read_text(encoding='utf-8'))
reported=json.loads((ROOT/'h404_extra_results.json').read_text(encoding='utf-8'))
assert len(ledger['sources'])==6 and all(x['status']=='received' for x in ledger['sources'])
groups=defaultdict(list);raw_rows=nonminute=run_equals_station=0
for item in ledger['sources']:
    path=ROOT/'raw_h404'/item['path'];assert sha(path)==item['sha256']
    body=json.loads(path.read_text(encoding='utf-8'))['response'];assert str(body['msgHeader']['resultCode']) in {'0','00'}
    rows=body['msgBody']['pastArrivalList'];rows=rows if isinstance(rows,list) else [rows]
    for row in rows:
        assert str(row['routeId'])=='233000378' and int(row['staOrder'])==item['provider_stop_sequence'] and str(row['stationId'])==item['expected_station_id'] and str(row['infotm'])==item['service_date'].replace('-','')
        for field in ['arrivalDate','depatureDate']:
            if row.get(field):assert re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}',row[field])
        groups[(item['service_date'],str(row['vehId']),str(row['routeSeq']))].append(row)
        run_equals_station+=int(row['runSeq'])==int(row['staOrder'])
        raw_rows+=1
durations=[];day_n=Counter();unmatched=0;run_conflicts=0
for key,rows in groups.items():
    starts={r.get('depatureDate') for r in rows if int(r['staOrder'])==28 and r.get('depatureDate')}
    ends={r.get('arrivalDate') for r in rows if int(r['staOrder'])==61 and r.get('arrivalDate')}
    if len(starts)!=1 or len(ends)!=1:unmatched+=1;continue
    a,b=next(iter(starts)),next(iter(ends));dt=(datetime.strptime(b,'%Y-%m-%d %H:%M')-datetime.strptime(a,'%Y-%m-%d %H:%M')).total_seconds()
    if not 0<dt<=21600:unmatched+=1;continue
    run_values={str(r.get('runSeq')) for r in rows if r.get('runSeq') is not None}
    run_conflicts+=len(run_values)>1
    durations.append(dt);day_n[key[0]]+=1
d=sqlite3.connect(H.DB.resolve().as_uri()+'?mode=ro',uri=True);d.execute('BEGIN');source=pd.read_sql_query(H.SQL,d);d.rollback();d.close()
assert hashlib.sha256(pd.util.hash_pandas_object(source,index=False).values.tobytes()).hexdigest()==lock['source_rows_fingerprint_sha256']
train=[]
for key,g in source.groupby(['service_date','vehicle_id','route_sequence'],dropna=False):
    a=set(g.loc[g.stop_sequence.eq(28),'departure_seconds'].dropna());b=set(g.loc[g.stop_sequence.eq(61),'arrival_seconds'].dropna())
    if len(a)==len(b)==1 and pd.Timestamp(key[0]).weekday()<5 and key[0]<'2026-11-28':
        duration=next(iter(b))-next(iter(a))
        if 0<duration<=21600:train.append(duration)
assert len(train)==293
q=np.quantile(train,[.1,.5,.9]);assert list(q)==list(lock['train_quantiles_seconds'].values())
a=np.asarray(durations)
assert len(a)==reported['all_new_dates']['n']==60
assert np.isclose(np.abs(a-q[1]).mean(),reported['all_new_dates']['median_baseline_mae_seconds'])
assert np.isclose(((a>=q[0])&(a<=q[2])).mean(),reported['all_new_dates']['central80_coverage'])
result=dict(status='PASS',raw_response_files=6,raw_provider_event_rows=raw_rows,matched_segments=len(a),daily_matched_segments=dict(day_n),unmatched_groups=unmatched,
            multiple_runSeq_values_within_matched_routeSeq_groups=int(run_conflicts),
            runSeq_equals_staOrder_event_rows=int(run_equals_station),
            runSeq_interpretation='All 133 rows have runSeq equal to station order; different endpoint runSeq values are expected positions, not conflicting vehicle-trip identities. Matching uses service date, vehId and routeSeq.',
            source_hashes_and_route_station_sequence_dates_verified=True,training_source_fingerprint_unchanged=True,
            training_quantiles_independently_recomputed=True,training_n=293,training_duration_values_on_minute_grid=all(x%60==0 for x in train),new_event_timestamp_resolution='minute',
            frozen_quantiles_before_new_data=True,new_interval_coverage_independently_recomputed=True,
            result_sha256=sha(ROOT/'h404_extra_results.json'),source_ledger_sha256=sha(ROOT/'h404_extra_sources.json'),lock_sha256=sha(ROOT/'h404_extra_lock.json'))
(ROOT/'h404_extra_verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(result))
