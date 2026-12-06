"""Retrospective 2018 diagnostic using locked 2026 v2 weights and local history.

Run only after the coordinator supplies a finalized model artifact. This script
does not evaluate or read the new 2026 holdout and never reuses Seoul histories.
"""
from pathlib import Path
import argparse, hashlib, importlib.util, json
import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parents[2]
PRIVATE = DATA / 'private' / 'manse_od_transfer_audit_20261205'
RANKER_SOURCE = DATA / 'followup' / 'card' / 'taims_destination_model_v2_20261205' / 'ranker.py'

def main(model_path, tag, history_through, history_scope):
    model_path = model_path.resolve()
    if not model_path.is_relative_to((DATA / 'private').resolve()):
        raise ValueError('Model must be a finalized private artifact')
    spec = importlib.util.spec_from_file_location('locked_v2_feature_contract', RANKER_SOURCE)
    ranker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ranker)
    old = ranker.old
    model_hash = old.digest(model_path)
    if tag == 'frozen':
        decision_path = RANKER_SOURCE.parent / 'decision.json'
        decision = json.loads(decision_path.read_text(encoding='utf-8'))
        if not decision.get('locked') or decision['model_sha256'] != model_hash:
            raise RuntimeError('Model does not match the locked frozen decision')
    bundle = joblib.load(model_path)
    if bundle.get('feature_count') != 69 or 'estimator' not in bundle:
        raise RuntimeError('Expected finalized v2 feature-69 estimator bundle')
    if bundle.get('ranker_sha256') and bundle['ranker_sha256'] != old.digest(RANKER_SOURCE):
        raise RuntimeError('Ranker feature implementation differs from locked artifact')
    estimator = bundle['estimator']
    family = bundle.get('family','hgb')
    alpha = float(bundle.get('blend_weight',1.0))
    if family not in {'hgb','blend','legacy_wide'}:
        raise RuntimeError('Unknown model scoring family')
    legacy = bundle.get('legacy_estimator')
    if family in {'blend','legacy_wide'} and legacy is None:
        raise RuntimeError('Required legacy component missing')
    # Loaded source histories are never used; release them before larger local histories.
    for unused in ['history','card_map','origin_map','destinations','dest_map','eligible_original_cards']:
        bundle.pop(unused,None)
    frame = pd.read_parquet(PRIVATE / 'historical_linked_journeys.parquet')
    frame = frame[frame.collection_count.eq('1')].copy()
    fixed_train = frame[frame.origin_inside_current_manse & frame.service_day.le('20180702') & frame.end_time.lt(pd.Timestamp('2018-07-03'))]
    fixed_active = fixed_train.groupby('card_token').service_day.nunique()
    fixed_eligible = set(fixed_active[fixed_active>=2].index)
    boundary = pd.Timestamp(history_through) + pd.Timedelta(days=1)
    scope_mask=frame.origin_inside_current_manse if history_scope=='manse_only' else np.ones(len(frame),dtype=bool)
    # Retain all provided training-origin areas, but holdout queries stay in Manse.
    frame=frame[(frame.service_day.le(history_through) & scope_mask) |
                (frame.service_day.gt(history_through) & frame.origin_inside_current_manse)].copy()
    frame['split'] = np.where(frame.service_day.le(history_through), 'train',
                              np.where(frame.service_day.eq('20180703'), 'validation', 'test'))
    frame = frame[~(frame.split.eq('train') & frame.end_time.ge(boundary))].copy()
    train = frame[frame.split.eq('train')]
    active = train.groupby('card_token').service_day.nunique()
    eligible = set(active[active >= 2].index)
    card_map = {key: i for i, key in enumerate(sorted(train.card_token.unique()))}
    origin_map = {key: i for i, key in enumerate(sorted(train.origin_key.unique()))}
    destinations = sorted(train.destination_key.unique())
    dest_map = {key: i for i, key in enumerate(destinations)}
    encoded = ranker.encode(frame, card_map, origin_map, dest_map, eligible)
    train = encoded[encoded.split.eq('train')]
    history = ranker.empty_history()
    for index,row in enumerate(train.sort_values('end_time').itertuples(index=False),start=1):
        if row.end_time >= boundary:
            raise RuntimeError('Historical history contains unavailable label')
        ranker.update(history, row)
        if index%100000==0:
            print('LOCAL_HISTORY_PROGRESS',history_scope,history_through,index,flush=True)
    report, private_frames = {}, []
    reference_predictions=pd.read_parquet(PRIVATE/'historical_holdout_predictions.parquet')
    identity=['card_token','service_day','start_time','origin_key','destination_key']
    for split in (['validation','test'] if history_through=='20180702' else ['test']):
        queries = encoded[encoded.split.eq(split)].reset_index(drop=True)
        reference=reference_predictions[reference_predictions.service_day.eq('20180703' if split=='validation' else '20180704')].copy()
        reference['_occurrence']=reference.groupby(identity,dropna=False).cumcount()
        reference['_fixed_position']=np.arange(len(reference))
        queries['_occurrence']=queries.groupby(identity,dropna=False).cumcount()
        queries=queries.merge(reference[identity+['_occurrence','_fixed_position']],on=identity+['_occurrence'],how='outer',validate='one_to_one',indicator=True)
        if not queries['_merge'].eq('both').all() or len(queries)!=len(reference):
            raise RuntimeError('Historical query identity multiset changed')
        queries=queries.sort_values('_fixed_position').drop(columns=['_merge','_occurrence','_fixed_position']).reset_index(drop=True)
        features, candidate_ids, offsets, truth, baseline = [], [], [0], [], []
        for row in queries.itertuples(index=False):
            candidates, values = ranker.candidates(history, row)
            for destination in candidates:
                features.append(ranker.feature(history, row, destination, values))
            candidate_ids.extend(candidates)
            offsets.append(len(candidate_ids))
            truth.append(row.target)
            naive = old.baseline_candidates(values)
            baseline.append(naive + [-2] * (3-len(naive)))
        x = np.asarray(features, dtype=np.float32).reshape(-1,69)
        arrays = dict(truth=np.asarray(truth,dtype=np.int32), dest=np.asarray(candidate_ids,dtype=np.int32),
                      ptr=np.asarray(offsets,dtype=np.int64))
        if family == 'blend':
            scores = alpha*estimator.predict_proba(x)[:,1] + (1-alpha)*legacy.predict_proba(x[:,:35])[:,1]
        elif family == 'legacy_wide':
            scores = legacy.predict_proba(x[:,:35])[:,1]
        else:
            scores = estimator.predict_proba(x)[:,1]
        selected = old.top_predictions(arrays,scores)
        naive = np.asarray(baseline,dtype=np.int32)
        report[split] = dict(local_frequency=old.report_metrics(queries,arrays,naive),
                             seoul_v2_weights_local_history=old.report_metrics(queries,arrays,selected))
        fixed_mask = queries.card_token.isin(fixed_eligible).to_numpy()
        for name,prediction in [('local_frequency',naive),('seoul_v2_weights_local_history',selected)]:
            n=int(fixed_mask.sum())
            actual_truth=arrays['truth'][fixed_mask]
            report[split][name]['fixed_original_two_day_cards']=dict(queries=n,cards=int(queries.loc[fixed_mask,'card_token'].nunique()),
                top1=float((prediction[fixed_mask,0]==actual_truth).mean()) if n else None,
                top3=float((prediction[fixed_mask]==actual_truth[:,None]).any(axis=1).mean()) if n else None)
        predicted = queries[['card_token','service_day','start_time','origin_key','destination_key','repeated']].copy()
        predicted['fixed_two_day_repeated']=fixed_mask
        for k in range(3):
            predicted[f'predicted_destination_{k+1}'] = [destinations[i] if i >= 0 else None for i in selected[:,k]]
        private_frames.append(predicted)
    # Population and frequency baseline must stay identical to the prespecified v1 historical experiment.
    previous = json.loads((ROOT/'historical_transfer_results.json').read_text(encoding='utf-8'))
    if history_through=='20180702' and history_scope=='manse_only':
        for split in ['validation','test']:
            for old_group,new_group in [('all','all'),('observed_on_both_training_days','repeated_cards'),('new_training_card','new_cards')]:
                expected = previous['results'][split]['local_frequency'][old_group]
                actual = report[split]['local_frequency'][new_group]
                if expected['journeys'] != actual['queries'] or not np.isclose(expected['top1'],actual['top1']) or not np.isclose(expected['top3'],actual['top3']):
                    raise RuntimeError('Historical population or local baseline changed')
    old_test=pd.read_parquet(PRIVATE/'historical_holdout_predictions.parquet')
    old_test=old_test[old_test.service_day.eq('20180704')].reset_index(drop=True)
    test_prediction=private_frames[-1].reset_index(drop=True)
    if not old_test[identity].equals(test_prediction[identity]):
        raise RuntimeError('Historical test population changed')
    if old.digest(model_path) != model_hash:
        raise RuntimeError('Model artifact changed during retrospective evaluation')
    output_tag=tag if history_through=='20180702' else tag+'_history3'
    if history_scope=='all_hwaseong':
        output_tag+='_allhwaseong'
    pd.concat(private_frames,ignore_index=True).to_parquet(PRIVATE/f'historical_v2_{output_tag}_holdout_predictions.parquet',index=False,compression='zstd')
    result = dict(status='completed_retrospective_v2_weights_transfer_diagnostic',
                  source_model_sha256=model_hash, source_model_training_end=bundle.get('training_end'),
                  source_ranker_sha256=old.digest(RANKER_SOURCE), script_sha256=old.digest(Path(__file__)),
                  source_v1_helper_sha256=old.digest(ranker.V1/'train_model.py'),
                  source_model_version=bundle.get('version'), feature_count=69,
                  evaluation_tag=output_tag, source_model_selected=bundle.get('selected'), model_family=family, blend_weight=alpha,
                  local_history_scope=history_scope,
                  history_scope_definition='All linked records provided in the Hwaseong COMPAS dataset, including outside-origin return journeys.' if history_scope=='all_hwaseong' else 'Current Manse-boundary origins only.',
                  score_formula='a*estimator(X69)+(1-a)*legacy_estimator(X69[:,:35])' if family=='blend' else family,
                  local_training_dates=sorted(train.service_day.unique().tolist()), local_validation_dates=['20180703'] if history_through=='20180702' else [],local_test_dates=['20180704'],
                  local_training_rows=len(train), local_training_cards=len(card_map), eligible_two_day_training_cards=len(eligible),
                  original_eight_training_active_day_criterion_satisfied=False,
                  seoul_card_maps_or_history_reused=False, historical_ranker_fitted_or_tuned=False,
                  v1_historical_test_population_identical=True,
                  v1_historical_population_and_frequency_baseline_identical=history_through=='20180702' and history_scope=='manse_only',
                  fixed_original_two_day_eligible_cards=len(fixed_eligible),results=report,
                  limits=['2026-trained weights applied retrospectively to a 2018 quality-screened historical subset; not a real-time 2018 forecast.',
                          'Four source days; fixed original two-day-card test only 22 journeys / 16 tokens.',
                          'Three-day-history condition is post-hoc after prior test inspection; local frequency uses the same three-day history.',
                          'Source collection_count exactly one and one passenger, but personal identity and raw-tag provenance unverified.',
                          'No current 2026 Manse validation or deployment claim; no new 2026 holdout outcomes read.'])
    (ROOT/f'historical_transfer_v2_{output_tag}_results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser()
        parser.add_argument('--model',required=True,type=Path)
        parser.add_argument('--tag',choices=['frozen','refreshed'],default='frozen')
        parser.add_argument('--history-through',choices=['20180702','20180703'],default='20180702')
        parser.add_argument('--history-scope',choices=['manse_only','all_hwaseong'],default='manse_only')
        args=parser.parse_args()
        main(args.model,args.tag,args.history_through,args.history_scope)
    except Exception as exc:
        import traceback
        print('HISTORICAL_V2_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
