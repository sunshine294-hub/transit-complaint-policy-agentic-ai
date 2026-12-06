"""Regression checks for interrupted and disconnected local GBIS capture."""

import json
import subprocess
import sys
import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import priority_gap_evidence as capture
from render_priority_evidence import atomic_text


class ResumeTests(unittest.TestCase):
    def setUp(self):
        self.directory = self.enterContext(TemporaryDirectory())
        self.path = Path(self.directory) / 'responses.jsonl'
        self.enterContext(patch.object(capture, 'FUTURE', self.path))
        self.keys = [(str(i), '999', '6', '2026-11-28') for i in range(1, 7)]
        self.targets = {key: {'station_name': 'sample'} for key in self.keys}

    def run_capture(self, responses, day=29, hour=8, *, now=None, clock=None):
        calls = []
        now = now or datetime(2026, 11, day, hour, tzinfo=capture.KST)

        def get(params):
            key = capture.key_of(params)
            calls.append(key)
            kind = responses.get(key, 'events_returned')
            row = dict(params, fetched_at_kst=now.isoformat(), http_status=200)
            if kind == 'offline':
                return dict(row, http_status=None, error='simulated network unavailable')
            if kind == 'request_error':
                return dict(row, http_status=503, error='simulated service error')
            if kind == 'throttled':
                return dict(row, http_status=429, error='simulated rate limit')
            if kind == 'halted':
                return dict(params, error='simulated cancellation before request')
            events = []
            if kind == 'events_returned':
                events = [dict(routeId=key[0], stationId=key[1], staOrder=key[2],
                               infotm=key[3].replace('-', ''), depatureDate='2026-11-28 10:00:00')]
            return dict(row, payload={'response': {'msgHeader': {'resultCode': 0 if events else 4},
                                                   'msgBody': {'pastArrivalList': events}}})

        with patch.object(capture, 'fetch', get):
            counts = capture.collect(self.path, self.targets,
                                     capture.load_observations(self.keys, include_history=False), now,
                                     clock=clock or (lambda: now))
        return calls, counts

    def test_offline_then_connected_keeps_positive_and_fetches_only_outstanding(self):
        initial, counts = self.run_capture({self.keys[0]: 'offline'})
        self.assertEqual(initial, [self.keys[0]])
        self.assertEqual(counts, {'connection_unavailable': 1})

        # The next run can reach some stops before the connection drops again.
        during, counts = self.run_capture({self.keys[1]: 'offline', self.keys[3]: 'offline'})
        self.assertEqual(set(during), set(self.keys[:5]))
        self.assertEqual(counts, {'events_returned': 3, 'connection_unavailable': 2})
        self.assertEqual(capture.RETRYABLE_EXIT, 75)

        after, counts = self.run_capture({})
        self.assertEqual(set(after), {self.keys[1], self.keys[3], self.keys[5]})
        self.assertEqual(counts, {'events_returned': 3})
        self.assertEqual(self.run_capture({})[0], [])

        rows = list(capture.json_rows(self.path))
        self.assertEqual(sum(r['capture_state'] == 'events_returned' for r in rows), 6)
        self.assertEqual(sum(r['capture_state'] == 'connection_unavailable' for r in rows), 3)

    def test_torn_utf8_checkpoint_retains_complete_rows_and_resumes(self):
        self.run_capture({self.keys[1]: 'offline'})
        with self.path.open('ab') as stream:
            stream.write(b'{"station_name":"\xed\x96')
        before = list(capture.json_rows(self.path))
        calls, _ = self.run_capture({})
        self.assertEqual(set(calls), {self.keys[1], self.keys[5]})
        raw = self.path.read_bytes()
        self.assertTrue(raw.endswith(b'\n'))
        self.assertNotIn(b'\xed\x96', raw)
        self.assertEqual(list(capture.json_rows(self.path))[:len(before)], before)

    def test_code_four_waits_a_day_and_request_error_remains_eligible(self):
        first, second = self.keys[:2]
        outcomes = {first: 'no_records_returned', second: 'request_error'}
        self.run_capture(outcomes)
        self.assertEqual(self.run_capture({})[0], [second])
        self.assertEqual(self.run_capture({first: 'no_records_returned'}, day=30)[0], [first])
        self.assertEqual(self.run_capture({}, day=30)[0], [])

    def test_throttled_request_defers_unstarted_batch_items_without_log_rows(self):
        _, counts = self.run_capture({self.keys[1]: 'throttled', self.keys[2]: 'halted'})
        rows = list(capture.json_rows(self.path))
        self.assertEqual(counts, {'events_returned': 3, 'source_throttled': 1})
        self.assertTrue(all(row.get('fetched_at_kst') for row in rows))
        self.assertNotIn(self.keys[2], {capture.key_of(row) for row in rows})
        self.assertEqual(set(self.run_capture({})[0]), {self.keys[1], self.keys[2], self.keys[5]})

    def test_capture_only_completed_dates_within_public_lookback(self):
        self.assertEqual(self.run_capture({}, hour=7)[0], [])
        tomorrow = (*self.keys[0][:3], '2026-11-29')
        overdue = (*self.keys[0][:3], '2026-11-21')
        self.targets.update({tomorrow: {}, overdue: {}})
        self.assertEqual(set(self.run_capture({})[0]), set(self.keys))

    def test_remaining_batch_is_not_sent_when_service_day_expires_mid_run(self):
        deadline = datetime(2026, 12, 5, 23, 59, tzinfo=capture.KST)
        expired = datetime(2026, 12, 6, tzinfo=capture.KST)
        times = iter([deadline, *([expired] * (len(self.keys) - 1))])
        calls, counts = self.run_capture({}, now=deadline, clock=lambda: next(times))
        self.assertEqual(calls, [self.keys[0]])
        self.assertEqual(counts, {'events_returned': 1})

    def test_interrupted_report_replacement_preserves_old_version(self):
        report = Path(self.directory) / 'report.csv'
        report.write_text('saved', encoding='utf-8')
        with self.assertRaises(KeyboardInterrupt):
            with atomic_text(report, 'utf-8') as stream:
                stream.write('incomplete')
                raise KeyboardInterrupt
        self.assertEqual(report.read_text(encoding='utf-8'), 'saved')
        with atomic_text(report, 'utf-8') as stream:
            stream.write('complete')
        self.assertEqual(report.read_text(encoding='utf-8'), 'complete')

    @unittest.skipUnless(sys.platform == 'win32', 'Windows locking check')
    def test_windows_capture_lock_ignores_concurrent_process(self):
        program = (
            'import sys; from pathlib import Path; import priority_gap_evidence as app\n'
            'app.HERE = Path(sys.argv[1])\n'
            'with app.capture_lock() as locked: print(locked)'
        )
        with patch.object(capture, 'HERE', Path(self.directory)), capture.capture_lock() as locked:
            self.assertTrue(locked)
            competing = subprocess.run([sys.executable, '-B', '-c', program, self.directory],
                                       cwd=Path(__file__).parent, capture_output=True, text=True, check=True)
            self.assertEqual(competing.stdout.strip(), 'False')


if __name__ == '__main__':
    unittest.main()
