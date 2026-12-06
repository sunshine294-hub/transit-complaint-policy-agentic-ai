"""Serialized non-field refresh with independent evaluation and user-data preservation.

The December 7 task calls this entry point; --restart-server uses the existing
workspace-identity-checked launcher after validation.
"""
import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import urllib.request
from collections import Counter
from datetime import date, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DB = ROOT / 'dashboard/service/transit.sqlite'
VALIDATION = ROOT / 'data/transit/limits_validation_20261202'
REFERENCE_TABLES = {'metadata', 'sources', 'routes', 'stops', 'route_stops',
                    'route_stop_access', 'scheduled_departures', 'observations',
                    'observation_coverage', 'demand_aggregates', 'sqlite_sequence',
                    'live_snapshots', 'prediction_log'}


def digest_rows(connection):
    tables = [r[0] for r in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    output = {}
    for table in tables:
        if table in REFERENCE_TABLES:
            continue
        quoted = '"' + table.replace('"', '""') + '"'
        output[table] = sorted(hashlib.sha256(json.dumps(list(row), ensure_ascii=False,
                                default=str).encode()).hexdigest()
                               for row in connection.execute('SELECT * FROM ' + quoted))
    return output


def command_steps(args):
    through = args.through.isoformat()
    steps = [('collect', [sys.executable, '-B', '-X', 'utf8', 'vulnerability_map/refresh_service_days.py',
                           '--collect-only', '--end-date', through])]
    if args.future_evaluation:
        steps.append(('independent_future', [sys.executable, '-B', '-X', 'utf8',
                        str(VALIDATION / 'run_validation.py'), '--future']))
    steps.extend([
        ('rebuild', [sys.executable, '-B', '-X', 'utf8', 'vulnerability_map/refresh_service_days.py',
                      '--no-collect', '--with-accessibility', '--accessibility-shards', str(args.shards),
                      '--end-date', through]),
        ('standard_validation', [sys.executable, '-B', '-X', 'utf8', str(HERE/'run_standard_validation.py'),
                                 '--output', 'data/transit/limits_execution_20261202/gtfs_actual/final_' + datetime.now().strftime('%Y%m%dT%H%M%S')]),
        ('stability', [sys.executable, '-B', '-X', 'utf8', str(VALIDATION / 'run_validation.py'), '--stability-only']),
        ('accessibility_audit', ['node', '--no-warnings', 'dashboard/service/audit-accessibility-sensitivity.cjs']),
        ('accessibility_extended', ['node', '--no-warnings', 'dashboard/service/audit-accessibility-sensitivity.cjs',
                                    '--window-minutes', '60', '--output',
                                    'vulnerability_map/output/accessibility_sensitivity_extended.json']),
    ])
    if args.restart_server:
        steps.append(('server_refresh', ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass',
                                        '-File', str(ROOT/'start-manse.ps1'), '-Restart']))
    return steps


def require_coverage(report, required_dates):
    days = {d['date']: d for d in report['days']}
    missing = [day for day in required_dates if not days.get(day, {}).get('allQueriesSuccessful')]
    if missing:
        raise RuntimeError('Required observation dates have incomplete request coverage: ' + ', '.join(missing))


def require_user_rows(before, after):
    lost = {table: sum((Counter(rows) - Counter(after.get(table, []))).values()) for table, rows in before.items()}
    if any(lost.values()):
        raise RuntimeError('Existing user/reference rows changed: ' + json.dumps(lost))


