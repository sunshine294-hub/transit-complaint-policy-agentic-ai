"""Frozen Seoul v1 ranker weights with independently built historical local history.

Never reuses Seoul card maps/history and never fits to historical holdout labels.
"""
from pathlib import Path
import importlib.util, hashlib, json
import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parents[2]
PRIVATE = DATA / 'private' / 'manse_od_transfer_audit_20261205'
SHARED_SOURCE = DATA / 'followup' / 'card' / 'taims_destination_model_20261205' / 'train_model.py'
MODEL = DATA / 'private' / '교통카드_개인승하차_서울TAIMS' / 'destination_model_20261205' / 'destination_ranker.joblib'

def main():
    spec = importlib.util.spec_from_file_location('seoul_v1_feature_contract', SHARED_SOURCE)
    shared = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(shared)
    local = pd.read_parquet(PRIVATE / 'historical_linked_journeys.parquet')
    local = local[local.origin_inside_current_manse].copy()
    origin_manse_rows_before_collection_screen = len(local)
    local = local[local.collection_count.eq('1')].copy()
    manse_rows_after_collection_screen = len(local)
    dates = sorted(local.service_day.unique().tolist())
    if dates != ['20180701', '20180702', '20180703', '20180704']:
        raise RuntimeError('Unexpected historical period')
    local['split'] = np.where(local.service_day.le('20180702'), 'train',
                              np.where(local.service_day.eq('20180703'), 'validation', 'test'))
    train = local[local.split.eq('train')].copy()
    exclude = train.end_time.ge(pd.Timestamp('2018-07-03'))
    excluded_boundary = int(exclude.sum())
    train = train[~exclude]
    heldout = local[~local.split.eq('train')]
    local = pd.concat([train, heldout], ignore_index=True)
    active = train.groupby('card_token').service_day.nunique()
    repeated = set(active[active >= 2].index)
    cards = {key: index for index, key in enumerate(sorted(train.card_token.unique()))}
    origins = {key: index for index, key in enumerate(sorted(train.origin_key.unique()))}
    destinations = sorted(train.destination_key.unique())
    target_map = {key: index for index, key in enumerate(destinations)}
    encoded = shared.encode(local, cards, origins, target_map, repeated)
    train = encoded[encoded.split.eq('train')]
    if train.end_time.max() >= encoded.loc[encoded.split.eq('validation'), 'start_time'].min():
        raise RuntimeError('History not available before historical holdout')
    hist = shared.empty_history()
    for row in train.sort_values('end_time').itertuples(index=False):
        shared.update(hist, row)
    bundle = joblib.load(MODEL)
    if bundle['selected'] not in ['hgb_31', 'hgb_15', 'linear_ranker'] or bundle['feature_count'] != 35:
        raise RuntimeError('Unexpected source feature contract or model type')
    if max((s[3] for s in hist['stats'].values()), default=0) >= pd.Timestamp('2018-07-03').timestamp():
        raise RuntimeError('Frozen local history includes future labels')
    summaries, private_frames = {}, []
    for split in ['validation', 'test']:
        subset = encoded[encoded.split.eq(split)].reset_index(drop=True)
        truth, baseline, scores, pred, recalls = [], [], [], [], []
        for row in subset.itertuples(index=False):
            candidates, values = shared.candidates(hist, row)
            baseline_row = shared.baseline_candidates(values)
            baseline.append(baseline_row + [-2] * (3 - len(baseline_row)))
            if candidates:
                x = np.asarray([shared.feature(hist, row, d, values) for d in candidates], dtype=np.float32)
                if x.shape[1] != 35:
                    raise RuntimeError('Feature width differs')
                rank_scores = shared.predict_scores(bundle['model'], x)
                order = np.lexsort((np.asarray(candidates), -rank_scores))[:3]
                ranking = [candidates[index] for index in order]
            else:
                ranking = []
            pred.append(ranking + [-2] * (3 - len(ranking)))
            truth.append(row.target)
            recalls.append(row.target in candidates)
        truth = np.asarray(truth)
        predictions = {'local_frequency': np.asarray(baseline), 'seoul_weights_local_history': np.asarray(pred)}
        split_metrics = {}
        for name, prediction in predictions.items():
            groups = {}
            for group, mask in [('all', np.ones(len(subset), dtype=bool)),
                                ('observed_on_both_training_days', subset.repeated.to_numpy()),
                                ('new_training_card', subset.card.lt(0).to_numpy())]:
                n = int(mask.sum())
                groups[group] = dict(journeys=n, cards=int(subset.loc[mask, 'card_token'].nunique()),
                                    top1=float((prediction[mask, 0] == truth[mask]).mean()) if n else None,
                                    top3=float((prediction[mask] == truth[mask, None]).any(axis=1).mean()) if n else None,
                                    candidate_recall=float(np.asarray(recalls)[mask].mean()) if n else None,
                                    destination_unseen_in_local_train=float((truth[mask] < 0).mean()) if n else None)
            split_metrics[name] = groups
        summaries[split] = split_metrics
        private = subset[['card_token','service_day','start_time','origin_key','destination_key','repeated']].copy()
        for name, prediction in predictions.items():
            for k in range(3):
                private[f'{name}_destination_{k+1}'] = [destinations[i] if i >= 0 else None for i in prediction[:, k]]
        private_frames.append(private)
    pd.concat(private_frames, ignore_index=True).to_parquet(PRIVATE / 'historical_holdout_predictions.parquet', index=False, compression='zstd')
    joblib.dump(dict(history=hist, card_map=cards, origin_map=origins, destinations=destinations,
                     source_model_sha256=shared.digest(MODEL), repeated_training_cards=repeated),
                PRIVATE / 'historical_local_history.joblib', compress=3)
    report = dict(status='completed_historical_weights_transfer_smokecheck', period=dates,
                  split={'train':['20180701','20180702'], 'validation':['20180703'], 'test':['20180704']},
                  training_journeys=len(train), training_cards=len(cards), training_destinations=len(destinations),
                  manse_rows_before_collection_count_screen=origin_manse_rows_before_collection_screen,
                  collection_count_screen='source collection_count exactly 1; values 2/3 not interpreted as unique journeys',
                  manse_rows_after_collection_count_screen=manse_rows_after_collection_screen,
                  analysed_rows_after_train_boundary_screen=len(local),
                  cards_observed_on_both_training_days=len(repeated), original_eight_active_day_criterion_satisfied=False,
                  train_boundary_rows_excluded=excluded_boundary, source_seoul_model=bundle['selected'],
                  source_model_sha256=shared.digest(MODEL), source_feature_code_sha256=shared.digest(SHARED_SOURCE),
                  historical_script_sha256=shared.digest(Path(__file__)),
                  results=summaries,
                  limits=['2018 historical experiment, not 2026 validation.',
                          'Only four days; July 1 Sunday and July 2 Monday form training history.',
                          'Exploratory quality-screened historical subset; no claim of complete four-day population coverage.',
                          'No local ranker fitting or hyperparameter selection; Seoul model weights are frozen.',
                          'All card/origin/destination maps and history freshly built from local training only.',
                          'Current Manse boundary applied to 2017-2018 reference stop coordinates.',
                          'Card+issuer namespace and logical chain checks do not establish personal identity or raw-tag provenance.',
                          'Frequency baseline can return candidates outside the separate ranker candidate set; reported candidate recall describes the ranker generator.'])
    (ROOT / 'historical_transfer_results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        import traceback
        print('HISTORICAL_TRANSFER_FAILED', type(exc).__name__, 'line', traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
