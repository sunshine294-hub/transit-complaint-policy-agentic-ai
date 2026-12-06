"""Independent source, cutoff, model and stored-prediction checks."""
from pathlib import Path
from collections import Counter
import json,sys
import numpy as np
import pandas as pd
import joblib
import ranker as R
import train_v2 as T
O=R.old;ROOT=T.ROOT
def main():
 report=ROOT/'verification.json';O.save_json(report,dict(status='RUNNING'))
 decision=json.loads((ROOT/'decision.json').read_text(encoding='utf-8'))
 refresh=json.loads((ROOT/'refresh_training.json').read_text(encoding='utf-8'))
 final=json.loads((ROOT/'final_results.json').read_text(encoding='utf-8'))
 extension=json.loads((ROOT.parent/'taims_extension_20261205'/'verification.json').read_text(encoding='utf-8'))
 assert extension['status']=='PASS' and decision['locked'] and not final['new_holdout_used_for_model_selection']
 assert decision['model_sha256']==O.digest(Path(decision['artifact_path']))
 assert refresh['status']=='completed' and not refresh['new_test_used_for_fitting'] and not refresh['new_test_used_for_configuration_selection']
 assert refresh['decision_sha256']==final['decision_sha256']==O.digest(ROOT/'decision.json')
 assert refresh['source_sha256']==final['input_sha256']==O.digest(T.EXTENDED)
 assert refresh['model_sha256']==O.digest(Path(refresh['artifact_path']))
 selected=joblib.load(decision['artifact_path']);latest=joblib.load(refresh['artifact_path'])
 assert selected['ranker_sha256']==latest['ranker_sha256']==O.digest(ROOT/'ranker.py')
 assert selected['family']==latest['family'] and selected['blend_weight']==latest['blend_weight']
 assert selected['estimator'].get_params()==latest['estimator'].get_params()
 frame=pd.read_parquet(T.EXTENDED);frame=frame[frame.model_eligible].copy()
 start='20261005' if decision['period']=='extended' else '20261019'
 train=frame[frame.service_day.ge(start) & frame.service_day.le('20261129')]
 assert len(train)==refresh['train_queries'] and train.end_time.max()<pd.Timestamp('2026-11-30')
 expected=Counter(train.destination_key.map(latest['dest_map']).astype(int))
 actual=latest['history']['tables'][7][0]
 assert expected==actual and sum(actual.values())==len(train)
 assert max(s[3] for s in latest['history']['stats'].values())<pd.Timestamp('2026-11-30').timestamp()
 if latest['family'] in ['blend','legacy_wide']:
  probe=np.random.default_rng(20261205).normal(size=(256,35)).astype(np.float32)
  assert np.array_equal(selected['legacy_estimator'].predict_proba(probe),latest['legacy_estimator'].predict_proba(probe))
 original=pd.read_parquet(O.SOURCE);active=original[original.model_eligible & original.split.eq('train')].groupby('card_token').service_day.nunique();eligible=set(active[active>=8].index)
 checked=[];out=O.PRIVATE/'destination_model_v2_20261205'/'evaluation'
 for split,set_report in final['sets'].items():
  source=frame[frame.split.eq(split)].sort_values(['start_time','card_token','origin_key'],kind='stable').reset_index(drop=True)
  assert len(source)==set_report['queries']
  for name,metrics in set_report['models'].items():
   p=pd.read_parquet(out/f'{split}_{name}.parquet')
   keys=['card_token','service_day','start_time','origin_key','destination_key']
   assert p[keys].reset_index(drop=True).equals(source[keys].reset_index(drop=True))
   for group,mask in [('all',np.ones(len(p),bool)),('original_repeated_cards',p.card_token.isin(eligible).to_numpy())]:
    q=p.loc[mask];truth=q.destination_key
    one=float(q.pred_1.eq(truth).mean());three=float(q[['pred_1','pred_2','pred_3']].eq(truth,axis=0).any(axis=1).mean())
    assert len(q)==metrics[group]['queries'] and np.isclose(one,metrics[group]['top1'],rtol=0,atol=1e-12) and np.isclose(three,metrics[group]['top3'],rtol=0,atol=1e-12)
   checked.append(dict(split=split,model=name,rows=len(p),status='PASS'))
 assert final['checks']['outcome_free_loaded_model_replay']['status']=='PASS'
 result=dict(status='PASS',extension_integrity='PASS',locked_validation_decision='PASS',frozen_parameters_preserved='PASS',refreshed_history_matches_only_eligible_pre_20261130_rows=True,refreshed_training_rows=len(train),teacher_weights_preserved=True,latest_model_sha256=refresh['model_sha256'],ranker_code_sha256=O.digest(ROOT/'ranker.py'),verification_code_sha256=O.digest(Path(__file__)),loaded_model_replay=final['checks']['outcome_free_loaded_model_replay'],prediction_checks=checked)
 O.save_json(report,result);print(json.dumps(result),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:
  O.save_json(ROOT/'verification.json',dict(status='FAILED',error_type=type(exc).__name__))
  print('V2_VERIFICATION_FAILED',type(exc).__name__,flush=True);sys.exit(1)
