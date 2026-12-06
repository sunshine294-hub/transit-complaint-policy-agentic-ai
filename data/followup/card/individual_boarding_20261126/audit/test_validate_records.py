"""Regression fixtures only. These rows are never added to the real CSV."""

import csv
import tempfile
import unittest
from pathlib import Path

from validate_records import FIELDS, assess_record, validate


def declared_tag_fixture():
    """Artificial fixture with deliberately declared evidence, not observations."""
    row = dict.fromkeys(FIELDS, '')
    row.update(
        record_id='TEST_ONLY_001', source_id='TEST_ONLY', source_record_ref='TEST_ONLY:row1',
        source_kind='raw_card_transaction', record_unit='card_transaction',
        authorization_status='approved_controlled', access_evidence_ref='TEST_ONLY:approval',
        card_token='TEST_ONLY_CARD_A', user_count='1', service_date='2026-11-14',
        source_route_id='TEST_ONLY_ROUTE', route_name='H404', route_mapping_status='verified',
        route_mapping_ref='TEST_ONLY:route_map', board_time='2026-11-14T08:00:00+09:00',
        board_stop_id='TEST_ONLY_A', board_value_origin='original_tag',
        alight_time='2026-11-14T09:00:00+09:00', alight_stop_id='TEST_ONLY_B',
        alight_value_origin='original_tag', tag_provenance_ref='TEST_ONLY:tag_definition',
        time_precision='seconds',
    )
    return row


class EvidenceGateTests(unittest.TestCase):
    def test_unknown_never_passes(self):
        self.assertEqual(assess_record({})['evidence_status'], 'unconfirmed')

    def test_card_key_not_person(self):
        result = assess_record(declared_tag_fixture())
        self.assertEqual(result['evidence_status'], 'observed_card_transaction')
        self.assertIn('participant_consent', result['missing_person_evidence'])

    def test_missing_alighting_not_imputed(self):
        row = declared_tag_fixture()
        row['alight_time'] = row['alight_stop_id'] = ''
        result = assess_record(row)
        self.assertEqual(result['evidence_status'], 'unconfirmed')
        self.assertIn('alight_time', result['missing_card_evidence'])
        self.assertEqual(row['alight_time'], '')

    def test_inferred_and_corrected_not_original(self):
        for origin in ('inferred', 'corrected', '', 'unknown'):
            with self.subTest(origin=origin):
                row = declared_tag_fixture()
                row['alight_value_origin'] = origin
                self.assertEqual(assess_record(row)['evidence_status'], 'unconfirmed')

    def test_no_provenance_ref_not_original(self):
        row = declared_tag_fixture()
        row['tag_provenance_ref'] = ''
        self.assertEqual(assess_record(row)['evidence_status'], 'unconfirmed')

    def test_non_observational_never_passes(self):
        for kind in ('synthetic', 'aggregate', 'masked_preview'):
            with self.subTest(kind=kind):
                row = declared_tag_fixture()
                row['source_kind'] = kind
                self.assertEqual(assess_record(row)['evidence_status'], 'excluded_non_observational_source')

    def test_masked_never_passes(self):
        row = declared_tag_fixture()
        row['card_token'] = '100035******'
        self.assertEqual(assess_record(row)['evidence_status'], 'masked_not_reconstructable')

    def test_invalid_time_and_enum_fail(self):
        row = declared_tag_fixture()
        row['alight_time'] = '2026-11-14T07:00:00+09:00'
        self.assertIn('alight_before_board', assess_record(row)['validation_errors'])
        row['alight_value_origin'] = 'TRUE'
        self.assertEqual(assess_record(row)['evidence_status'], 'invalid_record')

    def test_timezone_required(self):
        row = declared_tag_fixture()
        row['board_time'] = '2026-11-14 08:00'
        self.assertEqual(assess_record(row)['evidence_status'], 'invalid_record')

    def test_after_midnight_preserved(self):
        row = declared_tag_fixture()
        row['board_time'] = '2026-11-14T23:50:00+09:00'
        row['alight_time'] = '2026-11-15T00:30:00+09:00'
        self.assertEqual(assess_record(row)['evidence_status'], 'observed_card_transaction')

    def test_consented_sample_requires_actual_person_link(self):
        row = declared_tag_fixture()
        row.update(authorization_status='consented', participant_token='TEST_ONLY_PERSON_A',
                   own_use_confirmed='yes', single_person_confirmed='yes',
                   person_link_evidence_ref='TEST_ONLY:contemporary_check',
                   diary_type='contemporaneous')
        self.assertEqual(assess_record(row)['evidence_status'], 'corroborated_person_sample')
        row['user_count'] = '2'
        result = assess_record(row)
        self.assertEqual(result['evidence_status'], 'observed_card_transaction')
        self.assertIn('multi_user_transaction_cannot_be_split_into_people', result['warnings'])
        row['user_count'] = '1'
        row['diary_type'] = 'retrospective'
        self.assertEqual(assess_record(row)['evidence_status'], 'observed_card_transaction')

    def test_one_trip_candidate_not_proof(self):
        row = declared_tag_fixture()
        row['match_candidate_count'] = '1'
        result = assess_record(row)
        self.assertEqual(result['trip_status'], 'unconfirmed')
        self.assertIn('one_candidate_alone_does_not_confirm_trip', result['warnings'])
        row.update(vehicle_id='TEST_ONLY_VEHICLE', gbis_vehicle_id='TEST_ONLY_GBIS',
                   vehicle_mapping_status='verified', vehicle_mapping_ref='TEST_ONLY:vehicle_map',
                   trip_id='TEST_ONLY_TRIP', service_coverage_status='complete_with_evidence',
                   service_coverage_ref='TEST_ONLY:coverage', time_alignment_status='verified',
                   time_alignment_ref='TEST_ONLY:minute_semantics_and_tolerance',
                   match_tolerance_seconds='60')
        self.assertEqual(assess_record(row)['trip_status'], 'linked_trip_with_declared_evidence')
        row['time_alignment_status'] = 'unknown'
        self.assertEqual(assess_record(row)['trip_status'], 'unconfirmed')
        row['time_alignment_status'] = 'verified'
        row['service_coverage_status'] = 'partial'
        self.assertEqual(assess_record(row)['trip_status'], 'unconfirmed')

    def test_duplicate_rows_invalid_and_empty_not_zero_demand(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent) as temp:
            p = Path(temp) / 'fixture_TEST_ONLY.csv'
            with p.open('w', encoding='utf-8-sig', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=FIELDS)
                writer.writeheader()
            result = validate(p)
            self.assertEqual(result['input_row_count'], 0)
            self.assertEqual(result['empty_input_meaning'], 'no_records_supplied_not_zero_passenger_demand')
            with p.open('a', encoding='utf-8', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=FIELDS)
                writer.writerows([declared_tag_fixture(), declared_tag_fixture()])
            result = validate(p)
            self.assertEqual(result['duplicate_record_ids'], ['TEST_ONLY_001'])
            self.assertTrue(all(r['evidence_status'] == 'invalid_record' for r in result['results']))


if __name__ == '__main__':
    unittest.main(verbosity=2)
