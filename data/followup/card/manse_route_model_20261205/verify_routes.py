"""Independent route-label metrics, cutoff selection, and outcome-free reload."""
from collections import Counter
from pathlib import Path
import json,gc,argparse
import joblib
import numpy as np
import pandas as pd
import train_routes as T

def count_metrics(frame,columns,mask):
    actual=mask&frame.truth_available.to_numpy(dtype=bool)
    truth=frame.target.to_numpy();pred=frame[columns].to_numpy(dtype=object)
    n=int(actual.sum())
    return dict(queries=int(mask.sum()),truth_available=n,
                top1=float((pred[actual,0]==truth[actual]).mean()) if n else None,
                top3=float((pred[actual]==truth[actual,None]).any(axis=1).mean()) if n else None)

def main(condition=None):
    verification_path=T.ROOT/('route_verification_'+condition+'.json' if condition else 'route_verification.json')
    T.save_json(verification_path,dict(status='RUNNING'))
    data=pd.read_parquet(T.SOURCE);source_hash=T.digest(T.SOURCE)
    source_test=data[data.origin_inside_current_manse & data.service_day.eq('20180704')]
    original=pd.read_parquet(T.DATA/'private'/'manse_od_transfer_audit_20261205'/'historical_holdout_predictions.parquet')
    original=original[original.service_day.eq('20180704')].reset_index(drop=True)
    identity=['card_token','service_day','start_time','origin_key','destination_key']
    results={}
    for result_path in sorted(T.ROOT.glob('*_results.json')):
        result=json.loads(result_path.read_text(encoding='utf-8'))
        if result.get('status')!='completed_local_route_learning':continue
        name=result_path.name.removesuffix('_results.json');out=T.PRIVATE/name
        if condition and name!=condition:continue
        if result['source_sha256']!=source_hash or result['model_sha256']!=T.digest(out/'route_ranker.joblib'):
            raise RuntimeError('Route source/model hash mismatch')
        bundle=joblib.load(out/'route_ranker.joblib');state=bundle['history_state']
        target='first_route' if bundle['task']=='first_route' else 'route_sequence'
        available='first_route_truth_available' if bundle['task']=='first_route' else 'route_sequence_truth_available'
        train=data[data.service_day.le('20180702') & data.end_time.lt(pd.Timestamp('2018-07-03')) & data[available]]
        if Counter(train[target])!=state['tables'][5][0] or len(train)!=result['train_rows']:
            raise RuntimeError('Saved history differs from completed training labels')
        expected_end=(train.end_time.max()-pd.Timestamp('1970-01-01')).total_seconds()
        if not state['latest_end']==expected_end or expected_end>=pd.Timestamp('2018-07-03').timestamp():
            raise RuntimeError('History completion timestamp mismatch')
        expected_inputs=['card_token','origin_key','start_time']+(['destination_key'] if bundle['conditional_destination'] else [])
        if bundle['input_columns']!=expected_inputs:raise RuntimeError('Unexpected inference input/outcome column')
        pred=pd.read_parquet(out/'test_predictions.parquet')
        if Counter(pred.canonical_query_key)!=Counter(source_test.canonical_query_key):raise RuntimeError('Expanded test population differs')
        if not pred[pred.collection_count.eq('1')][identity].reset_index(drop=True).equals(original[identity]):
            raise RuntimeError('Legacy449 identity/order changed')
        truths=data.drop_duplicates('canonical_query_key').set_index('canonical_query_key')
        actual_truth=truths.loc[pred.canonical_query_key,target].reset_index(drop=True)
        if not actual_truth.fillna('').equals(pred.target.fillna('')):raise RuntimeError('Route label differs from raw-derived source')
        groups={'expanded_all':np.ones(len(pred),dtype=bool),'legacy_single_leg':pred.collection_count.eq('1').to_numpy(),
                'multiple_leg':pred.observed_legs.gt(1).to_numpy(),'new_cards':pred.new_card.to_numpy(),
                'training_2plus_active_days':pred.repeated.to_numpy()}
        verified={}
        for method,prefix in [('frequency','frequency'),('learned_ranker','learned')]:
            for group,mask in groups.items():
                got=count_metrics(pred,[f'{prefix}_{k}' for k in range(1,4)],mask)
                expected=result['test_results'][method][group]
                if got['queries']!=expected['queries'] or got['truth_available']!=expected['truth_available']:
                    raise RuntimeError('Test metric population mismatch')
                if got['truth_available'] and (not np.isclose(got['top1'],expected['top1']) or not np.isclose(got['top3'],expected['top3'])):
                    raise RuntimeError('Test accuracy recomputation differs')
                verified[method+'_'+group]=got
        validation=pd.read_parquet(out/'validation_predictions.parquet')
        selection=validation.end_time.lt(pd.Timestamp('2018-07-04')).to_numpy()
        if not np.array_equal(selection,validation.selection_eligible):raise RuntimeError('Validation boundary mask mismatch')
        val_metrics={}
        for method,prefix in [('frequency','frequency'),('learned_ranker','learned')]:
            got=count_metrics(validation,[f'{prefix}_{k}' for k in range(1,4)],selection)
            expected=result['validation'][method]['expanded_all']
            if got['queries']!=expected['queries'] or not np.isclose(got['top1'],expected['top1']) or not np.isclose(got['top3'],expected['top3']):
                raise RuntimeError('Validation cutoff metrics differ')
            val_metrics[method]=got
        winner=max(val_metrics,key=lambda k:(val_metrics[k]['top1'],val_metrics[k]['top3']))
        if winner!=result['selected'] or winner!=bundle['selected']:raise RuntimeError('Selection was not validation-only')
        # Random replay spans single and multiple-leg rows, with all outcomes removed.
        indices=np.random.default_rng(T.SEED).choice(len(pred),size=min(128,len(pred)),replace=False)
        inputs=pred.iloc[indices][expected_inputs].copy()
        replay_frame=T.prepare(inputs,bundle['conditional_destination']);history=T.History.restore(state)
        arrays=T.candidate_arrays(replay_frame,history)
        replay=(T.predictions(arrays,bundle['estimator'].predict_proba(arrays['X'])[:,1]) if winner=='learned_ranker' else arrays['baseline'])
        stored=pred.iloc[indices][[f'selected_{k}' for k in range(1,4)]].to_numpy(dtype=object)
        # Parquet can restore absent padded ranks as NaN rather than None.
        if not pd.DataFrame(replay).fillna('').equals(pd.DataFrame(stored).fillna('')):
            raise RuntimeError('Outcome-free random inference replay differs')
        results[name]=dict(status='PASS',source_hash_matches=True,model_hash_matches=True,history_completed_train_labels_identical=True,
                           expanded_test_rows=len(pred),legacy_test_rows=len(original),validation_selection_rows=int(selection.sum()),
                           validation_excluded_boundary_rows=int((~selection).sum()),selected=winner,outcome_free_random_replays=len(indices),
                           replayed_multiple_leg_rows=int(pred.iloc[indices].observed_legs.gt(1).sum()),test_metrics=verified)
        del bundle,state,train,history,arrays,replay,replay_frame,inputs
        gc.collect()
    if len(results)!=(1 if condition else 4):raise RuntimeError('Requested route learning conditions not complete')
    report=dict(status='PASS',comparisons=results,source_sha256=source_hash,verification_code_sha256=T.digest(Path(__file__)),
                scope='2018 retrospective local route-choice development; no 2026 individual holdout data read.')
    T.save_json(verification_path,report)
    print(json.dumps({name:{k:v for k,v in result.items() if k!='test_metrics'} for name,result in results.items()},ensure_ascii=False))

if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser();parser.add_argument('--condition',choices=['first_route_known_destination','first_route_unknown_destination','route_sequence_known_destination','route_sequence_unknown_destination']);args=parser.parse_args();main(args.condition)
    except Exception as exc:
        import traceback
        condition=args.condition if 'args' in globals() else None
        T.save_json(T.ROOT/('route_verification_'+condition+'.json' if condition else 'route_verification.json'),dict(status='FAILED',error_type=type(exc).__name__))
        print('ROUTE_VERIFY_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
