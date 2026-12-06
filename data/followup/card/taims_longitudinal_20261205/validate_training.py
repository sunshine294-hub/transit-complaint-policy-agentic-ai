"""Validate private TAIMS cohort and create conservative journey candidates.

Public outputs contain aggregate counts only. No card tokens or source rows are
printed. Journey endpoints are observed transit stops, not activity destinations.
"""
from pathlib import Path
from collections import Counter, defaultdict
import hashlib
import json
import sys
import pandas as pd

ROOT = Path(__file__).resolve().parent
PRIVATE = ROOT.parents[2] / 'private' / '교통카드_개인승하차_서울TAIMS'
COHORT = PRIVATE / 'longitudinal_cohort_20261019_20261129'
JOURNEYS = COHORT / 'journeys' / 'validated_journeys.parquet'
EXPECTED = pd.date_range('2026-10-19', '2026-11-29').strftime('%Y%m%d').tolist()
MAX_TRANSFER_WAIT_SECONDS = 120 * 60  # Engineering screen, not a fare-rule claim.


def save_json(path, value):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temp.replace(path)


def split_for(day):
    if day < '20261019' or day > '20261129':
        return 'outside'
    return 'train' if day <= '20261115' else 'validation' if day <= '20261122' else 'test'


def present(value):
    value = str(value).strip() if pd.notna(value) else ''
    return bool(value) and set(value) != {'0'}


def construct(group, independent=False):
    """Return a private journey row or an aggregate-only rejection reason."""
    if not group['leg_ok'].all():
        return None, 'contains_invalid_or_multi_passenger_leg'
    group = group.sort_values(['ride', 'alight'], kind='stable')
    first, last = group.iloc[0], group.iloc[-1]
    counts = pd.to_numeric(group['TRTR_FCNT'], errors='coerce')
    if independent:
        status = 'independent_leg_without_transfer_key'
        # A later transfer leg is useful as a leg, not a full-journey label.
        complete_chain = len(group) == 1 and counts.iloc[0] == 0
    else:
        if counts.isna().any() or counts.tolist() != list(range(len(group))):
            return None, 'transfer_sequence_not_zero_based_contiguous'
        previous = None
        for leg in group.itertuples():
            if previous is not None:
                wait = (leg.ride - previous).total_seconds()
                if wait < 0:
                    return None, 'overlapping_transfer_legs'
                if wait > MAX_TRANSFER_WAIT_SECONDS:
                    return None, 'transfer_wait_over_engineering_limit'
            previous = leg.alight
        complete_chain = True
        status = 'validated_transfer_sequence' if len(group) > 1 else 'single_leg_transfer_key'
    service_day = first['source_day']
    split = split_for(service_day)
    boundary = split_for(first['ride'].strftime('%Y%m%d')) != split or split_for(last['alight'].strftime('%Y%m%d')) != split
    row = dict(card_token=first['card_token'], service_day=service_day,
               start_time=first['ride'], end_time=last['alight'],
               origin_stop=first['RIDE_BSST_ID'], destination_stop=last['ALGH_BSST_ID'],
               origin_mode=first['TRNS_MNS_CD'], destination_mode=last['TRNS_MNS_CD'],
               # Mode namespace avoids silently merging unrelated stop ID systems.
               origin_key=first['TRNS_MNS_CD'] + ':' + first['RIDE_BSST_ID'],
               destination_key=last['TRNS_MNS_CD'] + ':' + last['ALGH_BSST_ID'],
               time_bin=int(first['ride'].hour) // 3, leg_count=len(group),
               split=split, split_boundary=bool(boundary), chain_status=status,
               final_activity_destination_verified=False,
               spatial_transfer_feasibility_verified=False,
               model_eligible=bool(complete_chain and not boundary and split != 'outside'))
    return row, None


def ranked(counter):
    return [value for value, _ in sorted(counter.items(), key=lambda item: (-item[1], item[0]))[:3]]


