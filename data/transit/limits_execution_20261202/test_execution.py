import argparse
import sqlite3
import unittest
import run_refresh as runner


class ExecutionChecks(unittest.TestCase):
    def test_server_complete_requires_real_healthy_project_and_dataset(self):
        workspace = runner.hashlib.sha256(str(runner.ROOT.resolve()).lower().encode('utf-8')).hexdigest()[:20]
        healthy = {'status': 'ok', 'serviceId': 'manse-mobility', 'workspaceFingerprint': workspace,
                   'restartRequired': False, 'runningCodeHash': 'current', 'diskCodeHash': 'current',
                   'database': {'datasetVersion': 'dataset', 'ready': True}}
        runner.require_server_health(healthy, 'dataset')
        for changes in ({'status': 'degraded'}, {'workspaceFingerprint': 'another-project'},
                        {'diskCodeHash': 'changed'}, {'restartRequired': True},
                        {'database': {'datasetVersion': 'stale', 'ready': True}}):
            with self.assertRaises(RuntimeError):
                runner.require_server_health(dict(healthy, **changes), 'dataset')

    def test_preservation_rejects_lost_duplicate_rows(self):
        with self.assertRaises(RuntimeError):
            runner.require_user_rows({'reviews': ['same', 'same']}, {'reviews': ['same']})
        runner.require_user_rows({'reviews': ['original']}, {'reviews': ['original', 'new']})

    def test_missing_or_failed_coverage_stops_rebuild(self):
        with self.assertRaisesRegex(RuntimeError, '2026-12-06'):
            runner.require_coverage({'days': [{'date': '2026-12-05', 'allQueriesSuccessful': True}]}, ['2026-12-05', '2026-12-06'])
        with self.assertRaises(RuntimeError):
            runner.require_coverage({'days': [{'date': '2026-12-06', 'allQueriesSuccessful': False}]}, ['2026-12-06'])
        runner.require_coverage({'days': [{'date': '2026-12-06', 'allQueriesSuccessful': True}]}, ['2026-12-06'])

    def test_independent_test_precedes_refit_and_server_follows_audit(self):
        args = argparse.Namespace(through=runner.date(2026, 12, 6), future_evaluation=True, shards=4, restart_server=True)
        names = [name for name, _ in runner.command_steps(args)]
        self.assertLess(names.index('collect'), names.index('independent_future'))
        self.assertLess(names.index('independent_future'), names.index('rebuild'))
        self.assertLess(names.index('accessibility_extended'), names.index('server_refresh'))

    def test_user_and_new_license_tables_are_preserved(self):
        db = sqlite3.connect(':memory:')
        for table in ('reviews', 'scenario_runs', 'route_license_profiles', 'observations', 'live_snapshots'):
            db.execute('CREATE TABLE '+table+' (id TEXT)')
            db.execute('INSERT INTO '+table+' VALUES (?)', ('original',))
        saved = runner.digest_rows(db)
        self.assertEqual(set(saved), {'reviews', 'scenario_runs', 'route_license_profiles'})
        original = saved['reviews'][:]
        db.execute("UPDATE reviews SET id='changed'")
        self.assertNotEqual(original, runner.digest_rows(db)['reviews'])
        db.close()


if __name__ == '__main__':
    unittest.main()
