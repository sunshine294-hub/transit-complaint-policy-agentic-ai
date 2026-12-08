"""Behavioral checks for the independent-capacity bundle import."""
import csv
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile

MODULE = Path(__file__).with_name('build_stop_alternatives.py')
spec = importlib.util.spec_from_file_location('stop_alternatives_builder', MODULE)
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


def text_csv(rows):
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue()


def fixture(directory, spare90='10', spare100='20', unknown=False,
            mismatch=False, duplicate=False, hour='8'):
    origin = '8155|서울행|1|12345'
    assessed, positive = (0, 0) if unknown else (1, int(float(spare90) > 0))
    status = '전체 미판정' if unknown else ('수송 여력 있는 경로 있음' if positive else '확인된 모든 경로 여력 없음')
    row_status = '구간 미판정' if unknown else ('위험 비교 미판정' if positive else '수송 여력 없음')
    spares = ['', '', ''] if unknown else ['0', spare90, spare100]
    path = dict(source_origin_key=origin, source_route='8155', source_direction='서울행',
        origin_name='출발 정류장', day_type='평일', hour=hour,
        source_destination_key='8155|서울행|2|12346', destination_name='목적 정류장',
        destination_station_id='233000001', alternative_route='8156',
        alternative_direction='서울행', path_id='1', source_risk_score='',
        alternative_risk_score='' if unknown else '0', source_max_segment_burden_pct='',
        alternative_max_segment_burden_pct='' if unknown else '80',
        spare_80_ph=spares[0], spare_90_ph=spares[1], spare_100_ph=spares[2],
        row_status=row_status, actual_route_verified='False')
    route = dict(source_origin_key=origin, day_type='평일', hour=hour,
        alternative_route='8156', alternative_direction='서울행',
        structural_destination_count='1', path_count='1', assessed_paths=str(assessed),
        positive_paths=str(positive), priority_paths='0',
        positive_destination_count=str(positive), priority_destination_count='0',
        max_single_path_spare_90_ph=spares[1], min_single_path_spare_90_ph=spares[1],
        unknown_paths=str(1-assessed), status=status)
    summary = dict(source_origin_key=origin, route='8155', direction='서울행', stop_id='12345',
        stop_seq='1', day_type='평일', hour=hour, original_risk_score='', expanded_score='',
        score_basis='미판정', burden_valid='False', pre_burden_pct='', grade='미판정',
        structural_paths='2' if mismatch else '1', assessed_paths=str(assessed),
        positive_paths=str(positive), priority_paths='0', structural_destinations='1',
        positive_destinations=str(positive), priority_destinations='0', structural_routes='1',
        positive_routes=str(positive), priority_routes='0', unknown_paths=str(1-assessed),
        candidate_status=status)
    key = origin + '|평일|' + hour
    positive_json = {key: [dict(path_id=1, destination_key=path['source_destination_key'],
        destination_name=path['destination_name'], destination_station_id='233000001',
        route='8156', direction='서울행', source_risk=None, alternative_risk=0,
        max_burden_pct=80, spare_80_ph=0, spare_90_ph=float(spare90),
        spare_100_ph=float(spare100), status=row_status, actual_route_verified=False)]} if positive else {}
    status_json = {key: dict(risk_score=None, risk_basis='미판정', structural_paths=1,
        assessed_paths=assessed, unknown_paths=1-assessed, positive_paths=positive,
        priority_paths=0, positive_routes=positive, priority_routes=0, status=status)}
    data_zip, agent_zip = directory / 'data.zip', directory / 'agent.zip'
    with ZipFile(data_zip, 'w') as z:
        z.writestr('01_stop_destination_candidates.csv', text_csv([path, path] if duplicate else [path]))
        z.writestr('02_stop_route_summary.csv', text_csv([route]))
        z.writestr('03_all_stop_hour_summary.csv', text_csv([summary]))
    with ZipFile(agent_zip, 'w') as z:
        z.writestr('04_positive_candidates.json', json.dumps(positive_json, ensure_ascii=False))
        z.writestr('05_stop_hour_status.json', json.dumps(status_json, ensure_ascii=False))
    return data_zip, agent_zip


