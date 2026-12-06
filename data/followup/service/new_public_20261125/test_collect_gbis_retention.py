"""An HTTP-200 application error must not become a permanent cached success."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import collect_gbis as c


class Retention(unittest.TestCase):
    def row(self, station, code):
        return dict(routeId='r', stationId=station, staOrder='1', sDay='2026-11-29',
                    payload={'response': {'msgHeader': {'resultCode': code}}})

    def exercise(self, checkpoint):
        good, bad = self.row('empty', 4), self.row('retry', 5)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'capture.jsonl'
            source = path.with_suffix('.partial.jsonl') if checkpoint else path
            source.write_text(''.join(json.dumps(r) + '\n' for r in (good, bad)), encoding='utf-8')
            tasks = {c.key_of(r): 'test' for r in (good, bad)}
            def fetch(params):
                return {**params, 'payload': {'response': {'msgHeader': {'resultCode': 0}}}}
            with patch.object(c, 'fetch', side_effect=fetch) as mocked:
                c.capture(path, tasks, {})
            self.assertEqual(mocked.call_count, 1)
            self.assertEqual(mocked.call_args.args[0]['stationId'], 'retry')
            rows = list(c.records(path))
            self.assertEqual(len(rows), 2)
            self.assertTrue(all(c.successful(r) for r in rows))
            self.assertEqual(rows[0]['payload']['response']['msgHeader']['resultCode'], 4)

    def test_daily_archive(self):
        self.exercise(False)

    def test_partial_checkpoint(self):
        self.exercise(True)


if __name__ == '__main__':
    unittest.main()
