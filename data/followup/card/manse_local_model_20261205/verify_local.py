"""Independently recompute local metrics and replay outcome-free model queries."""
from pathlib import Path
import json,sys,gc,subprocess,os
import numpy as np
import pandas as pd
import joblib
import train_local_destination as T
from predict_local import predict_frame

def main():
 report=json.loads((T.ROOT/'local_results.json').read_text(encoding='utf-8'))
 if report.get('status')!='completed':raise RuntimeError('Local fitting has not completed')
 if report['source_sha256']!=T.O.digest(T.SOURCE) or report['enrichment_sha256']!=T.O.digest(T.ENRICHMENT):raise RuntimeError('Source changed')
 if report['code_sha256']!=T.O.digest(T.ROOT/'train_local_destination.py'):raise RuntimeError('Training code changed')
 if report['ranker_sha256']!=T.O.digest(T.V2/'ranker.py') or report['geo_code_sha256']!=T.O.digest(T.ROOT/'geo_features.py'):raise RuntimeError('Feature helper code changed')
 if '--worker' not in sys.argv:
  checks={}
  for condition in report['conditions']:
   for period in ['frozen','refreshed']:
    run=subprocess.run([sys.executable,str(Path(__file__).resolve()),'--worker',condition,period],capture_output=True,text=True)
    lines=[s for s in run.stdout.splitlines() if s.startswith('WORKER_JSON ')]
    if run.returncode or len(lines)!=1:raise RuntimeError('Fresh-process model verification failed')
    checks.update(json.loads(lines[0].removeprefix('WORKER_JSON '))['checks'])
    print('LOCAL_MODEL_VERIFIED',condition,period,flush=True)
  result=dict(status='PASS',training_code_sha256=report['code_sha256'],predict_code_sha256=T.O.digest(T.ROOT/'predict_local.py'),verification_code_sha256=T.O.digest(Path(__file__)),source_sha256=report['source_sha256'],model_loading_policy='one model in a fresh subprocess, sequentially',checks=checks)
  T.save(T.ROOT/'local_verification.json',result);report['verification']='local_verification.json';T.save(T.ROOT/'local_results.json',report)
  print('LOCAL_VERIFICATION_PASS',flush=True);return
 if len(sys.argv)!=4 or sys.argv[2] not in report['conditions'] or sys.argv[3] not in {'frozen','refreshed'}:raise ValueError('Invalid worker condition')
 checks={}
 for condition,result in report['conditions'].items():
  if condition!=sys.argv[2]:continue
  folder=T.PRIVATE/condition;decision=json.loads((T.ROOT/f'decision_{condition}.json').read_text(encoding='utf-8'))
  if not decision['locked'] or result['decision_sha256']!=T.O.digest(T.ROOT/f'decision_{condition}.json'):raise RuntimeError('Local decision changed')
  choices=decision['validation'];selected=max(choices,key=lambda k:(choices[k]['all']['top1'],choices[k]['all']['top3']))
  if selected!=result['selected']:raise RuntimeError('Validation selection mismatch')
  for period,model_path,expected_sha in [('frozen',Path(result['selected_frozen_model']),result['selected_frozen_model_sha256']),('refreshed',Path(result['refreshed_model']),result['refreshed_model_sha256'])]:
   if period!=sys.argv[3]:continue
   if T.O.digest(model_path)!=expected_sha:raise RuntimeError('Local model fingerprint changed')
   # Bounded fresh worker: one model, then process exit releases the object graph.
   # Avoid repeated cyclic-GC scans while unpickling millions of primitive containers.
   gc.disable()
   b=joblib.load(model_path);pred=pd.read_parquet(folder/f'test_{period}_predictions.parquet')
   if len(pred)!=747 or pred.source_row_id.nunique()!=747:raise RuntimeError('Historical expanded test population changed')
   identity=['card_token','service_day','start_time','origin_key','destination_key','collection_count']
   source=pd.read_parquet(T.SOURCE,columns=identity)
   if not source.iloc[pred.source_row_id.to_numpy()][identity].reset_index(drop=True).equals(pred[identity].reset_index(drop=True)):raise RuntimeError('Prediction identity differs from source')
   del source
   latest=max((s[3] for s in b['history']['stats'].values()),default=0.)
   if latest>=T.O.epoch_seconds(pred.start_time).min():raise RuntimeError('Model history overlaps first test query')
   checks[condition+'_'+period]={}
   checks[condition+'_'+period]['bounded_worker_gc_disabled']=not gc.isenabled()
   for group,mask in [('all',np.ones(len(pred),bool)),('legacy_single_tap',pred.collection_count.eq('1').to_numpy()),('multi_tap',pred.collection_count.ne('1').to_numpy()),('first_route_available',pred.first_route.ne('').to_numpy()),('first_route_unavailable',pred.first_route.eq('').to_numpy())]:
    f=pred.loc[mask];expected=result[period]['selected'][group]
    h1=f.pred_1.eq(f.destination_key);h3=f[['pred_1','pred_2','pred_3']].eq(f.destination_key,axis=0).any(axis=1)
    if len(f)!=expected['queries'] or int(h1.sum())!=expected['correct1'] or int(h3.sum())!=expected['correct3']:raise RuntimeError('Local metric recomputation mismatch')
    checks[condition+'_'+period][group]=dict(queries=len(f),correct1=int(h1.sum()),correct3=int(h3.sum()))
   if checks[condition+'_'+period]['legacy_single_tap']['queries']!=449 or checks[condition+'_'+period]['multi_tap']['queries']!=298:raise RuntimeError('Expanded/legacy test split changed')
   sample=pred.sample(n=128,random_state=T.SEED).reset_index(drop=True)
   required=['card_token','origin_key','start_time']+(['first_route'] if condition=='first_route_known' else [])
   actual=predict_frame(sample[required],b)
   cols=['pred_1','pred_2','pred_3']
   if not actual[cols].fillna('').equals(sample[cols].fillna('')):raise RuntimeError('Local outcome-free inference differs')
   checks[condition+'_'+period]['outcome_free_replay']=dict(status='PASS',queries=128,required_inputs=required)
   checks[condition+'_'+period]['source_identity']='PASS'
   baseline_file=folder/('test_frequency_predictions.parquet' if period=='frozen' else 'test_refreshed_frequency_predictions.parquet')
   baseline=pd.read_parquet(baseline_file);base_checks={}
   for group,mask in [('all',np.ones(len(baseline),bool)),('legacy_single_tap',baseline.collection_count.eq('1').to_numpy()),('multi_tap',baseline.collection_count.ne('1').to_numpy())]:
    part=baseline.loc[mask];wanted=result[period]['frequency'][group]
    h1=part.pred_1.eq(part.destination_key);h3=part[['pred_1','pred_2','pred_3']].eq(part.destination_key,axis=0).any(axis=1)
    if len(part)!=wanted['queries'] or int(h1.sum())!=wanted['correct1'] or int(h3.sum())!=wanted['correct3']:raise RuntimeError('Frequency metric recomputation differs')
    base_checks[group]=dict(queries=len(part),correct1=int(h1.sum()),correct3=int(h3.sum()))
   checks[condition+'_'+period]['frequency_metrics']=base_checks
   del b,pred,sample,actual
   # This one-model read-only worker exits immediately; no cyclic scan is needed.
 result=dict(status='PASS',training_code_sha256=report['code_sha256'],predict_code_sha256=T.O.digest(T.ROOT/'predict_local.py'),verification_code_sha256=T.O.digest(Path(__file__)),source_sha256=report['source_sha256'],checks=checks)
 print('WORKER_JSON '+json.dumps(result),flush=True)
 os._exit(0)  # flushed result only; OS releases the bounded verification graph
if __name__=='__main__':
 try:main()
 except Exception as exc:
  if '--worker' not in sys.argv:T.save(T.ROOT/'local_verification.json',dict(status='FAILED',error_type=type(exc).__name__))
  print('LOCAL_VERIFY_FAILED',type(exc).__name__,flush=True);sys.exit(1)
