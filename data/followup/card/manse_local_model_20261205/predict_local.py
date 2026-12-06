"""Outcome-free local destination inference; all files remain private."""
from pathlib import Path
import argparse,json,sys
import pandas as pd
import joblib
import train_local_destination as T

def prepare(frame,bundle):
 required=['card_token','origin_key','start_time']
 if not set(required).issubset(frame):raise ValueError('Missing boarding query inputs')
 q=frame[required].copy().reset_index(drop=True)
 q['start_time']=pd.to_datetime(q.start_time,errors='raise')
 if q.start_time.dt.tz is not None:raise ValueError('Use naive Korean local timestamps')
 last=max((s[3] for s in bundle['history']['stats'].values()),default=0.)
 if last<1e9 or (len(q) and last>=T.O.epoch_seconds(q.start_time).min()):raise ValueError('Query overlaps model history or time units differ')
 q['source_row_id']=range(len(q));q['service_day']=q.start_time.dt.strftime('%Y%m%d')
 q['destination_key']='__not_used__';q['end_time']=q.start_time;q['split']='inference';q['collection_count']='unknown'
 q['origin_inside_current_manse']=[bool(bundle['geo'].get(key,(None,None,False))[2]) for key in q.origin_key]
 if bundle['condition']=='first_route_known' and 'first_route' in frame:
  q['first_route']=frame.first_route.reset_index(drop=True).fillna('').astype(str)
 else:q['first_route']=''
 return q
def predict_frame(frame,bundle):
 q=prepare(frame,bundle)
 if not len(q):return pd.DataFrame(columns=['card_token','origin_key','start_time','pred_1','pred_2','pred_3'])
 _,pred=T.evaluate(q,bundle)
 return pred.sort_values('source_row_id').reset_index(drop=True)[['card_token','origin_key','start_time','pred_1','pred_2','pred_3']]
def main():
 parser=argparse.ArgumentParser();parser.add_argument('input_parquet');parser.add_argument('--model',required=True);parser.add_argument('--output',default=str(T.PRIVATE/'batch_predictions.parquet'));args=parser.parse_args()
 source=Path(args.input_parquet).resolve();model=Path(args.model).resolve();target=Path(args.output).resolve();private=(T.DATA/'private').resolve()
 if not all(p.is_relative_to(private) for p in [source,model,target]):raise ValueError('Private input/model/output required')
 bundle=joblib.load(model)
 if bundle.get('version')!=1 or bundle.get('feature_count')!=T.features_n(bundle['condition']):raise ValueError('Unknown local model contract')
 result=predict_frame(pd.read_parquet(source),bundle);result.to_parquet(target,index=False,compression='zstd')
 print(json.dumps(dict(status='completed',condition=bundle['condition'],queries=len(result))),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('LOCAL_INFERENCE_FAILED',type(exc).__name__,flush=True);sys.exit(1)
