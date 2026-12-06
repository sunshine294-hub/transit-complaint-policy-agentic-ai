"""Conservative evidence gates for canonical boarding/alighting records.

This validator checks declared evidence; it cannot authenticate supplied flags.
Use only after checking the cited source documents. It never infers an alighting.
Python standard library only. No network, no automatic uploads.
"""

import argparse
import csv
import json
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path


HERE = Path(__file__).resolve().parent
FIELDS = (
    'record_id', 'source_id', 'source_record_ref', 'source_kind', 'record_unit',
    'authorization_status', 'access_evidence_ref', 'card_token', 'participant_token',
    'user_count', 'own_use_confirmed', 'single_person_confirmed', 'service_date',
    'route_name', 'source_route_id', 'route_mapping_status', 'route_mapping_ref',
    'board_time', 'board_stop_id', 'board_value_origin', 'alight_time',
    'alight_stop_id', 'alight_value_origin', 'tag_provenance_ref', 'vehicle_id',
    'gbis_vehicle_id', 'vehicle_mapping_status', 'vehicle_mapping_ref', 'trip_id',
    'time_precision', 'match_candidate_count', 'service_coverage_status',
    'service_coverage_ref', 'time_alignment_status', 'time_alignment_ref',
    'match_tolerance_seconds', 'person_link_evidence_ref', 'diary_type',
)
ENUMS = {
    'source_kind': ['raw_card_transaction', 'personal_card_history', 'field_diary',
                    'aggregate', 'masked_preview', 'synthetic', 'unknown'],
    'record_unit': ['card_transaction', 'person_trip', 'aggregate', 'unknown'],
    'authorization_status': ['consented', 'approved_controlled', 'public', 'unknown'],
    'own_use_confirmed': ['yes', 'no', 'unknown'],
    'single_person_confirmed': ['yes', 'no', 'unknown'],
    'route_mapping_status': ['verified', 'unknown', 'conflict'],
    'board_value_origin': ['original_tag', 'corrected', 'inferred', 'unknown'],
    'alight_value_origin': ['original_tag', 'corrected', 'inferred', 'unknown'],
    'vehicle_mapping_status': ['verified', 'unknown', 'conflict'],
    'time_precision': ['seconds', 'minutes', 'unknown'],
    'service_coverage_status': ['complete_with_evidence', 'partial', 'unknown'],
    'time_alignment_status': ['verified', 'unknown', 'conflict'],
    'diary_type': ['contemporaneous', 'retrospective', 'none', 'unknown'],
}
EXCLUDED_SOURCES = {'aggregate', 'masked_preview', 'synthetic'}


def read_records(path):
    with Path(path).open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != list(FIELDS):
            raise ValueError('CSV header must exactly match schema.json/FIELDS; no implicit mapping')
        rows = []
        for line_no, row in enumerate(reader, 2):
            if None in row or any(v is None for v in row.values()):
                raise ValueError(f'CSV line {line_no}: wrong number of cells')
            rows.append(row)
        return rows


