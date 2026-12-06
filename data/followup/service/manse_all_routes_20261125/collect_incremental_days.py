"""Resume selected daily slices without loading unrelated multi-day payloads.

Uses the existing bounded public collector (six workers, retry/backoff and
authorization/rate-limit stop). Existing successful daily rows are retained.
"""
import argparse
from datetime import date, datetime, timedelta

from collect_slices import HERE, candidates, capture


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scope', choices=('district', 'mobile_delta'), required=True)
    parser.add_argument('dates', nargs='+', type=date.fromisoformat)
    args = parser.parse_args()
    today = datetime.now().date()
    last = today - timedelta(days=2 if datetime.now().hour < 7 else 1)
    days = sorted(set(args.dates))
    if any(not today - timedelta(days=16) <= d <= last for d in days):
        parser.error('Dates must be completed service days inside the public retry window.')
    stops = dict(candidates(args.scope))
    for day in days:
        label = day.isoformat()
        capture(HERE / f'gbis_{args.scope}_{label}.jsonl',
                {(*key, label): name for key, name in stops.items()}, {})


if __name__ == '__main__':
    main()
