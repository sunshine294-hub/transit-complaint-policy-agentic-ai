"""Rebuild candidates/features from outcome-free queries after loading artifacts."""
from pathlib import Path
import json,sys
import numpy as np
import pandas as pd
import joblib
from train_model import ROOT,OUT,SOURCE,digest,save_json
from predict import predict_frame
def main():
 results=json.loads((ROOT/'results.json').read_text(encoding='utf-8'))
 if digest(SOURCE)!=results['source_sha256']:raise RuntimeError('Source changed')
 if digest(ROOT/'train_model.py')!=results['script_sha256']:raise RuntimeError('Training implementation changed')
 path=OUT/'destination_ranker.joblib'
 if digest(path)!=results['model_sha256']:raise RuntimeError('Model artifact changed')
 bundle=joblib.load(path);pred=pd.read_parquet(OUT/'test_predictions.parquet')
 sample=pred.sample(n=min(512,len(pred)),random_state=20261205).reset_index(drop=True)
 queries=sample[['card_token','origin_key','start_time']].copy()
 actual=predict_frame(queries,bundle)
 cols=[f'predicted_destination_{k}' for k in range(1,4)]
 identical=actual[cols].fillna('').equals(sample[cols].fillna(''))
 if not identical:raise RuntimeError('Full inference replay differs from evaluation')
 test=pd.read_parquet(SOURCE);test=test[test.model_eligible & test.split.eq('test')]
 if len(test)!=len(pred):raise RuntimeError('Prediction row count mismatch')
 stats={}
 for name,mask in [('all',np.ones(len(pred),bool)),('repeated_cards',pred.repeated.to_numpy())]:
  a=pred.loc[mask];truth=a.destination_key
  hit1=a.predicted_destination_1.eq(truth);hit3=a[cols].eq(truth,axis=0).any(axis=1)
  expected=results['test_results'][results['selected_model']][name]
  if not np.isclose(hit1.mean(),expected['top1']) or not np.isclose(hit3.mean(),expected['top3']):raise RuntimeError('Metric recomputation differs')
  stats[name]=dict(queries=len(a),top1=float(hit1.mean()),top3=float(hit3.mean()))
 report=dict(status='PASS',source_sha256_matches=True,training_code_sha256_matches=True,inference_script_sha256=digest(ROOT/'predict.py'),verification_script_sha256=digest(Path(__file__)),model_sha256_matches=True,replayed_queries=len(sample),required_inputs=list(queries.columns),full_inference_identical=identical,recomputed_test_metrics=stats)
 save_json(ROOT/'model_verification.json',report)
 results['serialization_check']='PASS: 512 outcome-free queries regenerated through loaded history, candidates and inference; held-out metrics independently recomputed'
 results['full_inference_verification']='model_verification.json'
 save_json(ROOT/'results.json',results)
 print(json.dumps(report),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:
  save_json(ROOT/'model_verification.json',dict(status='FAILED',error_type=type(exc).__name__))
  print('MODEL_VERIFY_FAILED',type(exc).__name__,flush=True);sys.exit(1)
