"""Private batched top-three inference for the selected v2 model."""
from pathlib import Path
import argparse,json,sys
import pandas as pd
import joblib
from evaluate_final import batch_predict,ROOT,O,R
def main():
 parser=argparse.ArgumentParser();parser.add_argument('input_parquet');parser.add_argument('--output');args=parser.parse_args()
 report=json.loads((ROOT/'refresh_training.json').read_text(encoding='utf-8'))
 decision=json.loads((ROOT/'decision.json').read_text(encoding='utf-8'))
 path=Path(report['artifact_path']) if report['status']=='completed' else Path(decision['artifact_path'])
 private_root=O.DATA/'private';source=Path(args.input_parquet).resolve()
 output=Path(args.output).resolve() if args.output else path.parent/'batch_predictions.parquet'
 if not source.is_relative_to(private_root.resolve()) or not output.resolve().is_relative_to(private_root.resolve()):raise ValueError('Keep row data private')
 frame=pd.read_parquet(source,columns=['card_token','origin_key','start_time'])
 frame['start_time']=pd.to_datetime(frame.start_time,errors='raise')
 if frame.start_time.dt.tz is not None:raise ValueError('Use timezone-naive local KST timestamps')
 kind='v2' if report['status']=='completed' or decision['kind']=='v2' else 'v1'
 bundle=joblib.load(path)
 if kind=='v2':
  if bundle['ranker_sha256']!=O.digest(ROOT/'ranker.py'):raise RuntimeError('Feature implementation changed')
  provenance=report if report['status']=='completed' else json.loads((ROOT/f'validation_{decision["period"]}.json').read_text(encoding='utf-8'))
  if provenance['v1_helper_sha256']!=O.digest(R.V1/'train_model.py'):raise RuntimeError('Shared feature helper changed')
 prediction=batch_predict(frame,bundle,kind)
 result=frame.copy()
 for col in ['pred_1','pred_2','pred_3']:result[col]=prediction[col]
 result.to_parquet(output,index=False,compression='zstd')
 print(json.dumps(dict(status='completed',queries=len(result),model_kind=kind)),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('V2_INFERENCE_FAILED',type(exc).__name__,flush=True);sys.exit(1)
