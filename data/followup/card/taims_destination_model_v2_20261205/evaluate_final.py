"""Evaluate locked models on old and newly acquired holdouts, without refitting."""
from pathlib import Path
import json,sys
import numpy as np
import pandas as pd
import joblib
import ranker as R
import train_v2 as T
O=R.old;ROOT=T.ROOT
OUT=O.PRIVATE/'destination_model_v2_20261205'/'evaluation'

def batch_predict(queries,bundle,kind):
 f=queries[['card_token','origin_key','start_time']].copy().reset_index(drop=True)
 f['_qid']=range(len(f));f['destination_key']='__not_used__';f['end_time']=f.start_time
 eligibility=bundle.get('eligible_original_cards',bundle.get('eligible_training_cards',set()))
 dm=bundle.get('dest_map',{s:i for i,s in enumerate(bundle['destinations'])})
 if kind=='v1':
  encoded=O.encode(f,bundle['card_map'],bundle['origin_map'],dm,eligibility);module=O;nf=35
 else:
  encoded=R.encode(f,bundle['card_map'],bundle['origin_map'],dm,eligibility);module=R;nf=R.N_FEATURES
 latest=max((s[3] for s in bundle['history']['stats'].values()),default=0.)
 if latest<1_000_000_000 or latest>=encoded.start_seconds.min():raise RuntimeError('Noncausal model snapshot')
 ds_by=[];dest=[];ptr=[0]
 for row in encoded.itertuples(index=False):
  ds,_=module.candidates(bundle['history'],row);ds_by.append(ds);dest.extend(ds);ptr.append(len(dest))
 X=np.empty((len(dest),nf),dtype=np.float32);n=0
 for row,ds in zip(encoded.itertuples(index=False),ds_by):
  values=module.counters(bundle['history'],row)
  for d in ds:X[n]=module.feature(bundle['history'],row,d,values);n+=1
 if kind=='v1':scores=O.predict_scores(bundle['model'],X)
 else:
  family=bundle.get('family','hgb')
  if family=='legacy_wide':scores=bundle['legacy_estimator'].predict_proba(X[:,:35])[:,1]
  elif family=='blend':
   a=bundle['blend_weight'];scores=a*bundle['estimator'].predict_proba(X)[:,1]+(1-a)*bundle['legacy_estimator'].predict_proba(X[:,:35])[:,1]
  else:scores=bundle['estimator'].predict_proba(X)[:,1]
 arrays=dict(dest=np.asarray(dest,dtype=np.int32),ptr=np.asarray(ptr,dtype=np.int64),truth=np.full(len(encoded),-1))
 pred=O.top_predictions(arrays,scores);labels=bundle['destinations'];result=encoded[['_qid']].copy()
 for k in range(3):result[f'pred_{k+1}']=[labels[d] if d>=0 else None for d in pred[:,k]]
 result['candidates']=[[labels[d] for d in ds] for ds in ds_by]
 return result.sort_values('_qid').reset_index(drop=True)

def metrics(frame,pred,original_eligible,bundle):
 truth=frame.destination_key.reset_index(drop=True);cols=['pred_1','pred_2','pred_3']
 hit1=pred.pred_1.eq(truth).to_numpy();hit3=pred[cols].eq(truth,axis=0).any(axis=1).to_numpy()
 recall=np.array([t in ds for t,ds in zip(truth,pred.candidates)])
 wd=frame.start_time.dt.weekday.to_numpy()
 groups=dict(all=np.ones(len(frame),bool),original_repeated_cards=frame.card_token.isin(original_eligible).to_numpy(),weekdays=wd<5,weekends=wd>=5,
  known_to_model=frame.card_token.isin(bundle['card_map']).to_numpy(),new_to_model=~frame.card_token.isin(bundle['card_map']).to_numpy())
 result={}
 for name,mask in groups.items():
  n=int(mask.sum());result[name]=dict(queries=n,cards=int(frame.loc[mask,'card_token'].nunique()),top1=float(hit1[mask].mean()) if n else None,top3=float(hit3[mask].mean()) if n else None,candidate_recall=float(recall[mask].mean()) if n else None)
 return result

def paired_bootstrap(frame,base,new):
 truth=frame.destination_key.reset_index(drop=True)
 diff=new.pred_1.eq(truth).astype(int)-base.pred_1.eq(truth).astype(int)
 table=pd.DataFrame(dict(card=frame.card_token.to_numpy(),difference=diff,n=1)).groupby('card').agg({'difference':'sum','n':'sum'})
 d=table.difference.to_numpy();n=table.n.to_numpy();rng=np.random.default_rng(O.SEED);values=[]
 for _ in range(400):
  ids=rng.integers(0,len(n),size=len(n));values.append(float(d[ids].sum()/n[ids].sum()))
 return dict(top1_difference=float(diff.mean()),card_cluster_bootstrap_95pct_interval=np.quantile(values,[.025,.975]).tolist(),replicates=400,interpretation='descriptive fixed-cohort card-cluster resampling; not population or external service validation')

