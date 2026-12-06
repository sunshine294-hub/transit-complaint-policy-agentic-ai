"""Validation-only v2 experiments. New holdout is evaluated by a separate finalizer."""
import os
os.environ.setdefault('OMP_NUM_THREADS','4')
os.environ.setdefault('OPENBLAS_NUM_THREADS','4')
from pathlib import Path
import argparse,json,math,time,sys
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
import ranker as R
O=R.old
ROOT=Path(__file__).resolve().parent
PRIVATE=O.PRIVATE
SOURCE=O.SOURCE
EXTENDED=O.DATA/'private'/'taims_extension_20261205'/'extended_journeys.parquet'
CONFIGS={'hgb31':dict(max_iter=160,max_leaf_nodes=31,l2_regularization=20.,min_samples_leaf=100),
         'hgb63':dict(max_iter=160,max_leaf_nodes=63,l2_regularization=30.,min_samples_leaf=120)}

def training_pairs(train,out):
 hist=R.empty_history();completed=list(train.sort_values('end_time',kind='stable').itertuples(index=False));ptr=0
 rng=np.random.default_rng(O.SEED);parts=[];yparts=[];queries=covered=0
 first=pd.Timestamp(train.start_time.min().date());warmup_end=first+pd.Timedelta(days=7)
 for day,group in train.groupby('calendar_day',sort=True):
  stamp=pd.Timestamp(day);boundary=stamp.timestamp()
  while ptr<len(completed) and completed[ptr].end_seconds<boundary:
   if not completed[ptr].end_time<stamp:raise RuntimeError('Causal timestamp mismatch')
   R.update(hist,completed[ptr]);ptr+=1
  if stamp<warmup_end:continue
  X=[];y=[]
  for row in group.itertuples(index=False):
   ds,values=R.candidates(hist,row);queries+=1;covered+=row.target in ds
   negatives=[d for d in ds if d!=row.target]
   negatives.sort(key=lambda d:(-O.context_score(values,d),d))
   keep=negatives[:3];rest=negatives[3:]
   if rest:keep.extend(rng.choice(rest,size=min(5,len(rest)),replace=False).tolist())
   if row.target in ds:keep=[row.target]+keep
   for d in keep:X.append(R.feature(hist,row,d,values));y.append(int(d==row.target))
  xp=out/f'fit_{day}_X.npy';yp=out/f'fit_{day}_y.npy'
  np.save(xp,np.asarray(X,dtype=np.float32).reshape(-1,R.N_FEATURES));np.save(yp,np.asarray(y,dtype=np.uint8));parts.append(xp);yparts.append(yp)
  print('V2_FEATURES',out.name,day,'queries',len(group),'pairs',len(y),flush=True)
 X=np.concatenate([np.load(p) for p in parts]);y=np.concatenate([np.load(p) for p in yparts])
 hist=R.empty_history()
 for row in train.sort_values('end_time',kind='stable').itertuples(index=False):R.update(hist,row)
 return X,y,hist,dict(warmup_start=first.strftime('%Y-%m-%d'),fit_start=warmup_end.strftime('%Y-%m-%d'),queries=queries,covered_queries=int(covered),pairs=len(y),positive_pairs=int(y.sum()),negative_rule='natural positive + 3 hard + 5 seeded random negatives')

def evaluation_arrays(frame,hist):
 ds_by_query=[];ptr=[0];dest=[];truth=[]
 for row in frame.itertuples(index=False):
  ds,_=R.candidates(hist,row);ds_by_query.append(ds);dest.extend(ds);ptr.append(len(dest));truth.append(row.target)
 X=np.empty((len(dest),R.N_FEATURES),dtype=np.float32)
 cursor=0
 for row,ds in zip(frame.itertuples(index=False),ds_by_query):
  values=R.counters(hist,row)
  for d in ds:X[cursor]=R.feature(hist,row,d,values);cursor+=1
 return dict(X=X,dest=np.asarray(dest,dtype=np.int32),ptr=np.asarray(ptr,dtype=np.int64),truth=np.asarray(truth,dtype=np.int32))

