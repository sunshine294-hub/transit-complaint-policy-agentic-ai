"""Destination-prediction -> conditional-route cascade without true-D input."""
from pathlib import Path
import argparse,json,gc
import joblib
import numpy as np
import pandas as pd
import train_routes as T

DEFAULT=T.DATA/'private'/'manse_local_model_20261205'/'no_route_input'/'test_refreshed_predictions.parquet'

def main(destination_path):
    destination_path=destination_path.resolve()
    if not destination_path.is_relative_to((T.DATA/'private').resolve()):raise ValueError('Expected private destination prediction file')
    source_hash=T.digest(destination_path)
    # Deliberately do not read the available first_route column from D output.
    destination=pd.read_parquet(destination_path,columns=['source_row_id','card_token','service_day','start_time','origin_key','destination_key','collection_count','pred_1'])
    if len(destination)!=747 or destination.source_row_id.nunique()!=747:raise RuntimeError('Unexpected cascade population')
    gt=pd.read_parquet(T.SOURCE)
    base_source=T.DATA/'private'/'manse_od_transfer_audit_20261205'/'historical_linked_journeys.parquet'
    original=pd.read_parquet(base_source,columns=['card_token','service_day','start_time','origin_key','destination_key'])
    identity=['card_token','service_day','start_time','origin_key','destination_key']
    if not original.equals(gt[identity]):raise RuntimeError('Source-row index contract changed')
    indices=destination.source_row_id.to_numpy(dtype=np.int64)
    if np.any(indices<0) or np.any(indices>=len(gt)):raise RuntimeError('Destination source-row IDs out of range')
    aligned=gt.iloc[indices].reset_index(drop=True)
    for col in identity:
        left=destination[col].reset_index(drop=True);right=aligned[col]
        if col=='start_time':
            equal=np.array_equal(left.to_numpy(dtype='datetime64[us]'),right.to_numpy(dtype='datetime64[us]'))
        else:equal=left.fillna('').equals(right.fillna(''))
        if not equal:raise RuntimeError('Destination/route identity mismatch')
    del gt,original
    gc.collect()
    # Actual destination is retained solely in separate evaluation arrays.
    actual_destination=aligned.destination_key.to_numpy(dtype=object)
    predicted_destination=destination.pred_1.where(destination.pred_1.notna(),None).to_numpy(dtype=object)
    d_correct=predicted_destination==actual_destination
    inputs=pd.DataFrame(dict(card_token=destination.card_token.to_numpy(),origin_key=destination.origin_key.to_numpy(),
                             start_time=destination.start_time.to_numpy(),destination_key=predicted_destination))
    report={};private=aligned[['canonical_query_key','card_token','service_day','start_time','origin_key','destination_key','collection_count','observed_legs']].copy()
    private['source_row_id']=indices;private['input_predicted_destination']=predicted_destination;private['destination_top1_correct']=d_correct
    groups={'expanded_all':np.ones(len(aligned),dtype=bool),'legacy_single_leg':aligned.collection_count.eq('1').to_numpy(),
            'multiple_leg':aligned.observed_legs.gt(1).to_numpy()}
    for task in ['first_route','route_sequence']:
        name=task+'_known_destination';out=T.PRIVATE/name
        manifest=json.loads((T.ROOT/(name+'_results.json')).read_text(encoding='utf-8'))
        artifact=out/'route_ranker.joblib'
        if T.digest(artifact)!=manifest['model_sha256']:raise RuntimeError('Conditional route artifact changed')
        bundle=joblib.load(artifact)
        if not bundle['conditional_destination']:raise RuntimeError('Wrong route input condition')
        prepared=T.prepare(inputs.copy(),True)
        history=T.History.restore(bundle['history_state'])
        arrays=T.candidate_arrays(prepared,history)
        pred=(T.predictions(arrays,bundle['estimator'].predict_proba(arrays['X'])[:,1]) if bundle['selected']=='learned_ranker' else arrays['baseline'])
        actual=aligned['first_route' if task=='first_route' else 'route_sequence'].to_numpy(dtype=object)
        available=aligned['first_route_truth_available' if task=='first_route' else 'route_sequence_truth_available'].to_numpy(dtype=bool)
        hit1=pred[:,0]==actual;hit3=(pred==actual[:,None]).any(axis=1)
        measurements={}
        for group,mask in groups.items():
            scored=mask&available;n=int(mask.sum());known=int(scored.sum())
            joint1=d_correct&hit1&scored;joint3=d_correct&hit3&scored
            measurements[group]=dict(queries=n,route_truth_available=known,route_truth_unavailable=n-known,
                destination_top1_all=float(d_correct[mask].mean()) if n else None,
                destination_top1_route_truth_available=float(d_correct[scored].mean()) if known else None,
                route_top1=float(hit1[scored].mean()) if known else None,route_top3=float(hit3[scored].mean()) if known else None,
                destination_top1_and_route_top1=float(joint1.sum()/known) if known else None,
                destination_top1_and_route_top3=float(joint3.sum()/known) if known else None,
                joint_top1_correct_count=int(joint1.sum()),confirmed_joint_top1_fraction_all=float(joint1.sum()/n) if n else None)
        report[task]=dict(selected_route_method=bundle['selected'],route_model_sha256=T.digest(artifact),
                          oracle_actual_destination_reference=manifest['test_results'][bundle['selected']],pipeline=measurements)
        for k in range(3):private[f'{task}_pipeline_{k+1}']=pred[:,k]
        private[f'{task}_actual_truth']=actual;private[f'{task}_truth_available']=available
        # Identical predictions after replacing evaluation-only actual-D values.
        # The model inputs above contain pred_1; no actual-D field is supplied.
        if not np.array_equal(prepared.destination_input.to_numpy(dtype=object),predicted_destination):
            raise RuntimeError('Actual destination contaminated conditional input')
        del bundle,history,arrays,prepared
        gc.collect()
    if T.digest(destination_path)!=source_hash:raise RuntimeError('Destination predictions changed during cascade')
    private.to_parquet(T.PRIVATE/'pipeline_test_predictions.parquet',index=False,compression='zstd')
    result=dict(status='completed_retrospective_destination_route_pipeline',destination_prediction_source=str(destination_path.relative_to(T.DATA.resolve())).replace('\\','/'),
                destination_prediction_sha256=source_hash,route_truth_source_sha256=T.digest(T.SOURCE),script_sha256=T.digest(Path(__file__)),
                destination_source_variant='no_route_input',destination_first_route_column_read=False,actual_destination_passed_to_route_model=False,
                actual_destination_usage='offline identity alignment and scoring only',route_input_columns=list(inputs),
                route_destination_input='D-model pred_1 only; never actual destination',queries=len(destination),identity_columns_verified=identity,
                missing_predicted_destination=int(pd.isna(predicted_destination).sum()),results=report,
                limits=['2018 retrospective development cascade, not current 2026 validation.',
                        'Oracle actual-D conditional metrics are reference conditions, not end-to-end performance.',
                        'Observed line IDs/order only; intermediate transfer locations and GPS geometry unverified.',
                        'Anonymous card tokens are not linked real service identities.'])
    T.save_json(T.ROOT/'pipeline_results.json',result)
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser();parser.add_argument('--destination-predictions',type=Path,default=DEFAULT);args=parser.parse_args()
        main(args.destination_predictions)
    except Exception as exc:
        import traceback
        print('ROUTE_PIPELINE_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