def require_server_health(health, expected_version):
    workspace = hashlib.sha256(str(ROOT.resolve()).lower().encode('utf-8')).hexdigest()[:20]
    if (health.get('status') != 'ok' or health.get('serviceId') != 'manse-mobility'
            or health.get('workspaceFingerprint') != workspace
            or health.get('restartRequired') is not False
            or not health.get('runningCodeHash')
            or health.get('runningCodeHash') != health.get('diskCodeHash')
            or health.get('database', {}).get('datasetVersion') != expected_version
            or health.get('database', {}).get('ready') is not True):
        raise RuntimeError('Restarted project server failed health/code/dataset verification')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--through', type=date.fromisoformat, default=date(2026, 12, 6))
    parser.add_argument('--future-evaluation', action='store_true')
    parser.add_argument('--shards', type=int, choices=range(1, 9), default=4)
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--skip-collection', action='store_true', help='Reuse already collected input dates')
    parser.add_argument('--restart-server', action='store_true', help='Refresh only the identified project server after validation')
    args = parser.parse_args(argv)
    steps = command_steps(args)
    if args.skip_collection:
        steps = [s for s in steps if s[0] != 'collect']
    if args.dry_run:
        print(json.dumps({'steps': steps, 'scope': 'No writes, collection, rebuild or server restart'}, ensure_ascii=False, indent=2))
        return 0
    if args.through >= date.today():
        parser.error('Only completed service dates may be refreshed')
    if args.future_evaluation and args.through < date(2026, 12, 6):
        parser.error('Frozen weekend evaluation needs both December 5 and December 6')
    import msvcrt
    lock_path = ROOT / 'tmp/limits-maintenance.lock'
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open('a+b') as lock:
        if not lock.tell():
            lock.write(b'0'); lock.flush()
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as error:
            raise RuntimeError('Another limits refresh owns the maintenance lock') from error
        run_dir = HERE / ('run_' + datetime.now().strftime('%Y%m%dT%H%M%S'))
        run_dir.mkdir(exist_ok=False)
        ledger = {'startedAt': datetime.now().astimezone().isoformat(), 'status': 'running',
                  'through': args.through.isoformat(), 'futureEvaluation': args.future_evaluation,
                  'steps': [], 'serverRestarted': False}
        def save():
            (run_dir / 'manifest.json').write_text(json.dumps(ledger, ensure_ascii=False, indent=2), encoding='utf-8')
        try:
            with sqlite3.connect(DB) as db:
                before = digest_rows(db)
                backup_path = ROOT / 'tmp' / (run_dir.name + '_transit.sqlite')
                with sqlite3.connect(backup_path) as backup:
                    db.backup(backup)
            ledger.update(userTablesBefore={t: len(v) for t, v in before.items()}, backup=str(backup_path.relative_to(ROOT)))
            (run_dir / 'user_rows_before.json').write_text(json.dumps(before), encoding='utf-8')
            save()
            for name, command in steps:
                if name == 'server_refresh':
                    with sqlite3.connect(DB) as db:
                        require_user_rows(before, digest_rows(db))
                    ledger['userRowsVerifiedBeforeServerRefresh'] = True
                    save()
                if name == 'rebuild':
                    coverage = json.loads((ROOT/'vulnerability_map/output/service_observation_coverage.json').read_text(encoding='utf-8'))
                    wanted = ['2026-12-05', '2026-12-06'] if args.future_evaluation else [args.through.isoformat()]
                    require_coverage(coverage, wanted)
                print(name, flush=True)
                stage = {'name': name, 'command': command, 'startedAt': datetime.now().astimezone().isoformat()}
                ledger['steps'].append(stage); save()
                with (run_dir / (name + '.log')).open('w', encoding='utf-8') as stream:
                    result = subprocess.run(command, cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT,
                                            env=dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8'))
                stage['returnCode'] = result.returncode
                if result.returncode:
                    raise RuntimeError(name + ' failed; see stage log')
                if name == 'collect':
                    coverage = json.loads((ROOT/'vulnerability_map/output/service_observation_coverage.json').read_text(encoding='utf-8'))
                    wanted = ['2026-12-05', '2026-12-06'] if args.future_evaluation else [args.through.isoformat()]
                    require_coverage(coverage, wanted)
                if name == 'independent_future':
                    evaluation = json.loads((VALIDATION/'temporal_future.json').read_text(encoding='utf-8'))
                    if evaluation.get('status') != 'complete':
                        raise RuntimeError('Independent future evaluation is not complete; do not refit')
                if name == 'server_refresh':
                    with urllib.request.urlopen('http://127.0.0.1:8765/api/health', timeout=30) as response:
                        health = json.load(response)
                    with sqlite3.connect(DB) as db:
                        expected_version = db.execute("SELECT value FROM metadata WHERE key='version'").fetchone()[0]
                    require_server_health(health, expected_version)
                    stage['verifiedHealth'] = {key: health[key] for key in ('status', 'pid', 'instanceId', 'startedAt', 'runningCodeHash')}
                stage['status'] = 'passed'; save()
                if name == 'server_refresh':
                    ledger['serverRestarted'] = True
            with sqlite3.connect(DB) as db:
                after = digest_rows(db)
            require_user_rows(before, after)
            ledger.update(status='complete', userTablesAfter={t:len(v) for t,v in after.items()}, userRowsPreserved=True)
            return 0
        except Exception as error:
            ledger.update(status='failed', error=str(error))
            raise
        finally:
            ledger['finishedAt'] = datetime.now().astimezone().isoformat(); save()
            lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


if __name__ == '__main__':
    raise SystemExit(main())
