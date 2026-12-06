"""Audit existing local records, without fetching or fabricating observations."""

import csv
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from validate_records import ENUMS, FIELDS


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
DAYS = ('2026-11-14', '2026-11-21')


def path(relative):
    return ROOT / relative


def fingerprint(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def read_csv(p):
    with p.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        return reader.fieldnames, list(reader)


def audit_catalogue(relative, expected_columns):
    p = path(relative)
    obj = json.loads(p.read_text(encoding='utf-8-sig'))
    cols = {col['physicalNm']: col['logicalNm'] for col in obj['columns']}
    samples = obj['sampleData']
    assert len(cols) == expected_columns
    assert len(samples) == 10
    report = {
        'file': relative, 'sha256': fingerprint(p), 'column_count': len(cols),
        'columns': cols, 'sample_rows': len(samples),
        'sample_masked_rows': sum(any('*' in str(v) for v in row.values()) for row in samples),
        'sample_role': 'masked_catalogue_preview_not_H404_observations',
        'actual_H404_linked_observations_acquired': 0,
        'H404_membership_verifiable': False,
        'current_live_conditions_verified': False,
    }
    if expected_columns == 19:
        missing_both = sum(not r.get('GFF_DT') and not r.get('TCBO_GFF_STTN_ID') for r in samples)
        assert missing_both == 2
        report.update({
            'sample_missing_alight_time_and_stop_rows': missing_both,
            'population_missing_rate': None,
            'population_missing_rate_reason': 'masked_preview_is_not_a_population_quality_sample',
            'tag_vs_inferred_provenance_column_found': False,
            'one_card_equals_one_person_verified': False,
        })
    return report


def audit_public_csv(relative, unit):
    p = path(relative)
    fields, rows = read_csv(p)
    return {
        'file': relative, 'sha256': fingerprint(p), 'row_count': len(rows),
        'fields': fields, 'unit': unit, 'individual_board_alight_pair_records': 0,
        'reason': 'no_card_or_person_transaction_link_and_no_paired_board_alight_record',
    }


def audit_gbis():
    relative = 'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv'
    p = path(relative)
    fields, rows = read_csv(p)
    coverage_p = path('data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24_coverage.csv')
    _, coverage = read_csv(coverage_p)
    _, legs = read_csv(path('data/followup/processing/h404_acquisition_20261126/operations/gbis_vehicle_legs.csv'))
    out = {'file': relative, 'sha256': fingerprint(p), 'fields': fields,
           'all_date_rows': len(rows), 'target_dates': {}}
    for day in DAYS:
        selected = [r for r in rows if r['service_date'] == day]
        keys = [(r['infotm'], r['routeId'], r['vehId'], r['routeSeq'], r['staOrder']) for r in selected]
        assert len(keys) == len(set(keys))
        assert all(r['infotm'] == day.replace('-', '') and r['routeId'] == '233000378' for r in selected)
        vehicles = sorted({r['vehId'] for r in selected})
        groups = {(r['vehId'], r['routeSeq']) for r in selected}
        dates = Counter()
        values = []
        for r in selected:
            for key in ('arrivalDate', 'depatureDate', 'RArrivalDate'):
                if r[key]:
                    stamp = datetime.fromisoformat(r[key])
                    values.append(r[key])
                    dates[str(stamp.date())] += 1
                    assert len(r[key]) == 16  # minutes, no seconds
        day_cov = [r for r in coverage if r['service_date'] == day]
        assert len(day_cov) == 124
        assert {int(r['stop_sequence']) for r in day_cov} == set(range(1, 125))
        assert sum(int(r['event_count']) for r in day_cov) == len(selected)
        assert all(r['status'] == 'events_returned' for r in day_cov)
        day_legs = [r for r in legs if r['service_date'] == day]
        out['target_dates'][day] = {
            'event_rows': len(selected), 'vehicle_id_count': len(vehicles), 'vehicle_ids': vehicles,
            'vehicle_routeSeq_group_count': len(groups),
            'derived_directional_leg_rows': len(day_legs),
            'directional_leg_counts': dict(Counter(r['direction'] for r in day_legs)),
            'queried_stop_sequences': len(day_cov),
            'response_status_counts': dict(Counter(r['status'] for r in day_cov)),
            'timestamp_min': min(values), 'timestamp_max': max(values),
            'timestamp_date_counts': dict(dates), 'timestamp_precision': 'minutes',
            'arrival_blank_rows': sum(not r['arrivalDate'] for r in selected),
            'departure_blank_rows': sum(not r['depatureDate'] for r in selected),
            'recorded_event_key_duplicates': len(keys) - len(set(keys)),
            'actual_service_completeness_proven': False,
        }
    assert sum(v['event_rows'] for v in out['target_dates'].values()) == 5209
    assert [out['target_dates'][d]['vehicle_id_count'] for d in DAYS] == [5, 5]
    assert [out['target_dates'][d]['derived_directional_leg_rows'] for d in DAYS] == [44, 40]
    out.update({
        'coverage_file_sha256': fingerprint(coverage_p),
        'event_key': ['infotm', 'routeId', 'vehId', 'routeSeq', 'staOrder'],
        'individual_passenger_fields_present': False,
        'card_vehicle_to_gbis_vehicle_mapping_acquired': False,
        'one_candidate_not_proof': [
            'all_124_queries_returned_events_does_not_prove_all_real_service_recorded',
            'card_vehicle_ID_crosswalk_not_acquired',
            'GBIS_minute_precision_differs_from_possible_tag_second_precision',
            'trip_direction_and_repeated_stop_sequence_need_checking',
        ],
    })
    return out


def od_counterexample():
    stops = ['A', 'B', 'C', 'D']
    scenarios = [[('A', 'C'), ('B', 'D')], [('A', 'D'), ('B', 'C')]]
    observations = []
    for trips in scenarios:
        boarding = Counter(origin for origin, _ in trips)
        alighting = Counter(dest for _, dest in trips)
        onboard = [sum(stops.index(a) <= i < stops.index(b) for a, b in trips)
                   for i in range(len(stops) - 1)]
        observations.append({'boardings': {s: boarding[s] for s in stops},
                             'alightings': {s: alighting[s] for s in stops},
                             'segment_onboard': onboard})
    assert scenarios[0] != scenarios[1]
    assert observations[0] == observations[1]
    assert observations[0]['segment_onboard'] == [1, 2, 1]
    return {'purpose': 'mathematical_fixture_not_real_passenger_data',
            'different_OD_patterns': scenarios, 'identical_observations': observations[0],
            'result': 'aggregate_board_alight_and_onboard_do_not_identify_individual_OD'}


def create_template_schema():
    template = HERE / 'canonical_records.csv'
    if not template.exists():
        with template.open('w', encoding='utf-8-sig', newline='') as stream:
            csv.writer(stream).writerow(FIELDS)
    elif read_csv(template)[0] != list(FIELDS):
        raise ValueError('existing canonical header differs; refusing overwrite')
    schema = {
        'schema_version': '1.0', 'field_order': list(FIELDS), 'enums': ENUMS,
        'defaults': 'missing_flags_are_unknown_and_do_not_pass_evidence_gates',
        'timestamps': 'ISO8601_explicit_+09:00_KST; service date or following calendar day',
        'card_token': 'study_pseudonym_only_never_original_payment_card_number',
        'participant_token': 'study_pseudonym_only; no names or direct identifiers',
        'provenance': 'refs point to reviewed documents, not unsupported self-declared flags',
        'access_evidence_ref': 'document of source access, participant consent, approval or public availability',
        'tag_provenance_ref': 'source definition establishing original tags rather than corrections/inference',
        'person_link_evidence_ref': 'consented contemporary check of self use and single traveller',
        'vehicle_mapping_ref': 'document of same-day card vehicle ID to GBIS ID mapping',
        'service_coverage_ref': 'evidence of candidate service-list completeness; successful queries alone insufficient',
        'time_alignment_ref': 'checked timestamp semantics, clock/rounding offset and matching tolerance',
        'match_tolerance_seconds': 'documented nonnegative integer; no default tolerance',
        'limits': [
            'validator_cannot_authenticate_declared_source_evidence',
            'no_missing_alighting_imputation', 'no_population_demand_estimate_from_empty_sample',
            'no_person_identification_from_card_token_alone',
            'controlled_zone_original_records_must_not_be_exported_by_this_template',
        ],
    }
    (HERE / 'schema.json').write_text(json.dumps(schema, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    HERE.mkdir(parents=True, exist_ok=True)
    report = {
        'audited_utc': datetime.now(timezone.utc).isoformat(),
        'scope': 'existing local snapshots; no network retrieval or external submission',
        'catalogues': [
            audit_catalogue('data/ridership/dsz_kts_001_metropolitan_card_catalog_20261125.json', 19),
            audit_catalogue('data/ridership/dsz_kts_007_route_stop_catalog_20261125.json', 14),
        ],
        'public_csv': [
            audit_public_csv('data/followup/card/new_public_20261125/gg_manse_h404_stop_day_2026-09.csv', 'stop_day_all_route_aggregate'),
            audit_public_csv('data/followup/card/manse_all_routes_20261125/gits_route_hour_2026-10_to_11.csv', 'route_month_representative_day_hour_aggregate'),
            audit_public_csv('data/followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_by_stop_hour_20261114_21.csv', 'stop_sequence_date_hour_onboard_report'),
            audit_public_csv('data/followup/processing/h404_acquisition_20261126/demand/stcis_h404_route_usage_20261114.csv', 'route_date_hour_usage_aggregate'),
            audit_public_csv('data/followup/card/gits_2025_manse_and_h404_stop_transfer_times.csv', 'stop_user_type_representative_weekend_mean_transfer_minutes'),
        ],
        'gbis': audit_gbis(), 'OD_non_identifiability': od_counterexample(),
        'actual_H404_linked_passenger_records_acquired': 0,
        'zero_record_meaning': 'not_acquired_not_zero_passengers',
    }
    create_template_schema()
    (HERE / 'audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'catalogue_columns': [v['column_count'] for v in report['catalogues']],
                      'GBIS_events_by_day': {d: v['event_rows'] for d, v in report['gbis']['target_dates'].items()},
                      'actual_linked_passenger_records_acquired': 0}, ensure_ascii=False))


if __name__ == '__main__':
    main()
