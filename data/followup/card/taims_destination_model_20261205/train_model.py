"""Causal destination candidate ranking. All row-level data/models stay private."""
import os
os.environ.setdefault('OMP_NUM_THREADS','4')
os.environ.setdefault('OPENBLAS_NUM_THREADS','4')
from pathlib import Path
from collections import Counter
from datetime import datetime
import hashlib,json,math,sys,time
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import SGDClassifier
from sklearn.preprocessing import StandardScaler

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'교통카드_개인승하차_서울TAIMS'
SOURCE=PRIVATE/'longitudinal_cohort_20261019_20261129'/'journeys'/'validated_journeys.parquet'
OUT=PRIVATE/'destination_model_20261205'
CONTEXTS=['card_origin_time','card_origin_weekday','card_origin','card_weekend','card','origin_weekday','origin','global']
N_FEATURES=35
MAX_CANDIDATES=32
SEED=20261205

def save_json(path,value):
 temp=path.with_suffix('.tmp');temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)
def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(8*1024**2),b''):h.update(b)
 return h.hexdigest()
def epoch_seconds(series):
 # Parquet timestamps may be us or ns. Integer casts preserve that unit.
 return (series-pd.Timestamp('1970-01-01')).dt.total_seconds()
def empty_history():
 return dict(tables=[{} for _ in CONTEXTS],totals=[{} for _ in CONTEXTS],stats={},tops=[{} for _ in CONTEXTS],maxes=[{} for _ in CONTEXTS])
def context_keys(row):
 c,o,w,h,we=row.card,row.origin,row.weekday,row.hourbin,row.weekend
 return [(c,o,h),(c,o,w),(c,o),(c,we),c,(o,w),o,0]
def update(hist,row):
 for i,(table,total,key) in enumerate(zip(hist['tables'],hist['totals'],context_keys(row))):
  if key not in table:table[key]=Counter();total[key]=0
  table[key][row.target]+=1;total[key]+=1
  hist['tops'][i].pop(key,None);hist['maxes'][i].pop(key,None)
 for key in [(row.card,row.origin,row.target),(row.card,row.target)]:
  s=hist['stats'].setdefault(key,[0,0.,0.,0.])
  s[0]+=1;s[1]+=row.sin_time;s[2]+=row.cos_time;s[3]=max(s[3],row.end_seconds)
def counters(hist,row):
 values=[]
 for i,(table,total,key) in enumerate(zip(hist['tables'],hist['totals'],context_keys(row))):
  counts=table.get(key,{})
  if key not in hist['maxes'][i]:hist['maxes'][i][key]=max(counts.values(),default=1)
  values.append((counts,total.get(key,0),hist['maxes'][i][key]))
 return values
def context_score(values,dest):
 fractions=[c.get(dest,0)/max(n,1) for c,n,_ in values]
 return .30*fractions[0]+.20*fractions[1]+.25*fractions[2]+.10*fractions[4]+.15*fractions[6]
def candidates(hist,row):
 values=counters(hist,row);found=set()
 for i,((counts,_,_),k,key) in enumerate(zip(values,[5,5,8,4,5,5,8,3],context_keys(row))):
  if key not in hist['tops'][i]:hist['tops'][i][key]=sorted(counts,key=lambda d:(-counts[d],d))[:8]
  found.update(hist['tops'][i][key][:k])
 ordered=sorted(found,key=lambda d:(-context_score(values,d),d))[:MAX_CANDIDATES]
 return ordered,values
def feature(hist,row,d,values):
 x=[]
 for counts,n,maximum in values:
  count=counts.get(d,0)
  x.extend([math.log1p(count),count/max(n,1),count/max(maximum,1)])
 for key in [(row.card,row.origin,d),(row.card,d)]:
  stat=hist['stats'].get(key)
  if stat:
   similarity=(stat[1]*row.sin_time+stat[2]*row.cos_time)/stat[0]
   age=max(0.,(row.start_seconds-stat[3])/86400.)
   x.extend([similarity,math.exp(-age/7),min(age,60)/60])
  else:x.extend([0.,0.,1.])
 x.extend([row.weekday/6,row.sin_time,row.cos_time,float(row.card>=0),float(row.origin>=0)])
 return x
