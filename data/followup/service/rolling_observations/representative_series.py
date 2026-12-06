"""Build a 28-day comparison on the original 155 Manse-gu representative stops."""

import csv
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from gbis_records import observation_key, response_parts, service_timestamp

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / 'new_public_20261125'
DATA = HERE.parents[2]
BASELINE_ARCHIVE = PUBLIC / 'gbis_manse_samples_2026-11-08_to_2026-11-24.jsonl'
BASELINE = BASELINE_ARCHIVE.with_name(f'{BASELINE_ARCHIVE.stem}_coverage.csv')
FIRST_DAY = date(2026, 11, 8)
LAST_BASELINE_DAY = date(2026, 11, 24)
LAST_DAY = date(2026, 12, 5)
SCOPE = 'representative_routes'
KEY_FIELDS = ('route_id', 'station_id', 'stop_sequence')
LABEL_FIELDS = ('route_name', 'station_name')

sys.path.insert(0, str(PUBLIC))
from collect_gbis import key_of, records


def load_baseline():
    days = {}
    with BASELINE.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            day = date.fromisoformat(row['service_date'])
            key = tuple(row[field] for field in KEY_FIELDS)
            observations = days.setdefault(day, {})
            if key in observations:
                raise ValueError(f'Duplicate baseline key: {day} {key}')
            observations[key] = row
    expected_days = {FIRST_DAY + timedelta(days=offset)
                     for offset in range((LAST_BASELINE_DAY - FIRST_DAY).days + 1)}
    if set(days) != expected_days:
        raise ValueError('Unexpected baseline dates')
    targets = days[FIRST_DAY]
    if len(targets) != 155 or len({key[0] for key in targets}) != 155:
        raise ValueError('Expected one original representative point for each of 155 routes')
    if any(set(observations) != set(targets) for observations in days.values()):
        raise ValueError('Representative stop keys changed within the baseline')
    return days, targets


def read_representative_targets():
    _, targets = load_baseline()
    return [{field: targets[key][field] for field in (*KEY_FIELDS, *LABEL_FIELDS)}
            for key in sorted(targets)]


def observations_for_day(day, base, targets):
    if day in base:
        return base[day]
    path = HERE / 'daily' / SCOPE / f'{day.isoformat()}.jsonl'
    result = {}
    if not path.exists():
        return result
    for row in records(path):
        *parts, saved_day = key_of(row)
        key = tuple(parts)
        if key in result or key not in targets or saved_day != day.isoformat():
            raise ValueError(f'Unexpected daily record: {day} {key}')
        status, code, events, _ = response_parts(row)
        keyed_departures, unkeyed_departures = set(), 0
        for event in events:
            departure = service_timestamp(event.get('depatureDate'), day)
            if departure is None:
                continue
            identity = observation_key(event)
            if identity is None:
                unkeyed_departures += 1
            else:
                keyed_departures.add((*identity, departure))
        result[key] = {'status': status, 'event_count': len(events),
                       'departure_count': len(keyed_departures) + unkeyed_departures,
                       'result_code': code, 'source_archive': path.relative_to(DATA).as_posix()}
    return result


def main():
    base, targets = load_baseline()
    fields = ('service_date', *KEY_FIELDS, *LABEL_FIELDS, 'status', 'event_count',
              'departure_count', 'result_code', 'evidence_period', 'source_archive')
    output = HERE / 'representative_route_28day_coverage.csv'
    temporary = output.with_suffix('.writing')
    counts = Counter()
    with temporary.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fields)
        writer.writeheader()
        for offset in range((LAST_DAY - FIRST_DAY).days + 1):
            day = FIRST_DAY + timedelta(days=offset)
            day_rows = observations_for_day(day, base, targets)
            for key in sorted(targets):
                record = day_rows.get(key, {'status': 'not_collected'})
                status = record['status']
                evidence = 'baseline' if day in base else 'daily_archive'
                source = record.get('source_archive') or (BASELINE_ARCHIVE.relative_to(DATA).as_posix()
                                                          if day in base else '')
                counts[(evidence, status)] += 1
                writer.writerow({**{field: targets[key][field] for field in (*KEY_FIELDS, *LABEL_FIELDS)},
                                 'service_date': day, 'status': status, 'evidence_period': evidence,
                                 'event_count': record.get('event_count') if status == 'events_returned' else '',
                                 'departure_count': record.get('departure_count') if status == 'events_returned' else '',
                                 'result_code': record.get('result_code', ''), 'source_archive': source})
    temporary.replace(output)
    print(f'Representative routes: {sum(counts.values())} point-days; {dict(counts)}')


if __name__ == '__main__':
    main()
