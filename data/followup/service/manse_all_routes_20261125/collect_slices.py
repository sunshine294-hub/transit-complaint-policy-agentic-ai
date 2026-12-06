"""Collect one GBIS coverage slice while retaining existing same-key records."""

import argparse
import csv
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREVIOUS = HERE.parent / 'new_public_20261125'
MOBILE_STOPS = HERE.parent / 'manse_route_registry_20261125' / 'manse_route_stations.csv'
sys.path.insert(0, str(PREVIOUS))
from collect_gbis import DATA, capture, key_of, records


def candidates(scope):
    if scope == 'mobile_delta':
        archived_keys = {key for key, _ in candidates('district')}
        with MOBILE_STOPS.open(encoding='utf-8-sig', newline='') as stream:
            for row in csv.DictReader(stream):
                key = row['route_id'], row['stationId'], row['stationSeq']
                if row['mansegu_candidate_stop'] == '1' and key not in archived_keys:
                    yield key, row['stationName']
        return
    with (HERE / 'route_station_sequences.csv').open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            if scope == 'district' and row['in_manse'] != '1':
                continue
            if scope == 'firstlast' and not row['endpoint_kind']:
                continue
            yield (row['route_id'], row['station_id'], row['stop_sequence']), row['station_name']


def existing_records():
    archive = {}
    for label in ('manse_samples', 'connections', 'h404'):
        for path in sorted(PREVIOUS.glob(f'gbis_{label}_*.jsonl')):
            for row in records(path):
                if not row.get('error') and row.get('payload', {}).get('response', {}).get('msgHeader', {}).get('resultCode') in (0, 4):
                    archive[key_of(row)] = dict(row, source_archive=row.get('source_archive') or path.relative_to(DATA).as_posix())
    for path in sorted(HERE.glob('gbis_*.jsonl')):
        if '.partial.' in path.name:
            continue
        for row in records(path):
            if not row.get('error') and row.get('payload', {}).get('response', {}).get('msgHeader', {}).get('resultCode') in (0, 4):
                archive[key_of(row)] = dict(row, source_archive=row.get('source_archive') or path.relative_to(DATA).as_posix())
    return archive


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scope', choices=('district', 'mobile_delta', 'firstlast', 'all'), required=True)
    parser.add_argument('dates', nargs='+', type=date.fromisoformat)
    args = parser.parse_args()
    days = sorted({day.isoformat() for day in args.dates})
    stops = dict(candidates(args.scope))
    archive = existing_records()
    tasks = {(*key, day): name for day in days for key, name in stops.items()}
    label = days[0] if len(days) == 1 else f'{days[0]}_to_{days[-1]}'
    print(f'{args.scope}: {len(stops)} route-stop sequences and {len(days)} dates', flush=True)
    capture(HERE / f'gbis_{args.scope}_{label}.jsonl', tasks, archive)


if __name__ == '__main__':
    main()