def assess_record(row):
    errors, missing, warnings = [], [], []
    clean = {k: str(row.get(k, '')).strip() for k in FIELDS}
    for field, choices in ENUMS.items():
        value = clean[field] or 'unknown'
        clean[field] = value
        if value not in choices:
            errors.append(f'invalid_enum:{field}')
    masked = any('*' in clean[k] for k in (
        'card_token', 'source_route_id', 'board_time', 'board_stop_id',
        'alight_time', 'alight_stop_id', 'vehicle_id'))
    count = None
    if clean['user_count']:
        try:
            count = int(clean['user_count'])
            if count < 1:
                errors.append('user_count_must_be_positive_integer')
        except ValueError:
            errors.append('user_count_not_integer')

    timestamps = {}
    for key in ('board_time', 'alight_time'):
        value = clean[key]
        if value and '*' not in value:
            try:
                stamp = datetime.fromisoformat(value)
                if stamp.tzinfo is None or stamp.utcoffset() != timedelta(hours=9):
                    errors.append(f'{key}_requires_explicit_KST_offset')
                else:
                    timestamps[key] = stamp
            except ValueError:
                errors.append(f'invalid_datetime:{key}')
    service_date = None
    if clean['service_date']:
        try:
            service_date = date.fromisoformat(clean['service_date'])
        except ValueError:
            errors.append('invalid_service_date')
    if len(timestamps) == 2 and timestamps['alight_time'] < timestamps['board_time']:
        errors.append('alight_before_board')
    if service_date:
        for key, stamp in timestamps.items():
            if (stamp.date() - service_date).days not in (0, 1):
                errors.append(f'{key}_outside_service_day_or_next_day')

    candidate_count = None
    if clean['match_candidate_count']:
        try:
            candidate_count = int(clean['match_candidate_count'])
            if candidate_count < 0:
                errors.append('negative_match_candidate_count')
        except ValueError:
            errors.append('match_candidate_count_not_integer')
    tolerance_seconds = None
    if clean['match_tolerance_seconds']:
        try:
            tolerance_seconds = int(clean['match_tolerance_seconds'])
            if tolerance_seconds < 0:
                errors.append('negative_match_tolerance_seconds')
        except ValueError:
            errors.append('match_tolerance_seconds_not_integer')

    required = ('record_id', 'source_id', 'source_record_ref', 'access_evidence_ref',
                'card_token', 'service_date', 'source_route_id', 'route_mapping_ref',
                'board_time', 'board_stop_id', 'alight_time', 'alight_stop_id',
                'tag_provenance_ref')
    missing.extend(k for k in required if not clean[k])
    if clean['source_kind'] not in ('raw_card_transaction', 'personal_card_history'):
        missing.append('eligible_transaction_source')
    if clean['record_unit'] not in ('card_transaction', 'person_trip'):
        missing.append('transaction_unit_definition')
    if clean['authorization_status'] == 'unknown':
        missing.append('authorized_access')
    if clean['route_mapping_status'] != 'verified':
        missing.append('verified_route_mapping')
    if clean['board_value_origin'] != 'original_tag':
        missing.append('original_board_tag_provenance')
    if clean['alight_value_origin'] != 'original_tag':
        missing.append('original_alight_tag_provenance')
    if clean['time_precision'] == 'unknown':
        missing.append('known_time_precision')
    if count is None:
        missing.append('known_user_count')
    if masked:
        missing.append('unmasked_analysis_values')
    if errors:
        status = 'invalid_record'
    elif clean['source_kind'] in EXCLUDED_SOURCES:
        status = 'excluded_non_observational_source'
    elif masked:
        status = 'masked_not_reconstructable'
    elif missing:
        status = 'unconfirmed'
    else:
        status = 'observed_card_transaction'

    person_missing = []
    if clean['authorization_status'] != 'consented':
        person_missing.append('participant_consent')
    for key in ('participant_token', 'person_link_evidence_ref'):
        if not clean[key]:
            person_missing.append(key)
    for key in ('own_use_confirmed', 'single_person_confirmed'):
        if clean[key] != 'yes':
            person_missing.append(key)
    if count != 1:
        person_missing.append('one_confirmed_traveller')
    if clean['diary_type'] != 'contemporaneous':
        person_missing.append('contemporaneous_person_link_check')
    if status == 'observed_card_transaction' and not person_missing:
        status = 'corroborated_person_sample'

    trip_missing = []
    for key in ('vehicle_id', 'gbis_vehicle_id', 'vehicle_mapping_ref', 'trip_id',
                'service_coverage_ref', 'time_alignment_ref'):
        if not clean[key]:
            trip_missing.append(key)
    if clean['vehicle_mapping_status'] != 'verified':
        trip_missing.append('verified_vehicle_mapping')
    if clean['service_coverage_status'] != 'complete_with_evidence':
        trip_missing.append('complete_candidate_service_coverage')
    if clean['time_alignment_status'] != 'verified':
        trip_missing.append('verified_tag_to_vehicle_timestamp_alignment')
    if tolerance_seconds is None or tolerance_seconds < 0:
        trip_missing.append('documented_nonnegative_matching_time_tolerance')
    if candidate_count != 1:
        trip_missing.append('exactly_one_candidate_trip')
    trip_status = 'unconfirmed'
    if status in ('observed_card_transaction', 'corroborated_person_sample') and not trip_missing:
        trip_status = 'linked_trip_with_declared_evidence'
    if count is not None and count > 1:
        warnings.append('multi_user_transaction_cannot_be_split_into_people')
    if clean['diary_type'] == 'retrospective':
        warnings.append('retrospective_diary_not_contemporaneous_observation')
    if candidate_count == 1 and trip_missing:
        warnings.append('one_candidate_alone_does_not_confirm_trip')
    return {
        'record_id': clean['record_id'], 'evidence_status': status,
        'trip_status': trip_status, 'validation_errors': errors,
        'missing_card_evidence': sorted(set(missing)),
        'missing_person_evidence': person_missing, 'missing_trip_evidence': trip_missing,
        'warnings': warnings,
    }


def validate(path):
    rows = read_records(path)
    results = [assess_record(row) for row in rows]
    ids = Counter(row['record_id'].strip() for row in rows if row['record_id'].strip())
    duplicates = sorted(key for key, count in ids.items() if count > 1)
    for result in results:
        if result['record_id'] in duplicates:
            result['validation_errors'].append('duplicate_record_id')
            result['evidence_status'] = 'invalid_record'
            result['trip_status'] = 'unconfirmed'
    return {
        'input_row_count': len(rows),
        'status_counts': dict(Counter(r['evidence_status'] for r in results)),
        'duplicate_record_ids': duplicates,
        'empty_input_meaning': 'no_records_supplied_not_zero_passenger_demand' if not rows else None,
        'scope': 'checks declared evidence only; source evidence must be reviewed by a person',
        'results': results,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', nargs='?', type=Path, default=HERE / 'canonical_records.csv')
    parser.add_argument('--output', type=Path, default=HERE / 'canonical_validation.json')
    args = parser.parse_args()
    report = validate(args.input)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: report[k] for k in ('input_row_count', 'status_counts', 'empty_input_meaning')}, ensure_ascii=False))
    return 1 if any(r['validation_errors'] for r in report['results']) else 0


if __name__ == '__main__':
    raise SystemExit(main())