def construct_vectorized(legs):
    """One sorted group aggregation pass; no per-group DataFrame callbacks."""
    work = legs.copy()
    work['_transfer_group'] = work.TRNC_ID.where(work.transfer_key_present,
                                                '__independent_' + work.index.astype(str))
    work = work.sort_values(['card_token', 'source_day', '_transfer_group', 'ride', 'alight'], kind='stable')
    group_keys = ['card_token', 'source_day', '_transfer_group']
    work['_group'] = work.groupby(group_keys, sort=False, dropna=False).ngroup()
    work['_ordinal'] = pd.to_numeric(work.TRTR_FCNT, errors='coerce')
    groups = work.groupby('_group', sort=False)
    previous_alight = groups.alight.shift()
    work['_wait'] = (work.ride - previous_alight).dt.total_seconds()
    work['_overlap'] = work._wait.lt(0)
    work['_long_wait'] = work._wait.gt(MAX_TRANSFER_WAIT_SECONDS)
    groups = work.groupby('_group', sort=False)
    stats = groups.agg(leg_count=('leg_ok', 'size'), all_ok=('leg_ok', 'all'),
                       ordinal_min=('_ordinal', 'min'), ordinal_max=('_ordinal', 'max'),
                       ordinal_unique=('_ordinal', 'nunique'), ordinal_present=('_ordinal', 'count'),
                       overlap=('_overlap', 'any'), long_wait=('_long_wait', 'any'))
    first = groups.head(1).set_index('_group').reindex(stats.index)
    last = groups.tail(1).set_index('_group').reindex(stats.index)
    independent = ~first.transfer_key_present
    # Uniqueness/range alone would accept order 0,2,1, so also test actual order.
    expected_ordinal = groups.cumcount()
    work['_ordinal_order_bad'] = work._ordinal.ne(expected_ordinal)
    order_bad = work.groupby('_group', sort=False)._ordinal_order_bad.any().reindex(stats.index)
    sequence_ok = (stats.ordinal_present.eq(stats.leg_count) & stats.ordinal_min.eq(0)
                   & stats.ordinal_max.eq(stats.leg_count - 1)
                   & stats.ordinal_unique.eq(stats.leg_count) & ~order_bad)
    reason = pd.Series('', index=stats.index)
    reason.loc[~stats.all_ok] = 'contains_invalid_or_multi_passenger_leg'
    reason.loc[reason.eq('') & ~independent & ~sequence_ok] = 'transfer_sequence_not_zero_based_contiguous'
    reason.loc[reason.eq('') & ~independent & stats.overlap] = 'overlapping_transfer_legs'
    reason.loc[reason.eq('') & ~independent & stats.long_wait] = 'transfer_wait_over_engineering_limit'
    rejections = Counter(reason[reason.ne('')].tolist())
    keep = reason.eq('')
    first, last, stats, independent = first[keep], last[keep], stats[keep], independent[keep]
    result = pd.DataFrame(index=first.index)
    result['card_token'] = first.card_token
    result['service_day'] = first.source_day
    result['start_time'], result['end_time'] = first.ride, last.alight
    result['origin_stop'], result['destination_stop'] = first.RIDE_BSST_ID, last.ALGH_BSST_ID
    result['origin_mode'], result['destination_mode'] = first.TRNS_MNS_CD, last.TRNS_MNS_CD
    result['origin_key'] = first.TRNS_MNS_CD + ':' + first.RIDE_BSST_ID
    result['destination_key'] = last.TRNS_MNS_CD + ':' + last.ALGH_BSST_ID
    result['time_bin'], result['leg_count'] = first.ride.dt.hour // 3, stats.leg_count
    result['split'] = first.source_day.map(split_for)
    result['split_boundary'] = (first.ride.dt.strftime('%Y%m%d').map(split_for).ne(result.split)
                                | last.alight.dt.strftime('%Y%m%d').map(split_for).ne(result.split))
    result['chain_status'] = 'single_leg_transfer_key'
    result.loc[stats.leg_count.gt(1), 'chain_status'] = 'validated_transfer_sequence'
    result.loc[independent, 'chain_status'] = 'independent_leg_without_transfer_key'
    result['final_activity_destination_verified'] = False
    result['spatial_transfer_feasibility_verified'] = False
    result['model_eligible'] = (~result.split_boundary & result.split.ne('outside')
                                & (~independent | first._ordinal.eq(0)))
    if 'cohort_row_offset' in first:
        result['first_cohort_row_offset'] = first.cohort_row_offset
        result['last_cohort_row_offset'] = last.cohort_row_offset
    return result.reset_index(drop=True), rejections