def baseline_candidates(values):
 for i in [0,2,6,7]:
  if values[i][0]:return [d for d,_ in sorted(values[i][0].items(),key=lambda p:(-p[1],p[0]))[:3]]
 return []
def encode(frame,card_map,origin_map,dest_map,eligible):
 f=frame.copy();f['card']=f.card_token.map(card_map).fillna(-1).astype(int)
 f['origin']=f.origin_key.map(origin_map).fillna(-1).astype(int)
 f['target']=f.destination_key.map(dest_map).fillna(-1).astype(int)
 f['weekday']=f.start_time.dt.weekday;f['hourbin']=f.start_time.dt.hour//3
 f['weekend']=(f.weekday>=5).astype(int)
 angle=2*np.pi*(f.start_time.dt.hour*60+f.start_time.dt.minute)/1440
 f['sin_time']=np.sin(angle);f['cos_time']=np.cos(angle)
 f['start_seconds']=epoch_seconds(f.start_time)
 f['end_seconds']=epoch_seconds(f.end_time)
 f['calendar_day']=f.start_time.dt.strftime('%Y%m%d')
 f['repeated']=f.card_token.isin(eligible)
 return f.sort_values(['start_time','card','origin'],kind='stable').reset_index(drop=True)
def training_pairs(train):
 hist=empty_history();completed=list(train.sort_values('end_time',kind='stable').itertuples(index=False));ptr=0
 rng=np.random.default_rng(SEED);parts=[];yparts=[];queries=covered=fit_queries=0;max_history_end=0.
 for day,group in train.groupby('calendar_day',sort=True):
  boundary=pd.Timestamp(day).timestamp()
  while ptr<len(completed) and completed[ptr].end_seconds<boundary:
   if not completed[ptr].end_time<pd.Timestamp(day):raise RuntimeError('Semantic completion timestamp disagrees with seconds')
   update(hist,completed[ptr]);max_history_end=max(max_history_end,completed[ptr].end_seconds);ptr+=1
  if max_history_end>=boundary:raise RuntimeError('Causal history boundary failure')
  if day<'20261026':continue  # first week is a fixed history warmup, not fitted query rows
  X=[];y=[]
  for row in group.itertuples(index=False):
   ds,values=candidates(hist,row);queries+=1;covered+=row.target in ds
   if not ds:continue
   fit_queries+=1
   # Keep the natural positive, hard negatives and fixed-random negatives.
   pos=[d for d in ds if d==row.target];negative=[d for d in ds if d!=row.target]
   keep=negative[:3];rest=negative[3:]
   if rest:keep.extend(rng.choice(rest,size=min(4,len(rest)),replace=False).tolist())
   for d in pos+keep:X.append(feature(hist,row,d,values));y.append(int(d==row.target))
  a=np.asarray(X,dtype=np.float32).reshape(-1,N_FEATURES);b=np.asarray(y,dtype=np.uint8)
  np.save(OUT/f'fit_{day}_X.npy',a);np.save(OUT/f'fit_{day}_y.npy',b)
  parts.append(OUT/f'fit_{day}_X.npy');yparts.append(OUT/f'fit_{day}_y.npy')
  print('FEATURE_DAY',day,'queries',len(group),'pairs',len(b),flush=True)
 X=np.concatenate([np.load(p) for p in parts]);y=np.concatenate([np.load(p) for p in yparts])
 # Frozen validation/test history includes all and only completed training labels.
 hist=empty_history()
 for row in train.sort_values('end_time',kind='stable').itertuples(index=False):update(hist,row)
 return X,y,hist,dict(warmup='2026-10-19..2026-10-25',fitted_query_period='2026-10-26..2026-11-15',fit_queries=fit_queries,all_queries_after_warmup=queries,candidate_covered_queries=covered,pairs=len(y),positives=int(y.sum()),negative_sampling='natural positive if present + first 3 hard and up to 4 seeded random negatives; no forced target')
