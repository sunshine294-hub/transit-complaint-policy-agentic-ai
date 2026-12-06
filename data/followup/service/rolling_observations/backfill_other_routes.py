"""Preserve recent GBIS records at the 320 fixed points selected for ongoing observation."""

import argparse
import sys
from datetime import date

from collect_daily import HERE, TARGET_FILES, read_targets
from collect_gbis import capture
from validate_gbis import ROUTE_NAMES, summarize

sys.path.insert(0, str(HERE.parent / 'manse_all_routes_20261125'))
from collect_slices import existing_records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dates', nargs='+', type=date.fromisoformat)
    args = parser.parse_args()
    days = sorted({day.isoformat() for day in args.dates})
    targets = read_targets(TARGET_FILES['other_routes'])
    ROUTE_NAMES.update({row['route_id']: row['route_name'] for row in targets})
    tasks = {(row['route_id'], row['station_id'], row['stop_sequence'], day): row['station_name']
             for day in days for row in targets}
    path = HERE / 'other_routes' / f'gbis_other_routes_{days[0]}_to_{days[-1]}.jsonl'
    capture(path, tasks, existing_records())
    summarize(path)


if __name__ == '__main__':
    main()
