"""Apply common midnight completion cutoff without refitting model weights."""
from pathlib import Path
import json
import joblib
import numpy as np
import pandas as pd
import train_routes as T

def main():
    source=pd.read_parquet(T.SOURCE);done={}
    for path in sorted(T.ROOT.glob('*_results.json')):
        result=json.loads(path.read_text(encoding='utf-8'))
        if result.get('status')!='completed_local_route_learning':continue
        name=path.name.removesuffix('_results.json');out=T.PRIVATE/name
        bundle=joblib.load(out/'route_ranker.joblib');history=T.History.restore(bundle['history_state'])
        val=T.order_queries(source[source.origin_inside_current_manse & source.service_day.eq('20180703')].copy(),'20180703')
        target='first_route' if bundle['task']=='first_route' else 'route_sequence'
        truth='first_route_truth_available' if bundle['task']=='first_route' else 'route_sequence_truth_available'
        val['target']=val[target];val['truth_available']=val[truth].astype(bool)
        training=source[source.service_day.le('20180702') & source.end_time.lt(pd.Timestamp('2018-07-03')) & source[truth]]
        eligible=set(training.groupby('card_token').service_day.nunique().loc[lambda s:s>=2].index)
        val['repeated']=val.card_token.isin(eligible);val['new_card']=~val.card_token.isin(set(training.card_token))
        val=T.prepare(val,bundle['conditional_destination']);arrays=T.candidate_arrays(val,history)
        prediction=T.predictions(arrays,bundle['estimator'].predict_proba(arrays['X'])[:,1])
        keep=val.end_time.lt(pd.Timestamp('2018-07-04')).to_numpy()
        revised={'frequency':T.metrics(val,arrays,arrays['baseline'],keep),'learned_ranker':T.metrics(val,arrays,prediction,keep)}
        winner=max(revised,key=lambda key:(revised[key]['expanded_all']['top1'],revised[key]['expanded_all']['top3']))
        previous=bundle['selected']
        if winner!=previous:
            bundle['selected']=winner;joblib.dump(bundle,out/'route_ranker.joblib',compress=3)
        private=pd.read_parquet(out/'test_predictions.parquet')
        for k in range(1,4):private[f'selected_{k}']=private[f'learned_{k}' if winner=='learned_ranker' else f'frequency_{k}']
        private.to_parquet(out/'test_predictions.parquet',index=False,compression='zstd')
        validation=val[['canonical_query_key','card_token','service_day','start_time','end_time','origin_key','destination_key','target','truth_available','observed_legs','collection_count','repeated','new_card']].copy()
        validation['selection_eligible']=keep
        for k in range(3):
            validation[f'frequency_{k+1}']=arrays['baseline'][:,k];validation[f'learned_{k+1}']=prediction[:,k]
        validation.to_parquet(out/'validation_predictions.parquet',index=False,compression='zstd')
        result.setdefault('validation_full_data',result['validation'])
        result.update(validation=revised,validation_selection_rows=int(keep.sum()),validation_boundary_rows_excluded=int((~keep).sum()),
                      selected=winner,selection_before_midnight_cutoff=previous,selection_changed=winner!=previous,
                      model_sha256=T.digest(out/'route_ranker.joblib'),validation_cutoff_finalizer_sha256=T.digest(Path(__file__)))
        T.save_json(path,result)
        T.save_json(T.ROOT/(name+'_selection.json'),dict(locked=True,selection_rule='validation end_time < 2018-07-04 midnight; truth-available all Top1 then Top3',selected=winner,
                   selection_rows=int(keep.sum()),excluded_boundary_rows=int((~keep).sum()),validation=revised))
        done[name]=dict(selection_before=previous,selection_after=winner,selection_changed=winner!=previous,selection_rows=int(keep.sum()),excluded_boundary_rows=int((~keep).sum()))
    T.save_json(T.ROOT/'validation_cutoff_verification.json',dict(status='PASS',comparisons=done,no_weight_refit_performed=True))
    print(json.dumps(done,ensure_ascii=False))

if __name__=='__main__':
    try:main()
    except Exception as exc:
        import traceback
        print('ROUTE_VALIDATION_FINALIZE_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