def evaluation_arrays(frame,hist,name):
 X=[];dest=[];ptr=[0];truth=[];base=[];freq=[]
 for row in frame.itertuples(index=False):
  ds,values=candidates(hist,row)
  for d in ds:X.append(feature(hist,row,d,values));freq.append(context_score(values,d))
  dest.extend(ds);ptr.append(len(dest));truth.append(row.target)
  b=baseline_candidates(values);base.append(b+[-2]*(3-len(b)))
 arrays=dict(X=np.asarray(X,dtype=np.float32),dest=np.asarray(dest,dtype=np.int32),ptr=np.asarray(ptr,dtype=np.int64),truth=np.asarray(truth,dtype=np.int32),baseline=np.asarray(base,dtype=np.int32),frequency=np.asarray(freq,dtype=np.float32))
 for key,value in arrays.items():np.save(OUT/f'{name}_{key}.npy',value)
 print('EVALUATION_FEATURES',name,'queries',len(frame),'pairs',len(dest),flush=True)
 return arrays
def top_predictions(arrays,scores):
 result=np.full((len(arrays['truth']),3),-2,dtype=np.int32)
 for i,(a,b) in enumerate(zip(arrays['ptr'][:-1],arrays['ptr'][1:])):
  order=np.lexsort((arrays['dest'][a:b],-scores[a:b]))[:3]
  result[i,:len(order)]=arrays['dest'][a:b][order]
 return result
def report_metrics(frame,arrays,pred):
 truth=arrays['truth'];hit1=pred[:,0]==truth;hit3=(pred==truth[:,None]).any(axis=1)
 recalled=np.array([truth[i] in arrays['dest'][a:b] for i,(a,b) in enumerate(zip(arrays['ptr'][:-1],arrays['ptr'][1:]))])
 groups={'all':np.ones(len(frame),bool),'repeated_cards':frame.repeated.to_numpy(),'known_cards':frame.card.ge(0).to_numpy(),'new_cards':frame.card.lt(0).to_numpy(),'weekdays':frame.weekday.lt(5).to_numpy(),'weekends':frame.weekday.ge(5).to_numpy()}
 result={}
 for name,mask in groups.items():
  n=int(mask.sum());result[name]=dict(queries=n,cards=int(frame.loc[mask,'card_token'].nunique()),top1=float(hit1[mask].mean()) if n else None,top3=float(hit3[mask].mean()) if n else None,candidate_recall=float(recalled[mask].mean()) if n else None,unseen_training_destination_rate=float((truth[mask]<0).mean()) if n else None)
 return result
def predict_scores(model,X):
 if model['kind']=='linear':return model['estimator'].predict_proba(model['scaler'].transform(X))[:,1]
 return model['estimator'].predict_proba(X)[:,1]