class BundleImportTests(unittest.TestCase):
    def run_fixture(self, **kwargs):
        with tempfile.TemporaryDirectory() as directory:
            return builder.build(*fixture(Path(directory), **kwargs))

    def test_unknown_is_null_and_verified_zero_is_preserved(self):
        unknown = self.run_fixture(unknown=True)
        key = '8155|서울행|1|12345|0|8'
        self.assertEqual(unknown['positivePaths'], {})
        route = dict(zip(builder.ROUTE_COLUMNS, unknown['routes'][key][0]))
        self.assertIsNone(route['max_single_path_spare_90_ph'])
        self.assertEqual(route['unknown_paths'], 1)
        value = self.run_fixture(spare90='0', spare100='0')
        route = dict(zip(builder.ROUTE_COLUMNS, value['routes'][key][0]))
        self.assertEqual(route['max_single_path_spare_90_ph'], 0)
        self.assertEqual(route['unknown_paths'], 0)

    def test_threshold_specific_positive_paths_and_zero_risk(self):
        value = self.run_fixture(spare90='0', spare100='5')
        key = '8155|서울행|1|12345|0|8'
        path = dict(zip(builder.PATH_COLUMNS, value['positivePaths'][key][0]))
        self.assertEqual(path['spare_90_ph'], 0)
        self.assertEqual(path['spare_100_ph'], 5)
        self.assertEqual(path['alternative_risk_score'], 0)
        self.assertIsNone(path['source_risk_score'])
        self.assertFalse(path['actual_route_verified'])
        self.assertEqual(value['meta']['counts']['positiveJsonRowsVerified'], 0)

    def test_rejects_mismatched_counts_and_duplicate_path_conditions(self):
        with self.assertRaisesRegex(ValueError, 'Condition summary mismatch'):
            self.run_fixture(mismatch=True)
        with self.assertRaisesRegex(ValueError, 'Duplicate path condition'):
            self.run_fixture(duplicate=True)

    def test_rejects_candidate_hours_outside_the_bundle_scope(self):
        with self.assertRaisesRegex(ValueError, 'outside 0..23'):
            self.run_fixture(hour='24')

    def test_joint_allocation_joins_exact_condition_and_keeps_route_shares_separate(self):
        stream = io.BytesIO()
        origin = '8155|서울행|1|12345'
        key = origin + '|0|8'
        links = [dict(condition_id='1', condition_key=origin+'|평일|8', stop_key=origin)]
        allocations = [dict(threshold_pct='90', scenario='baseline', condition_id='1',
            alternative_route=route, alternative_direction='서울행', allocated_ph=str(amount),
            demand_ph='10', share_of_condition_target_pct=str(amount*10), status='가정')
            for route, amount in [('8156', 2), ('G8157', 3)]]
        with ZipFile(stream, 'w') as z:
            z.writestr('06_existing_transfer_and_direct_candidates.csv', text_csv(links))
            z.writestr('07_existing_joint_allocation.csv', text_csv(allocations))
        with ZipFile(stream) as z:
            joint, rows, ids = builder.joint_import(z, {key: []})
        self.assertEqual((rows, ids), (2, 1))
        self.assertEqual([dict(zip(builder.JOINT_COLUMNS, r))['allocated_ph'] for r in joint[key]], [2, 3])
        self.assertEqual([dict(zip(builder.JOINT_COLUMNS, r))['share_of_condition_target_pct'] for r in joint[key]], [20, 30])
        with ZipFile(stream) as z:
            with self.assertRaisesRegex(ValueError, 'outside stop/hour index'):
                builder.joint_import(z, {})

    def test_joint_allocation_rejects_false_share_and_ambiguous_condition_id(self):
        origin = '8155|서울행|1|12345'
        links = [dict(condition_id='1', condition_key=origin+'|평일|8', stop_key=origin)]
        allocation = dict(threshold_pct='90', scenario='baseline', condition_id='1',
            alternative_route='8156', alternative_direction='서울행', allocated_ph='2',
            demand_ph='10', share_of_condition_target_pct='100', status='가정')
        def run(links):
            stream = io.BytesIO()
            with ZipFile(stream, 'w') as z:
                z.writestr('06_existing_transfer_and_direct_candidates.csv', text_csv(links))
                z.writestr('07_existing_joint_allocation.csv', text_csv([allocation]))
            with ZipFile(stream) as z:
                return builder.joint_import(z, {origin+'|0|8': [], origin+'|0|9': []})
        with self.assertRaisesRegex(ValueError, 'share mismatch'):
            run(links)
        allocation.update(allocated_ph='5.500001', demand_ph='5.5',
                          share_of_condition_target_pct='100.00001818181818')
        joint, rows, ids = run(links)
        self.assertEqual(rows, 1)
        self.assertGreater(joint[origin+'|0|8'][0][7], 100)
        allocation['share_of_condition_target_pct'] = '101'
        with self.assertRaisesRegex(ValueError, 'rounding tolerance'):
            run(links)
        links.append(dict(condition_id='1', condition_key=origin+'|평일|9', stop_key=origin))
        with self.assertRaisesRegex(ValueError, 'Ambiguous joint condition ID'):
            run(links)


if __name__ == '__main__':
    unittest.main()