def evaluate_baseline(frame, eligible_cards):
    train = frame[frame['split'].eq('train')]
    training_cards = set(train.card_token)
    tables = [defaultdict(Counter) for _ in range(3)]
    global_counts = Counter()
    for row in train.itertuples():
        keys = [(row.card_token, row.origin_key, row.time_bin),
                (row.card_token, row.origin_key), row.origin_key]
        for table, key in zip(tables, keys):
            table[key][row.destination_key] += 1
        global_counts[row.destination_key] += 1
    predictions = [{key: ranked(counts) for key, counts in table.items()} for table in tables]
    global_rank = ranked(global_counts)
    output = {}
    for split in ['validation', 'test']:
        holdout = frame[frame['split'].eq(split)]
        results = {}
        for cohort_name, subset in [('all_observed_cards_diagnostic', holdout),
                                    ('cards_with_8plus_train_active_days', holdout[holdout.card_token.isin(eligible_cards)])]:
            hits1 = hits3 = predicted = known = 0
            levels = Counter()
            for row in subset.itertuples():
                known += row.card_token in training_cards
                keys = [(row.card_token, row.origin_key, row.time_bin),
                        (row.card_token, row.origin_key), row.origin_key]
                choices, source = [], 'no_training_labels'
                for name, table, key in zip(['card_origin_time', 'card_origin', 'origin_prior'], predictions, keys):
                    if key in table:
                        choices, source = table[key], name
                        break
                if not choices and global_rank:
                    choices, source = global_rank, 'global_prior'
                levels[source] += 1
                if choices:
                    predicted += 1
                    hits1 += row.destination_key == choices[0]
                    hits3 += row.destination_key in choices
            n = len(subset)
            results[cohort_name] = dict(rows=n, cards=int(subset.card_token.nunique()),
                                       predicted_rows=predicted, known_training_card_rows=int(known),
                                       top1_accuracy=hits1 / n if n else None,
                                       top3_accuracy=hits3 / n if n else None,
                                       prediction_coverage=predicted / n if n else None,
                                       prediction_source_counts=dict(levels))
        output[split] = results
    return dict(training_journeys=len(train), training_cards=int(train.card_token.nunique()),
                fit_inputs='training split only; no validation/test fitting or user eligibility selection',
                target='observed final transit-stop candidate; mode-specific ID namespace',
                prediction_time='first boarding; no current alighting fields or realized transfer count in features',
                results=output)