def main():
 OUT.mkdir(parents=True,exist_ok=True)
 source_hash=digest(SOURCE);raw=pd.read_parquet(SOURCE);frame=raw[raw.model_eligible].copy()
 train=frame[frame.split.eq('train')].copy()
 active=train.groupby('card_token').service_day.nunique();eligible=set(active[active>=8].index)
 card_map={v:i for i,v in enumerate(sorted(train.card_token.unique()))}
 origin_map={v:i for i,v in enumerate(sorted(train.origin_key.unique()))}
 dests=sorted(train.destination_key.unique());dest_map={v:i for i,v in enumerate(dests)}
 encoded=encode(frame,card_map,origin_map,dest_map,eligible)
 train=encoded[encoded.split.eq('train')].reset_index(drop=True)
 val=encoded[encoded.split.eq('validation')].reset_index(drop=True)
 test=encoded[encoded.split.eq('test')].reset_index(drop=True)
 if train.end_time.max()>=val.start_time.min() or val.end_time.max()>=test.start_time.min():raise RuntimeError('Split temporal overlap')
 started=time.monotonic();X,y,hist,fit_info=training_pairs(train)
 if X.shape[1]!=N_FEATURES:raise RuntimeError('Unexpected feature count')
 va=evaluation_arrays(val,hist,'validation')
 validation={};validation['existing_frequency']=report_metrics(val,va,va['baseline'])
 validation['context_frequency']=report_metrics(val,va,top_predictions(va,va['frequency']))
 estimators={}
 scaler=StandardScaler().fit(X)
 linear=SGDClassifier(loss='log_loss',alpha=0.0001,max_iter=35,tol=0.0001,random_state=SEED,early_stopping=False)
 linear.fit(scaler.transform(X),y);estimators['linear_ranker']=dict(kind='linear',scaler=scaler,estimator=linear)
 joblib.dump(estimators['linear_ranker'],OUT/'linear_ranker.joblib',compress=3)
 validation['linear_ranker']=report_metrics(val,va,top_predictions(va,predict_scores(estimators['linear_ranker'],va['X'])))
 print('VALIDATION','linear_ranker',validation['linear_ranker']['repeated_cards'],flush=True)
 for name,params in [('hgb_15',dict(max_iter=80,max_leaf_nodes=15,l2_regularization=10.)),('hgb_31',dict(max_iter=120,max_leaf_nodes=31,l2_regularization=20.))]:
  estimator=HistGradientBoostingClassifier(learning_rate=.08,min_samples_leaf=100,early_stopping=False,random_state=SEED,**params)
  estimator.fit(X,y);estimators[name]=dict(kind='hgb',estimator=estimator)
  joblib.dump(estimators[name],OUT/f'{name}.joblib',compress=3)
  validation[name]=report_metrics(val,va,top_predictions(va,predict_scores(estimators[name],va['X'])))
  print('VALIDATION',name,validation[name]['repeated_cards'],flush=True)
 # Model selection is fixed to repeated-card validation Top-1, then Top-3.
 chosen=max(validation,key=lambda n:(validation[n]['repeated_cards']['top1'],validation[n]['repeated_cards']['top3']))
 save_json(ROOT/'validation_results.json',dict(selection_metric='repeated-card validation top1 then top3',selected=chosen,models=validation))
 te=evaluation_arrays(test,hist,'test');test_results={}
 for name in ['existing_frequency',chosen]:
  if name in test_results:continue
  if name=='existing_frequency':pred=te['baseline']
  elif name=='context_frequency':pred=top_predictions(te,te['frequency'])
  else:pred=top_predictions(te,predict_scores(estimators[name],te['X']))
  test_results[name]=report_metrics(test,te,pred)
  if name==chosen:chosen_pred=pred
 bundle=dict(version=1,selected=chosen,model=estimators.get(chosen),history=hist,card_map=card_map,origin_map=origin_map,destinations=dests,eligible_training_cards=eligible,source_sha256=source_hash,feature_count=N_FEATURES,training_end='2026-11-15',sample_rule='fixed TAIMS cohort; not population representative')
 artifact=OUT/'destination_ranker.joblib';joblib.dump(bundle,artifact,compress=3)
 # Round-trip inference must agree on an identical query feature batch.
 loaded=joblib.load(artifact)
 if chosen in estimators:
  before=predict_scores(estimators[chosen],te['X'][:1000]);after=predict_scores(loaded['model'],te['X'][:1000])
  if not np.array_equal(before,after):raise RuntimeError('Serialized inference differs')
 private_pred=test[['card_token','service_day','start_time','origin_key','destination_key','repeated']].copy()
 for k in range(3):private_pred[f'predicted_destination_{k+1}']=[dests[i] if i>=0 else None for i in chosen_pred[:,k]]
 private_pred.to_parquet(OUT/'test_predictions.parquet',index=False,compression='zstd')
 manifest=dict(status='completed',source_sha256=source_hash,source_file_scope='private validated journey candidates',script_sha256=digest(Path(__file__)),seed=SEED,feature_count=N_FEATURES,max_candidates=MAX_CANDIDATES,training_queries=len(train),validation_queries=len(val),test_queries=len(test),training_cards=len(card_map),training_destination_classes=len(dests),eligible_training_cards=len(eligible),fit_details=fit_info,selected_model=chosen,validation_results=validation,test_results=test_results,model_sha256=digest(artifact),serialization_check='identical prediction scores after joblib reload',elapsed_seconds=round(time.monotonic()-started,2),limits=['Card token is not an identified person.','Target is an observed transit end-stop candidate, not verified activity destination.','Training feature histories contain labels completed before query calendar day; validation/test history is frozen to training only.','Test was previously inspected for a preliminary baseline; it is not a pristine external holdout.','Ranking scores are not calibrated destination probabilities.','Model and row predictions stay private; no UI deployment performed.'])
 save_json(ROOT/'results.json',manifest)
 print('COMPLETED',json.dumps(dict(selected_model=chosen,test=test_results[chosen]['repeated_cards'],elapsed_seconds=manifest['elapsed_seconds'])),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:
  save_json(ROOT/'run_failure.json',dict(status='failed',error_type=type(exc).__name__))
  print('TRAINING_FAILED',type(exc).__name__,flush=True);sys.exit(1)
