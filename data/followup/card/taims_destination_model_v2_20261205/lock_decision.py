from pathlib import Path
import json,sys
import ranker as R
O=R.old;ROOT=Path(__file__).resolve().parent
def main():
 first=json.loads((R.V1/'results.json').read_text(encoding='utf-8'))
 choices=[dict(name='incumbent_v1',kind='v1',period='incumbent',artifact_path=str((O.OUT/'destination_ranker.joblib').resolve()),validation=first['validation_results'][first['selected_model']])]
 for period in ['existing','extended']:
  report=json.loads((ROOT/f'validation_{period}.json').read_text(encoding='utf-8'))
  choices.append(dict(name=f'v2_{period}_{report["selected_model"]}',kind='v2',period=period,artifact_path=str((O.PRIVATE/'destination_model_v2_20261205'/period/'destination_ranker_v2.joblib').resolve()),validation=report['selected_validation']))
 chosen=max(choices,key=lambda c:(c['validation']['repeated_cards']['top1'],c['validation']['repeated_cards']['top3']))
 result=dict(locked=True,selection_rule='fixed original repeat-card validation top1, then top3; no test metrics read',selected=chosen,kind=chosen['kind'],period=chosen['period'],artifact_path=chosen['artifact_path'],model_sha256=O.digest(Path(chosen['artifact_path'])),choices=choices,new_holdout_dates=['2026-11-30','2026-12-01'],new_holdout_used_for_selection=False)
 O.save_json(ROOT/'decision.json',result)
 print('DECISION_LOCKED',chosen['name'],json.dumps(chosen['validation']['repeated_cards']),flush=True)
if __name__=='__main__':main()
