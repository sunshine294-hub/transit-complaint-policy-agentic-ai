"""Private batch inference using only token, boarding stop and boarding time."""
from pathlib import Path
import argparse,json,sys
import numpy as np
import pandas as pd
import joblib
from train_model import ROOT,OUT,PRIVATE,candidates,feature,baseline_candidates,context_score,predict_scores,epoch_seconds

def prepare_queries(frame,bundle):
 required=['card_token','origin_key','start_time']
 if not set(required).issubset(frame.columns):raise ValueError('Missing required query columns')
 f=frame[required].copy();f['start_time']=pd.to_datetime(f.start_time,errors='raise')
 if f.start_time.dt.tz is not None:raise ValueError('Expected timezone-naive local KST timestamps')
 f['card']=f.card_token.map(bundle['card_map']).fillna(-1).astype(int)
 f['origin']=f.origin_key.map(bundle['origin_map']).fillna(-1).astype(int)
 f['weekday']=f.start_time.dt.weekday;f['hourbin']=f.start_time.dt.hour//3
 f['weekend']=(f.weekday>=5).astype(int)
 angle=2*np.pi*(f.start_time.dt.hour*60+f.start_time.dt.minute)/1440
 f['sin_time']=np.sin(angle);f['cos_time']=np.cos(angle)
 f['start_seconds']=epoch_seconds(f.start_time)
 if (f.start_time<pd.Timestamp('2026-11-16')).any():raise ValueError('Query overlaps training history')
 latest=max((s[3] for s in bundle['history']['stats'].values()),default=0.)
 if latest<1_000_000_000 or latest>=f.start_seconds.min():raise ValueError('Legacy or noncausal model history timestamp')
 return f
def predict_frame(frame,bundle):
 prepared=prepare_queries(frame,bundle);predictions=[];ranking_scores=[]
 for row in prepared.itertuples(index=False):
  ds,values=candidates(bundle['history'],row)
  if bundle['selected']=='existing_frequency':
   chosen=baseline_candidates(values);scores=[1/(i+1) for i in range(len(chosen))]
  elif bundle['selected']=='context_frequency':
   s=np.asarray([context_score(values,d) for d in ds],dtype=np.float32)
   order=np.lexsort((np.asarray(ds),-s))[:3]
   chosen=[ds[i] for i in order];scores=[float(s[i]) for i in order]
  elif ds:
   X=np.asarray([feature(bundle['history'],row,d,values) for d in ds],dtype=np.float32)
   if X.shape[1]!=bundle['feature_count']:raise RuntimeError('Feature schema mismatch')
   s=predict_scores(bundle['model'],X);order=np.lexsort((np.asarray(ds),-s))[:3]
   chosen=[ds[i] for i in order];scores=[float(s[i]) for i in order]
  else:chosen=[];scores=[]
  predictions.append([bundle['destinations'][d] for d in chosen]+[None]*(3-len(chosen)))
  ranking_scores.append(scores+[None]*(3-len(scores)))
 result=frame[['card_token','origin_key','start_time']].copy()
 for k in range(3):
  result[f'predicted_destination_{k+1}']=[p[k] for p in predictions]
  result[f'ranking_score_{k+1}']=[p[k] for p in ranking_scores]
 return result
def main():
 parser=argparse.ArgumentParser();parser.add_argument('input_parquet');parser.add_argument('--output',default=str(OUT/'batch_predictions.parquet'));args=parser.parse_args()
 source=Path(args.input_parquet).resolve();target=Path(args.output).resolve()
 if not source.is_relative_to(PRIVATE.resolve()) or not target.is_relative_to(PRIVATE.resolve()):raise ValueError('Input/output must remain in private storage')
 bundle=joblib.load(OUT/'destination_ranker.joblib');frame=pd.read_parquet(source)
 result=predict_frame(frame,bundle);result.to_parquet(target,index=False,compression='zstd')
 print(json.dumps(dict(status='completed',queries=len(result),model=bundle['selected'])),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('INFERENCE_FAILED',type(exc).__name__,flush=True);sys.exit(1)