def main():
    files = [COHORT / (day + '.parquet') for day in EXPECTED if (COHORT / (day + '.parquet')).exists()]
    if not files:
        raise RuntimeError('No input cohort')
    inputs, hashes = [], []
    for path in files:
        frame = pd.read_parquet(path)
        frame['source_day'] = path.stem
        frame['cohort_row_offset'] = range(len(frame))
        inputs.append(frame)
        hashes.append(dict(day=path.stem, bytes=path.stat().st_size,
                           sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    legs = pd.concat(inputs, ignore_index=True)
    # Exact duplicated selected rows are removed before checking transfer ordinals.
    dedup_fields = ['card_token', 'source_day', 'RIDE_DTM', 'RIDE_BSST_ID', 'ALGH_DTM',
                    'ALGH_BSST_ID', 'TRNC_ID', 'TRTR_FCNT', 'TRNS_MNS_CD', 'ROUTE_ID', 'PSNG_NUM']
    duplicates = int(legs.duplicated(dedup_fields).sum())
    legs = legs.drop_duplicates(dedup_fields).copy()
    legs['ride'] = pd.to_datetime(legs['RIDE_DTM'], format='%Y%m%d%H%M%S', errors='coerce')
    legs['alight'] = pd.to_datetime(legs['ALGH_DTM'], format='%Y%m%d%H%M%S', errors='coerce')
    duration = (legs['alight'] - legs['ride']).dt.total_seconds()
    complete = pd.Series(True, index=legs.index)
    for key in ['card_token', 'RIDE_DTM', 'RIDE_BSST_ID', 'ALGH_DTM', 'ALGH_BSST_ID']:
        complete &= legs[key].map(present)
    legs['leg_ok'] = complete & legs.valid_od & legs.single_passenger & legs.PSNG_NUM.eq('1') & duration.between(0, 86400)
    legs['transfer_key_present'] = legs.TRNC_ID.map(present)
    journeys, rejections = construct_vectorized(legs)
    if journeys.empty:
        raise RuntimeError('No usable journey candidates')
    JOURNEYS.parent.mkdir(parents=True, exist_ok=True)
    temp = JOURNEYS.with_suffix('.parquet.part')
    journeys.to_parquet(temp, index=False, compression='zstd')
    temp.replace(JOURNEYS)
    usable = journeys[journeys.model_eligible]
    active = usable[usable.split.eq('train')].groupby('card_token').service_day.nunique()
    eligible = set(active[active >= 8].index)
    days = {path.stem for path in files}
    missing = [day for day in EXPECTED if day not in days]
    summary = dict(status='complete_42_day_input' if not missing else 'incomplete_input_smokecheck',
                   expected_days=42, available_days=len(days), missing_days=missing,
                   input_fingerprints=hashes, input_rows=sum(len(frame) for frame in inputs),
                   exact_duplicate_rows_removed=duplicates, valid_single_passenger_legs=int(legs.leg_ok.sum()),
                   journey_candidates=len(journeys), model_eligible_journeys=len(usable),
                   rejected_candidate_group_counts=dict(rejections),
                   chain_status_counts={str(k): int(v) for k, v in journeys.chain_status.value_counts().items()},
                   split_boundary_candidates_excluded=int(journeys.split_boundary.sum()),
                   eligible_cards_8plus_training_active_days=len(eligible),
                   splits={split: dict(journeys=int(usable.split.eq(split).sum()),
                                       cards=int(usable.loc[usable.split.eq(split), 'card_token'].nunique()),
                                       eligible_card_journeys=int((usable.split.eq(split) & usable.card_token.isin(eligible)).sum()))
                           for split in ['train', 'validation', 'test']},
                   transfer_wait_screen_seconds=MAX_TRANSFER_WAIT_SECONDS,
                   limits=['Fixed engineering cohort; not a population sample.',
                           'Card token continuity is observational; card is not a person.',
                           'No spatial transfer, raw-tag provenance, or final activity destination validation.',
                           'TRNC_ID groups may be incomplete at source; contiguous observed ordinals cannot prove final leg completeness.',
                           'Missing/zero transfer keys are independent observed legs; later transfer legs excluded from model labels.',
                           'Same-day legs use service-day split; candidates crossing split boundary are excluded.',
                           'Mode-specific stop keys may separate physically identical intermodal stations.'])
    save_json(ROOT / 'training_quality.json', summary)
    baseline = evaluate_baseline(usable, eligible)
    baseline.update(input_status=summary['status'], available_days=len(days),
                    learnability_conclusion='Diagnostic only until complete dates and transfer/card-link semantics are verified.')
    save_json(ROOT / 'learnability_smokecheck.json', baseline)
    print(json.dumps(dict(status=summary['status'], available_days=len(days), journey_candidates=len(journeys),
                          model_eligible_journeys=len(usable), eligible_training_cards=len(eligible)), ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('VALIDATION_FAILED', type(exc).__name__, flush=True)
        sys.exit(1)
