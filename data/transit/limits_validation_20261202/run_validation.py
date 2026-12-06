"""Isolated read-only validation; never invokes collectors or production rebuilds."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PROTECTED = ('service.js','data.js','route_shapes.json','route_kpi.json','segment_runtimes.csv')


def snapshot_output():
    return {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (ROOT/'vulnerability_map/output').glob('*') if p.is_file()}


def snapshot_archives(mode):
    protocol=json.loads((HERE/'future_protocol.json').read_text(encoding='utf-8'))
    files={}
    history=ROOT/'data/followup/service/manse_all_routes_20261125'
    for path in sorted(history.glob('*.csv')):
        match=re.fullmatch(r'gbis_(?:district|mobile_delta)_(\d{4}-\d{2}-\d{2})(?:_coverage)?\.csv',path.name)
        if not match:
            continue
        day=match.group(1)
        if mode=='future' and not (day < protocol['training_before_exclusive'] or day in protocol['test_dates']):
            continue
        if mode=='temporal_current' and day > '2026-11-27':
            continue
        files[str(path.relative_to(ROOT))]={'bytes':path.stat().st_size,
                                          'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
    return files


def run(name, arguments):
    log = HERE / (name + '.log')
    env = dict(os.environ, PYTHONUTF8='1', PYTHONDONTWRITEBYTECODE='1')
    with log.open('w', encoding='utf-8') as stream:
        process = subprocess.run([sys.executable, '-B', *arguments], cwd=ROOT,
                                 stdout=stream, stderr=subprocess.STDOUT, env=env)
    if process.returncode:
        raise RuntimeError(f'{name} failed ({process.returncode}); see {log}')
    print(name + ': complete', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--current', action='store_true',
                        help='Re-evaluate existing historical folds and all four stability windows')
    parser.add_argument('--temporal-current', action='store_true',
                        help='Re-evaluate existing historical folds only')
    parser.add_argument('--future',action='store_true',help='Explicit alias for the default frozen future evaluation')
    parser.add_argument('--stability-only',action='store_true',help='Evaluate all four stability windows without holdout refit')
    args = parser.parse_args()
    if sum([args.current,args.temporal_current,args.future,args.stability_only])>1:
        parser.error('Select only one validation mode')
    mode=('current' if args.current else 'temporal_current' if args.temporal_current
          else 'stability_only' if args.stability_only else 'future')
    before = snapshot_output()
    raw_before=snapshot_archives(mode)
    started = datetime.now(timezone.utc).isoformat()
    if args.current or args.temporal_current or args.stability_only:
        if not args.stability_only:
            run('temporal_current', ['vulnerability_map/verify_temporal_holdout.py',
                                '--output', str(HERE/'temporal_current.json')])
        for window in (('all', 'commute_07_09', 'daytime_11_14', 'evening_17_20') if args.current or args.stability_only else ()):
            run('stability_'+window, ['vulnerability_map/verify_service_stability.py',
                                    '--window', window, '--output', str(HERE/('stability_'+window+'.json'))])
    else:
        run('temporal_future', ['vulnerability_map/verify_temporal_holdout.py',
                               '--protocol', str(HERE/'future_protocol.json'),
                               '--output', str(HERE/'temporal_future.json')])
    after = snapshot_output()
    raw_after=snapshot_archives(mode)
    protected_before={k:v for k,v in before.items() if Path(k).name in PROTECTED}
    protected_after={k:v for k,v in after.items() if Path(k).name in PROTECTED}
    changes=[k for k in before.keys() | after.keys() if before.get(k)!=after.get(k)]
    preservation = {'started_at': started, 'completed_at': datetime.now(timezone.utc).isoformat(),
                    'mode': mode,
                    'production_top_level_files_before': before,
                    'production_top_level_files_after': after,
                    'production_top_level_files_unchanged': before == after,
                    'protected_evaluation_inputs_unchanged':protected_before==protected_after,
                    'raw_evaluation_archives_unchanged':raw_before==raw_after,
                    'changed_other_output_files':changes,
                    'note': 'Read-only verifier runner. Concurrent collection may change status/run outputs; only protected evaluation inputs trigger failure. Raw-input hashes are a separate dated manifest.'}
    (HERE/('preservation_'+mode+'.json')).write_text(
        json.dumps(preservation, ensure_ascii=False, indent=2), encoding='utf-8')
    (HERE/('raw_inputs_'+mode+'.json')).write_text(
        json.dumps({'mode':mode,'before':raw_before,'after':raw_after,'unchanged':raw_before==raw_after},indent=2),encoding='utf-8')
    if protected_before != protected_after:
        raise RuntimeError('Protected evaluation input changed during validation; inspect preservation record')
    if raw_before != raw_after:
        raise RuntimeError('Raw evaluation archives changed during validation; retry after collection finishes')


if __name__ == '__main__':
    main()
