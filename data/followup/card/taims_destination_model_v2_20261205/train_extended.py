"""Matched-history extension experiment plus validation-selected legacy blending."""
from pathlib import Path
import time,json,sys
import numpy as np
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
import train_v2 as T
R=T.R;O=T.O;ROOT=T.ROOT
def main():
 out=O.PRIVATE/'destination_model_v2_20261205'/'extended';out.mkdir(parents=True,exist_ok=True)
 source,train,val,cm,om,dm,destinations,eligible=T.load_frames('extended')
 started=time.monotonic();X,y,hist,fit=T.training_pairs(train,out);va=T.evaluation_arrays(val,hist)
 print('V2_EXT_VALIDATION_FEATURES',len(va['dest']),flush=True)
 models={};scores={};results={}
 for name,config in T.CONFIGS.items():
  estimator=HistGradientBoostingClassifier(learning_rate=.06,early_stopping=False,random_state=O.SEED,**config)
  estimator.fit(X,y);models[name]=estimator;joblib.dump(estimator,out/f'{name}.joblib',compress=3)
  scores[name]=estimator.predict_proba(va['X'])[:,1]
  results[name]=O.report_metrics(val,va,O.top_predictions(va,scores[name]))
  print('V2_EXT_VALIDATION',name,json.dumps(results[name]['repeated_cards']),flush=True)
 best_new=max(results,key=lambda n:(results[n]['repeated_cards']['top1'],results[n]['repeated_cards']['top3']))
 legacy_path=O.OUT/'destination_ranker.joblib';legacy=joblib.load(legacy_path)
 legacy_estimator=legacy['model']['estimator']
 scores['legacy_wide']=legacy_estimator.predict_proba(va['X'][:,:35])[:,1]
 results['legacy_wide']=O.report_metrics(val,va,O.top_predictions(va,scores['legacy_wide']))
 for alpha in [.25,.5,.75]:
  name=f'blend_{alpha}_{best_new}'
  scores[name]=(1-alpha)*scores['legacy_wide']+alpha*scores[best_new]
  results[name]=O.report_metrics(val,va,O.top_predictions(va,scores[name]))
 chosen=max(results,key=lambda n:(results[n]['repeated_cards']['top1'],results[n]['repeated_cards']['top3']))
 family='blend' if chosen.startswith('blend_') else 'legacy_wide' if chosen=='legacy_wide' else 'hgb'
 new_name=best_new if family!='hgb' else chosen
 alpha=float(chosen.split('_')[1]) if family=='blend' else 0. if family=='legacy_wide' else 1.
 bundle=dict(version=2,period='extended',selected=chosen,family=family,estimator=models[new_name],legacy_estimator=legacy_estimator,blend_weight=alpha,history=hist,card_map=cm,origin_map=om,destinations=destinations,dest_map=dm,eligible_original_cards=eligible,feature_count=R.N_FEATURES,max_candidates=R.MAX_CANDIDATES,training_end='2026-11-15',source_sha256=O.digest(source),ranker_sha256=O.digest(ROOT/'ranker.py'),timestamp_method='timedelta_total_seconds',parameters=T.CONFIGS[new_name],history_policy='training only; completed before query calendar day')
 artifact=out/'destination_ranker_v2.joblib';joblib.dump(bundle,artifact,compress=3)
 result=dict(status='validation_completed',period='extended',train_queries=len(train),validation_queries=len(val),fixed_original_eligible_cards=len(eligible),fit=fit,models=results,selected_model=chosen,family=family,blend_weight=alpha,selected_validation=results[chosen],source_sha256=O.digest(source),training_code_sha256=O.digest(Path(__file__)),shared_training_code_sha256=O.digest(ROOT/'train_v2.py'),ranker_code_sha256=O.digest(ROOT/'ranker.py'),v1_helper_sha256=O.digest(R.V1/'train_model.py'),legacy_model_sha256=O.digest(legacy_path),model_sha256=O.digest(artifact),parameters=T.CONFIGS[new_name],feature_count=R.N_FEATURES,max_candidates=R.MAX_CANDIDATES,elapsed_seconds=round(time.monotonic()-started,2),new_holdout_evaluated=False)
 O.save_json(ROOT/'validation_extended.json',result)
 print('V2_EXT_COMPLETE',chosen,json.dumps(results[chosen]['repeated_cards']),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('V2_EXT_FAILED',type(exc).__name__,flush=True);sys.exit(1)
