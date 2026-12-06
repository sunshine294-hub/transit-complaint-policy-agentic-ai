"""Offline tests. Mocked responses are confined to disposable local directories."""

import contextlib
import io
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from unittest.mock import MagicMock, Mock

import collect_priority as collector


TARGETS = collector.load_targets()
DATES = {key[-1] for key in TARGETS}
KEY = next(key for key in TARGETS if key[-1] == '2026-11-28')


def stamp(day, hm='07:30'):
    return datetime.fromisoformat(f'{day}T{hm}:00+09:00')


def payload(key, code):
    route, stop, order, day = key
    midnight = (datetime.fromisoformat(day) + timedelta(days=1)).date().isoformat()
    events = [dict(routeId=int(route), stationId=int(stop), staOrder=int(order),
                   infotm=int(day.replace('-', '')), depatureDate=f'{midnight} 00:30', vehId='fixture')] if code == 0 else []
    return dict(response=dict(msgHeader={'resultCode': code}, msgBody={'pastArrivalList': events}))


def response(key, target, now, code):
    body = payload(key, code)
    transport = MagicMock()
    transport.return_value.__enter__.return_value.status = 200
    transport.return_value.__enter__.return_value.read.return_value = json.dumps(body).encode()
    return collector.fetch(key, target, now, open_url=transport)


def fault(key, target, now, status_code=None):
    if status_code is None:
        error = URLError('fixture timeout')
    else:
        error = HTTPError(collector.ENDPOINT, status_code, 'fixture rejected', {}, None)
    return collector.fetch(key, target, now, open_url=Mock(side_effect=error))


class HostedCollectorTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(dir=collector.HERE)
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.archive = self.root / 'attempts.jsonl'

    def collect(self, now, request):
        with contextlib.redirect_stdout(io.StringIO()):
            return collector.collect(TARGETS, self.archive, now=lambda: now, request=request, pause=lambda _: None)

    def test_manifest_is_exact(self):
        self.assertEqual(len(TARGETS), 44)
        self.assertEqual(DATES, {'2026-11-28', '2026-11-29', '2026-12-01', '2026-12-05', '2026-12-06', '2026-12-08'})
        changed = self.root / 'substitution.csv'
        changed.write_bytes(collector.MANIFEST.read_bytes().replace(KEY[0].encode(), b'999999999', 1))
        with self.assertRaisesRegex(ValueError, 'approved 44'):
            collector.load_targets(changed)

    def test_window_starts_at_0715_kst_and_includes_seventh_day(self):
        self.assertEqual(collector.decision(KEY, [], stamp('2026-11-29', '07:14')), 'not_yet_eligible')
        in_utc = stamp('2026-11-29', '07:15').astimezone(timezone.utc)
        self.assertEqual(collector.decision(KEY, [], in_utc), 'ready')
        self.assertEqual(collector.decision(KEY, [], stamp('2026-12-05', '23:59')), 'ready')
        self.assertEqual(collector.decision(KEY, [], stamp('2026-12-06', '00:00')), 'expired_unqueried')

    def test_outside_window_does_not_query_or_create_state(self):
        request = Mock()
        self.assertEqual(self.collect(stamp('2026-11-29', '07:14'), request), 0)
        self.assertEqual(self.collect(stamp('2026-12-16', '00:00'), request), 0)
        request.assert_not_called()
        self.assertFalse(self.archive.exists())

    def test_code4_two_attempts_across_different_dates(self):
        request = Mock(side_effect=lambda *args: response(*args, code=4))
        self.collect(stamp('2026-11-29'), request)
        self.assertEqual(request.call_count, 11)
        self.collect(stamp('2026-11-29', '22:20'), request)
        self.assertEqual(request.call_count, 11)
        self.collect(stamp('2026-11-30'), request)
        self.assertEqual(request.call_count, 29)
        self.collect(stamp('2026-12-01'), request)
        self.assertEqual(request.call_count, 36)
        rows, _ = collector.read_archive(self.archive, TARGETS)
        history = collector.grouped_by_key(rows)[KEY]
        self.assertEqual([row['normalized_status'] for row in history], ['no_records_returned'] * 2)
        self.assertEqual(collector.decision(KEY, history, stamp('2026-12-02')), 'code4_retry_exhausted')
        self.assertEqual(collector.decision(KEY, history, stamp('2026-12-06')), 'expired_no_records_returned')

    def test_merged_same_day_code4_records_use_one_retry_day(self):
        history = [response(KEY, TARGETS[KEY], stamp('2026-11-29', time), 4)
                   for time in ('07:30', '12:30')]
        self.assertEqual(collector.decision(KEY, history, stamp('2026-11-29', '18:00')), 'attempted_today')
        self.assertEqual(collector.decision(KEY, history, stamp('2026-11-30')), 'ready')

    def test_valid_success_overrides_errors_and_preserves_midnight(self):
        target = TARGETS[KEY]
        success = response(KEY, target, stamp('2026-11-29'), 0)
        err = fault(KEY, target, stamp('2026-11-30'))
        self.assertEqual(collector.decision(KEY, [success, err], stamp('2026-12-08')), 'events_returned')
        self.assertEqual(collector.decision(KEY, [err], stamp('2026-12-06')), 'expired_request_error')
        returned, = success['payload']['response']['msgBody']['pastArrivalList']
        self.assertEqual(returned['depatureDate'], '2026-11-29 00:30')
        self.assertNotIn('vehId', returned)

    def test_consecutive_failures_checkpoint_and_resume(self):
        request = Mock(side_effect=fault)
        self.assertEqual(self.collect(stamp('2026-11-29'), request), 75)
        self.assertEqual(request.call_count, 3)
        rows, _ = collector.read_archive(self.archive, TARGETS)
        self.assertEqual(len(rows), 3)
        successful = Mock(side_effect=lambda *args: response(*args, code=0))
        self.assertEqual(self.collect(stamp('2026-11-29', '07:45'), successful), 0)
        self.assertEqual(successful.call_count, 8)
        self.assertEqual(self.collect(stamp('2026-11-29', '19:00'), successful), 0)
        self.assertEqual(successful.call_count, 11)
        self.assertEqual(self.collect(stamp('2026-11-30'), successful), 0)
        self.assertEqual(successful.call_count, 18)

    def test_transport_retry_uses_backoff_and_daily_limit(self):
        first = fault(KEY, TARGETS[KEY], stamp('2026-11-29'))
        second = fault(KEY, TARGETS[KEY], stamp('2026-11-29', '08:00'))
        self.assertEqual(collector.decision(KEY, [first], stamp('2026-11-29', '07:59')), 'transport_backoff')
        self.assertEqual(collector.decision(KEY, [first], stamp('2026-11-29', '08:00')), 'ready')
        self.assertEqual(collector.decision(KEY, [first, second], stamp('2026-11-29', '10:30')), 'transport_retry_exhausted_today')

    def test_access_or_rate_status_pauses_immediately(self):
        request = Mock(side_effect=lambda *args: fault(*args, status_code=429))
        self.assertEqual(self.collect(stamp('2026-11-29'), request), 75)
        self.assertEqual(request.call_count, 1)
        self.assertEqual(self.collect(stamp('2026-11-29', '13:00'), request), 0)
        self.assertEqual(request.call_count, 1)
        rows, _ = collector.read_archive(self.archive, TARGETS)
        self.assertEqual(rows[0]['http_status'], 429)

    def test_torn_line_is_trimmed_before_next_real_attempt(self):
        collector.append_record(self.archive, response(KEY, TARGETS[KEY], stamp('2026-11-29'), 0))
        with self.archive.open('ab') as source:
            source.write(b'{"unfinished":"\xe3')
        self.collect(stamp('2026-11-29'), lambda *args: response(*args, code=0))
        rows, complete_bytes = collector.read_archive(self.archive, TARGETS)
        self.assertEqual(len(rows), 11)
        self.assertEqual(self.archive.stat().st_size, complete_bytes)

    def test_torn_line_is_also_repaired_when_no_queries_are_due(self):
        self.collect(stamp('2026-11-29'), lambda *args: response(*args, code=0))
        previous = self.archive.read_bytes()
        with self.archive.open('ab') as source:
            source.write(b'{"unfinished":"\xe3')
        request = Mock()
        self.assertEqual(self.collect(stamp('2026-11-29', '18:00'), request), 0)
        request.assert_not_called()
        self.assertEqual(previous, self.archive.read_bytes())

    def test_archive_merge_preserves_input_and_prefers_success(self):
        first = response(KEY, TARGETS[KEY], stamp('2026-11-29'), 0)
        second = fault(KEY, TARGETS[KEY], stamp('2026-11-30'))
        collector.append_record(self.archive, first)
        cloud = self.root / 'cloud.jsonl'
        collector.append_record(cloud, second)
        collector.append_record(cloud, first)
        inputs = self.archive.read_bytes(), cloud.read_bytes()
        output = self.root / 'merged.jsonl'
        with contextlib.redirect_stdout(io.StringIO()):
            collector.merge([cloud, self.archive], output, TARGETS)
        self.assertEqual(inputs, (self.archive.read_bytes(), cloud.read_bytes()))
        records, _ = collector.read_archive(output, TARGETS)
        self.assertEqual(records, [first, second])
        with self.assertRaisesRegex(ValueError, 'new path'):
            collector.merge([cloud, self.archive], self.archive, TARGETS)

    def test_merge_reports_unattempted_legacy_markers_and_rejects_other_invalid_rows(self):
        marker = dict(zip(collector.KEYS, KEY), error=collector.LEGACY_HALTED)
        collector.append_record(self.archive, marker)
        collector.append_record(self.archive, response(KEY, TARGETS[KEY], stamp('2026-11-29'), 0))
        output = self.root / 'merged.jsonl'
        with contextlib.redirect_stdout(io.StringIO()) as report:
            collector.merge([self.archive], output, TARGETS)
        self.assertIn('Excluded 1 legacy pause markers', report.getvalue())
        self.assertEqual(len(collector.read_archive(output, TARGETS)[0]), 1)
        collector.append_record(self.archive, dict(marker, error='Unknown error without timestamp'))
        with self.assertRaisesRegex(ValueError, 'retrieval timestamp'):
            collector.merge([self.archive], self.root / 'must-not-exist.jsonl', TARGETS)


if __name__ == '__main__':
    unittest.main()
