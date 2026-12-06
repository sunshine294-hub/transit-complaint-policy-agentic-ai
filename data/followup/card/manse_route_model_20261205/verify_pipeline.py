"""Small-frame independent cascade scoring; never loads an ML model/history."""
from pathlib import Path
import hashlib,json,math
import pyarrow.parquet as pq

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'manse_route_model_20261205'

def digest(path):
    state=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(4*1024**2),b''):state.update(block)
    return state.hexdigest()

def main():
    report=json.loads((ROOT/'pipeline_results.json').read_text(encoding='utf-8'))
    source=DATA/report['destination_prediction_source']
    if digest(source)!=report['destination_prediction_sha256']:raise RuntimeError('D prediction source changed')
    if digest(PRIVATE/'route_truth_journeys.parquet')!=report['route_truth_source_sha256']:raise RuntimeError('Route truth source changed')
    drows=pq.read_table(source,columns=['source_row_id','card_token','service_day','start_time','origin_key','destination_key','pred_1']).to_pylist()
    rows=pq.read_table(PRIVATE/'pipeline_test_predictions.parquet').to_pylist()
    by_id={row['source_row_id']:row for row in drows}
    if len(rows)!=747 or len(by_id)!=747 or {row['source_row_id'] for row in rows}!=set(by_id):raise RuntimeError('Cascade source population mismatch')
    for row in rows:
        source_row=by_id[row['source_row_id']]
        for key in ['card_token','service_day','start_time','origin_key','destination_key']:
            if row[key]!=source_row[key]:raise RuntimeError('Cascade identity alignment differs')
        if row['input_predicted_destination']!=source_row['pred_1']:raise RuntimeError('Route input was not D prediction')
        if row['destination_top1_correct']!=(source_row['pred_1']==source_row['destination_key']):raise RuntimeError('Destination correctness differs')
    output={}
    for task in ['first_route','route_sequence']:
        task_result=report['results'][task]
        path=PRIVATE/(task+'_known_destination')/'route_ranker.joblib'
        if digest(path)!=task_result['route_model_sha256']:raise RuntimeError('Conditional route artifact changed')
        groups={}
        for group,select in [('expanded_all',lambda r:True),('legacy_single_leg',lambda r:r['collection_count']=='1'),('multiple_leg',lambda r:r['observed_legs']>1)]:
            sample=[r for r in rows if select(r)];known=[r for r in sample if r[task+'_truth_available']]
            route_hits=sum(r[task+'_pipeline_1']==r[task+'_actual_truth'] for r in known)
            route_top3_hits=sum(r[task+'_actual_truth'] in [r[task+f'_pipeline_{k}'] for k in range(1,4)] for r in known)
            joint_hits=sum(r['destination_top1_correct'] and r[task+'_pipeline_1']==r[task+'_actual_truth'] for r in known)
            expected=task_result['pipeline'][group]
            if len(sample)!=expected['queries'] or len(known)!=expected['route_truth_available'] or joint_hits!=expected['joint_top1_correct_count']:
                raise RuntimeError('Cascade group counts differ')
            for actual,value in [(route_hits/len(known),expected['route_top1']),
                                 (route_top3_hits/len(known),expected['route_top3']),
                                 (joint_hits/len(known),expected['destination_top1_and_route_top1'])]:
                if not math.isclose(actual,value,abs_tol=1e-12):raise RuntimeError('Cascade accuracy differs')
            groups[group]=dict(queries=len(sample),route_truth_available=len(known),route_top1_correct=route_hits,
                               route_top3_correct=route_top3_hits,joint_top1_correct=joint_hits)
        output[task]=groups
    result=dict(status='PASS',source_hashes_identical=True,all_747_identities_match=True,
                predicted_destination_input_only=True,actual_first_route_source_column_read=False,
                no_model_reload_performed=True,metrics=output,verification_code_sha256=digest(Path(__file__)))
    (ROOT/'pipeline_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('PIPELINE_VERIFY_FAILED',type(exc).__name__)
        raise SystemExit(1)
