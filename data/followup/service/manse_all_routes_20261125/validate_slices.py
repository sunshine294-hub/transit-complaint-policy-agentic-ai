"""Check complete or checkpointed Manse-gu captures against the route inventory."""

import argparse
import csv
import sys
from collections import Counter
from datetime import date
from pathlib import Path

from collect_slices import candidates, records, key_of

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'new_public_20261125'))
from validate_gbis import ROUTE_NAMES, data_for_row, summarize


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--scope', choices=('district', 'mobile_delta', 'firstlast', 'all'), required=True)
    parser.add_argument('dates', nargs='*', type=date.fromisoformat)
    parser.add_argument('--progress', action='store_true')
    args = parser.parse_args()
    with (HERE / 'route_station_sequences.csv').open(encoding='utf-8-sig', newline='') as stream:
        ROUTE_NAMES.update({row['route_id']: row['route_name'] for row in csv.DictReader(stream)})

    stops = dict(candidates(args.scope))
    keys = set()
    status = Counter()
    for row in records(args.archive):
        key = key_of(row)
        assert key not in keys, key
        keys.add(key)
        if args.progress:
            events, query_status, _ = data_for_row(row)
            status.update({query_status: 1, 'event_count': len(events)})
    if args.dates:
        days = {day.isoformat() for day in args.dates}
    else:
        days = {key[3] for key in keys}
    expected = {(*stop, day) for stop in stops for day in days}
    assert keys <= expected, (len(keys), len(expected), len(keys - expected))
    if args.progress:
        print('Completed query keys:', len(keys), 'of', len(expected), 'with', dict(status))
        return

    assert keys == expected, (len(keys), len(expected), len(expected - keys))
    summarize(args.archive)


if __name__ == '__main__':
    main()