def load_frames(period):
 source=SOURCE if period=='existing' else EXTENDED
 frame=pd.read_parquet(source);frame=frame[frame.model_eligible].copy()
 train=frame[frame.split.eq('train')].copy();val=frame[frame.split.eq('validation')].copy()
 # Fixed original cohort enables apples-to-apples comparisons.
 original=pd.read_parquet(SOURCE);original=original[original.model_eligible & original.split.eq('train')]
 n=original.groupby('card_token').service_day.nunique();eligible=set(n[n>=8].index)
 cm={v:i for i,v in enumerate(sorted(train.card_token.unique()))};om={v:i for i,v in enumerate(sorted(train.origin_key.unique()))}
 destinations=sorted(train.destination_key.unique());dm={v:i for i,v in enumerate(destinations)}
 encoded=R.encode(pd.concat([train,val],ignore_index=True),cm,om,dm,eligible)
 train=encoded[encoded.split.eq('train')].reset_index(drop=True);val=encoded[encoded.split.eq('validation')].reset_index(drop=True)
 if train.end_time.max()>=val.start_time.min():raise RuntimeError('Train/validation overlap')
 return source,train,val,cm,om,dm,destinations,eligible

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--period',choices=['existing','extended'],default='existing');args=parser.parse_args()
 out=PRIVATE/'destination_model_v2_20261205'/args.period;out.mkdir(parents=True,exist_ok=True)
 source,train,val,cm,om,dm,destinations,eligible=load_frames(args.period)
 started=time.monotonic();X,y,hist,fit=training_pairs(train,out);va=evaluation_arrays(val,hist)
 print('V2_VALIDATION_FEATURES',args.period,'pairs',len(va['dest']),flush=True)
 results={};models={}
 for name,config in CONFIGS.items():
  model=HistGradientBoostingClassifier(learning_rate=.06,early_stopping=False,random_state=O.SEED,**config)
  model.fit(X,y);models[name]=model
  scores=model.predict_proba(va['X'])[:,1];pred=O.top_predictions(va,scores)
  results[name]=O.report_metrics(val,va,pred)
  joblib.dump(model,out/f'{name}.joblib',compress=3)
  print('V2_VALIDATION',args.period,name,json.dumps(results[name]['repeated_cards']),flush=True)
 chosen=max(results,key=lambda n:(results[n]['repeated_cards']['top1'],results[n]['repeated_cards']['top3']))
 bundle=dict(version=2,period=args.period,selected=chosen,estimator=models[chosen],history=hist,card_map=cm,origin_map=om,destinations=destinations,dest_map=dm,eligible_original_cards=eligible,feature_count=R.N_FEATURES,max_candidates=R.MAX_CANDIDATES,training_end='2026-11-15',source_sha256=O.digest(source),ranker_sha256=O.digest(ROOT/'ranker.py'),timestamp_method='timedelta_total_seconds',history_policy='completed before query calendar day; validation/test frozen at training cutoff')
 path=out/'destination_ranker_v2.joblib';joblib.dump(bundle,path,compress=3)
 sample=va['X'][:512];loaded=joblib.load(path)
 assert np.array_equal(models[chosen].predict_proba(sample),loaded['estimator'].predict_proba(sample))
 result=dict(status='validation_completed',period=args.period,train_queries=len(train),validation_queries=len(val),fixed_original_eligible_cards=len(eligible),fit=fit,models=results,selected_model=chosen,selected_validation=results[chosen],source_sha256=O.digest(source),training_code_sha256=O.digest(Path(__file__)),ranker_code_sha256=O.digest(ROOT/'ranker.py'),v1_helper_sha256=O.digest(R.V1/'train_model.py'),model_sha256=O.digest(path),parameters=CONFIGS[chosen],feature_count=R.N_FEATURES,max_candidates=R.MAX_CANDIDATES,elapsed_seconds=round(time.monotonic()-started,2),new_holdout_evaluated=False)
 O.save_json(ROOT/f'validation_{args.period}.json',result)
 print('V2_VALIDATION_COMPLETE',args.period,chosen,json.dumps(results[chosen]['repeated_cards']),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:
  O.save_json(ROOT/'failure.json',dict(status='failed',error_type=type(exc).__name__))
  print('V2_TRAINING_FAILED',type(exc).__name__,flush=True);sys.exit(1)
