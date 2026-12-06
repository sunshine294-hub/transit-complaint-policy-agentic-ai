"""Evaluate the locked frozen model on the previously observed old test only."""
import json,sys
import numpy as np
import pandas as pd
import joblib
import evaluate_final as E
O=E.O;ROOT=E.ROOT
def main():
 decision=json.loads((ROOT/'decision.json').read_text(encoding='utf-8'));assert decision['locked']
 path=E.Path(decision['artifact_path']);assert O.digest(path)==decision['model_sha256']
 raw=pd.read_parquet(E.T.EXTENDED);f=raw[raw.model_eligible & raw.split.eq('test')].sort_values(['start_time','card_token','origin_key'],kind='stable').reset_index(drop=True)
 old=pd.read_parquet(O.SOURCE);active=old[old.model_eligible & old.split.eq('train')].groupby('card_token').service_day.nunique();eligible=set(active[active>=8].index)
 bundles={'incumbent_v1':(joblib.load(O.OUT/'destination_ranker.joblib'),'v1')}
 if decision['kind']=='v2':bundles['selected_frozen_v2']=(joblib.load(path),'v2')
 results={};predictions={};E.OUT.mkdir(parents=True,exist_ok=True)
 for name,(bundle,kind) in bundles.items():
  p=E.batch_predict(f,bundle,kind);predictions[name]=p;results[name]=E.metrics(f,p,eligible,bundle)
  table=f[['card_token','service_day','start_time','origin_key','destination_key']].copy()
  for c in ['pred_1','pred_2','pred_3']:table[c]=p[c]
  table.to_parquet(E.OUT/f'test_{name}.parquet',index=False,compression='zstd')
  print('FROZEN_EVAL',name,json.dumps(results[name]['original_repeated_cards']),flush=True)
 previous=json.loads((R_V1:=E.R.V1/'results.json').read_text(encoding='utf-8'))
 for current_name,old_name in [('all','all'),('original_repeated_cards','repeated_cards')]:
  for metric in ['top1','top3']:assert np.isclose(results['incumbent_v1'][current_name][metric],previous['test_results'][previous['selected_model']][old_name][metric],atol=1e-12)
 comparisons={name:E.paired_bootstrap(f,predictions['incumbent_v1'],p) for name,p in predictions.items() if name!='incumbent_v1'}
 result=dict(status='completed',decision_sha256=O.digest(ROOT/'decision.json'),input_sha256=O.digest(E.T.EXTENDED),incumbent_model_sha256=O.digest(O.OUT/'destination_ranker.joblib'),selected_model_sha256=O.digest(path),new_holdout_evaluated=False,set_result=dict(queries=len(f),dates=sorted(f.service_day.unique().tolist()),models=results,paired_comparison_all_queries=comparisons),incumbent_original_metrics_match=True)
 O.save_json(ROOT/'frozen_comparison.json',result)
 print('FROZEN_COMPARISON_COMPLETE',flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('FROZEN_EVAL_FAILED',type(exc).__name__,flush=True);sys.exit(1)
