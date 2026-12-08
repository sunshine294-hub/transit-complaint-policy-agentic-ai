import hashlib
import tempfile
import unittest
from pathlib import Path

from build_raw_ridership import HEADER, process_source


class RawRidershipTests(unittest.TestCase):
    def fixture(self, directory, extra):
        # Other routes establish source-date coverage without manufacturing target observations.
        rows = [[f'202512{d:02}', '05', 'Other', '9999', '999999999', 'region', '12345', 'Other stop', '1', '0', '2'] for d in range(1, 32)]
        rows.extend(extra)
        path = Path(directory)/'source.csv'
        path.write_text('|'.join(HEADER)+'\n'+'\n'.join('|'.join(r) for r in rows)+'\n', encoding='utf-8-sig')
        return path

    def row(self, value, hour, board, alight, company='Carrier'):
        return [value, hour, company, '8156', '233002102', 'region', '37287', 'Terminal', board, alight, '27']

    def test_sparse_zero_overnight_and_two_average_denominators(self):
        with tempfile.TemporaryDirectory() as directory:
            source = self.fixture(directory, [self.row('20251206','24','0','0'), self.row('20251213','24','8','4')])
            actual, legacy, meta = process_source(source, {'8156'}, '2025-12')
            points = actual['series']['8156|233002102']['rows']
            self.assertEqual(points, [[1,24,8,4,2,4,2.0,1.0,4.0,2.0]])
            self.assertEqual(meta['explicitZeroZeroTargetRows'], 1)
            self.assertEqual(meta['sha256'], hashlib.sha256(source.read_bytes()).hexdigest())
            self.assertEqual(legacy['series']['8156|233002102']['rows'], points)
            self.assertNotIn('9999|999999999', actual['series'])

    def test_holiday_exclusion_never_relabels_the_source_calendar_day(self):
        with tempfile.TemporaryDirectory() as directory:
            source = self.fixture(directory, [self.row('20251225','08','22','11')])
            actual, legacy, _ = process_source(source, {'8156'}, '2025-12')
            self.assertEqual(actual['calendarDays'], [23,4,4])
            self.assertEqual(actual['series']['8156|233002102']['rows'][0][:6], [0,8,22,11,1,23])
            self.assertEqual(legacy['calendarDays'], [22,4,4])
            self.assertEqual(legacy['series'], {})

    def test_duplicate_observation_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            row = self.row('20251206','08','2','1')
            source = self.fixture(directory, [row,row])
            with self.assertRaisesRegex(ValueError,'duplicate target observation'):
                process_source(source, {'8156'}, '2025-12')

    def test_missing_passenger_count_is_not_coerced_to_zero(self):
        with tempfile.TemporaryDirectory() as directory:
            source = self.fixture(directory, [self.row('20251206','08','','1')])
            with self.assertRaisesRegex(ValueError,'missing or invalid target passenger count'):
                process_source(source, {'8156'}, '2025-12')

    def test_same_route_name_multiple_operators_is_reported(self):
        with tempfile.TemporaryDirectory() as directory:
            source = self.fixture(directory, [self.row('20251206','08','2','1','A'),self.row('20251206','08','3','2','B')])
            actual, _, meta = process_source(source, {'8156'}, '2025-12')
            self.assertEqual(actual['series']['8156|233002102']['operators'], ['A','B'])
            self.assertEqual(meta['ambiguousOperatorSeries'], ['8156|233002102'])
            self.assertEqual(meta['crossOperatorOverlappingRows'], 1)
            self.assertEqual(actual['series']['8156|233002102']['rows'][0][4], 1)


if __name__ == '__main__':
    unittest.main()
