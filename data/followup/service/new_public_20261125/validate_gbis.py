"""Validate GBIS payload scope and render event and request inventory CSVs."""

import argparse
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

from collect_gbis import HERE, H404, key_of, records
from collect_manse import BASE_SAMPLE

ROUTE_NAMES = {H404: 'H404', '200000008': '400', '233000377': '400A', '233000444': 'H404-1',
               '241244011': '20-3', '241244012': '20-4'}
ROUTE_NAMES.update({row['route_id']: row['route_name'] for row in records(BASE_SAMPLE)})
EVENT_FIELDS = ('infotm', 'routeId', 'vehId', 'routeSeq', 'runSeq', 'staOrder', 'stationId',
                'arrivalDate', 'depatureDate', 'RArrivalDate', 'density')
EVENT_HEADER = ('service_date', 'route_name', 'station_name', *EVENT_FIELDS)
COVERAGE_HEADER = ('service_date', 'route_id', 'route_name', 'station_id', 'station_name',
                   'stop_sequence', 'status', 'event_count', 'arrival_count', 'departure_count',
                   'result_code', 'query_time_kst', 'http_status', 'fetched_at_kst',
                   'source_archive', 'source_format', 'url', 'error')


def data_for_row(row):
    if row.get('error'):
        return [], 'request_error', {}
    response = row['payload']['response']
    header = response['msgHeader']
    events = (response.get('msgBody') or {}).get('pastArrivalList') or []
    if isinstance(events, dict):
        events = [events]
    result = header['resultCode']
    if result != 0:
        assert not events, (row['url'], result)
        return [], 'no_records_returned' if result == 4 else 'other_source_status', header
    route_id, station_id, sequence, service_date = key_of(row)
    for event in events:
        actual = tuple(str(event[field]) for field in ('routeId', 'stationId', 'staOrder', 'infotm'))
        assert actual == (route_id, station_id, sequence, service_date.replace('-', '')), (actual, row['url'])
    return events, 'events_returned' if events else 'no_records_returned', header


def normalize(value):
    return '' if value is None else str(value)


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.reader(stream)


def summarize(path):
    totals = Counter()
    groups = {}
    seen = set()
    outputs = {'events': path.with_suffix('.csv'),
               'coverage': path.with_name(path.stem + '_coverage.csv')}
    expected = {name: [] for name in outputs}
    for row in records(path):
        route_id, station_id, order, day = key_of(row)
        key = (route_id, station_id, order, day)
        assert key not in seen, key
        seen.add(key)
        route_name = ROUTE_NAMES[route_id]
        common = dict(service_date=day, route_name=route_name, station_name=row['station_name'])
        events, status, header = data_for_row(row)
        # Arrival and departure may be blank at the two terminals.
        counts = {'event_count': len(events), 'arrival_count': sum(bool(x.get('arrivalDate')) for x in events),
                  'departure_count': sum(bool(x.get('depatureDate')) for x in events)}
        expected['events'].extend(dict(common, **{field: event.get(field) for field in EVENT_FIELDS})
                                  for event in events)
        expected['coverage'].append(dict(common, route_id=route_id, station_id=station_id,
                                         stop_sequence=order, status=status, **counts,
                                         result_code=header.get('resultCode'), query_time_kst=header.get('queryTime'),
                                         **{key: row.get(key) for key in
                                            ('http_status', 'fetched_at_kst', 'source_archive', 'source_format',
                                             'url', 'error')}))
        delta = Counter(queries=1, **counts, **{status: 1})
        delta['reused_queries' if row.get('source_archive') else 'new_queries'] += 1
        if row.get('source_format') == 'selected_fields':
            delta['archive_selected_field_queries'] += 1
        totals.update(delta)
        route_summary = groups.setdefault(day, {}).setdefault(
            route_id, {'route_name': route_name, 'counts': Counter()},
        )
        route_summary['counts'].update(delta)
    for name, header in (('events', EVENT_HEADER), ('coverage', COVERAGE_HEADER)):
        output = outputs[name]
        with output.open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.DictWriter(stream, header)
            writer.writeheader()
            writer.writerows(expected[name])
        actual = read_csv(output)
        assert tuple(next(actual)) == header
        assert list(actual) == [[normalize(row[field]) for field in header] for row in expected[name]], output
    sha = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (path, *outputs.values())}
    report = {'overall': totals, 'by_date_route_id': groups, 'sha256': sha}
    path.with_name(path.stem + '_validation.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8',
    )
    print(path.name, dict(totals), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives', nargs='*', type=Path)
    args = parser.parse_args()
    paths = args.archives or sorted(p for p in HERE.glob('gbis_*.jsonl') if '.partial.' not in p.name)
    for path in paths:
        summarize(path)


if __name__ == '__main__':
    main()