def main():
 OUT.mkdir(parents=True,exist_ok=True)
 decision=json.loads((ROOT/'decision.json').read_text(encoding='utf-8'));assert decision['locked']
 locked_path=Path(decision['artifact_path']);assert O.digest(locked_path)==decision['model_sha256']
 bundles={'incumbent_v1':(joblib.load(O.OUT/'destination_ranker.joblib'),'v1')}
 if decision['kind']=='v2':bundles['selected_frozen_v2']=(joblib.load(locked_path),'v2')
 refreshed=json.loads((ROOT/'refresh_training.json').read_text(encoding='utf-8'))
 if refreshed['status']=='completed':
  assert refreshed['decision_sha256']==O.digest(ROOT/'decision.json')
  assert refreshed['source_sha256']==O.digest(T.EXTENDED)
  assert refreshed['model_sha256']==O.digest(Path(refreshed['artifact_path']))
  bundles['refreshed_v2']=(joblib.load(Path(refreshed['artifact_path'])),'v2')
 source=T.EXTENDED;frame=pd.read_parquet(source);frame=frame[frame.model_eligible].copy()
 original=O.SOURCE;oldframe=pd.read_parquet(original);oldtrain=oldframe[oldframe.model_eligible & oldframe.split.eq('train')]
 active=oldtrain.groupby('card_token').service_day.nunique();eligible=set(active[active>=8].index)
 result=dict(status='completed',decision_sha256=O.digest(ROOT/'decision.json'),input_sha256=O.digest(source),new_holdout_used_for_model_selection=False,sets={},checks={})
 for split in ['test','new_test']:
  if split=='test' and (ROOT/'frozen_comparison.json').exists():
   cached=json.loads((ROOT/'frozen_comparison.json').read_text(encoding='utf-8'))
   assert cached['status']=='completed' and cached['decision_sha256']==result['decision_sha256'] and cached['input_sha256']==result['input_sha256']
   assert cached['incumbent_model_sha256']==O.digest(O.OUT/'destination_ranker.joblib') and cached['selected_model_sha256']==decision['model_sha256']
   result['sets']['test']=cached['set_result']
   result['checks']['incumbent_old_test_reproduced']=cached['incumbent_original_metrics_match']
   continue
  subset=frame[frame.split.eq(split)].sort_values(['start_time','card_token','origin_key'],kind='stable').reset_index(drop=True)
  results={};predictions={}
  for name,(bundle,kind) in bundles.items():
   if split=='test' and name=='refreshed_v2':continue  # refreshed training includes old test labels
   pred=batch_predict(subset,bundle,kind);predictions[name]=pred;results[name]=metrics(subset,pred,eligible,bundle)
   private=subset[['card_token','service_day','start_time','origin_key','destination_key']].copy()
   for col in ['pred_1','pred_2','pred_3']:private[col]=pred[col]
   private.to_parquet(OUT/f'{split}_{name}.parquet',index=False,compression='zstd')
   print('FINAL_EVAL',split,name,json.dumps(results[name]['original_repeated_cards']),flush=True)
  comparisons={}
  for name,pred in predictions.items():
   if name=='incumbent_v1':continue
   comparisons[name]=paired_bootstrap(subset,predictions['incumbent_v1'],pred)
  result['sets'][split]=dict(queries=len(subset),dates=sorted(subset.service_day.unique().tolist()),models=results,paired_comparison_all_queries=comparisons)
  if split=='new_test':
   sample=subset.sample(min(256,len(subset)),random_state=O.SEED).reset_index()
   for name,(bundle,kind) in bundles.items():
    replay=batch_predict(sample[['card_token','origin_key','start_time']],joblib.load(Path(refreshed['artifact_path']) if name=='refreshed_v2' else locked_path if name=='selected_frozen_v2' else O.OUT/'destination_ranker.joblib'),kind)
    wanted=predictions[name].iloc[sample['index']][['pred_1','pred_2','pred_3']].reset_index(drop=True)
    assert replay[['pred_1','pred_2','pred_3']].fillna('').equals(wanted.fillna(''))
   result['checks']['outcome_free_loaded_model_replay']=dict(status='PASS',queries=256,models=list(bundles))
 result['limits']=['New holdout is only Monday and Tuesday; no new-weekend generalization claim.','Old test was previously observed.','Refresh effect combines newer history, additional fit labels and selected model; not architecture alone.','Card tokens are not identified people; target is observed final transit stop candidate.']
 O.save_json(ROOT/'final_results.json',result)
 print('FINAL_EVALUATION_COMPLETE',flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('FINAL_EVALUATION_FAILED',type(exc).__name__,flush=True);sys.exit(1)
