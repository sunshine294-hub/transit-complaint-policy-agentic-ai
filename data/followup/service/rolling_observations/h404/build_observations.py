"""Verify and analyze the rolling H404 past-arrival sample using local JSONL files."""

import argparse
import csv
import hashlib
import io
import json
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from gbis_records import observation_key as run_key, response_parts, service_timestamp, timestamp  # noqa: E402

SERVICE = HERE.parents[1]
DATA = SERVICE.parents[1]
ROUTE_ID = '233000378'
TARGET_ORDERS = {1: '233000297', 28: '233000614', 62: '201000545', 95: '233000615', 123: '233002291'}
ARCHIVE_PREFIX = SERVICE / 'new_public_20261125' / 'gbis_h404_2026-11-08_to_2026-11-24'
REGISTRY = SERVICE / 'manse_route_registry_20261125' / 'manse_route_stations.csv'
PUBLISHED_TIMETABLE = SERVICE / 'manse_public_schedules_20261125' / 'h404_published_terminal_departures_20261101.csv'
BASELINE = HERE / 'baseline_2026-11-08_to_2026-11-24.jsonl'
START = date(2026, 11, 8)
END = date(2026, 11, 24)
GBIS_FIELDS = ('infotm', 'routeId', 'vehId', 'routeSeq', 'runSeq', 'staOrder', 'stationId',
               'arrivalDate', 'depatureDate', 'RArrivalDate', 'density')
DIRECTIONS = ('outbound', 'inbound')
PRIORITY = {'request_error': 0, 'invalid_response': 1, 'other_source_status': 2,
            'no_records_returned': 3, 'events_returned': 4}
TARGET_FIELDS = ('route_id', 'station_id', 'stop_sequence', 'station_name', 'direction')
AVAILABILITY_FIELDS = ('service_date', *TARGET_FIELDS, 'status', 'attempt_count', 'http_status',
                       'result_code', 'event_count', 'departure_count', 'invalid_departures',
                       'duplicate_departures', 'first_departure', 'last_departure', 'max_gap_minutes',
                       'query_time', 'source_file', 'source_archive')
DEPARTURE_FIELDS = ('service_date', *TARGET_FIELDS, 'departure_time_kst', 'gap_from_previous_minutes',
                    'vehicle_id', 'route_sequence', 'run_sequence')
DIRECTION_DAY_FIELDS = ('service_date', 'weekday_iso', 'direction', 'expected_stops',
                        'events_returned', 'no_records_returned', 'request_error', 'invalid_response',
                        'other_source_status', 'not_collected', 'recorded_departure_rows',
                        'observed_direction_runs', 'unkeyed_departure_rows')


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def read_raw(path):
    with path.open('rb') as stream:
        for line in stream:
            if line.strip():
                yield line, json.loads(line)


def write_bytes(path, content):
    with NamedTemporaryFile(dir=path.parent, mode='wb', delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(content)
        except BaseException:
            stream.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def write_csv(path, fields, rows):
    output = io.StringIO(newline='')
    writer = csv.DictWriter(output, fields)
    writer.writeheader()
    writer.writerows(rows)
    content = output.getvalue().encode('utf-8-sig')
    write_bytes(path, content)
    return hashlib.sha256(content).hexdigest()


def write_json(path, value):
    write_bytes(path, (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))


def file_ref(path):
    resolved = path.resolve()
    return resolved.relative_to(DATA).as_posix() if resolved.is_relative_to(DATA) else str(resolved)


def days_between(first, through):
    return [first + timedelta(days=offset) for offset in range((through - first).days + 1)]


def direction(order):
    return 'outbound' if order < 61 else 'inbound'


def get_targets():
    targets = {}
    for row in read_csv(REGISTRY):
        if row['route_id'] != ROUTE_ID:
            continue
        order = int(row['stationSeq'])
        if order not in TARGET_ORDERS:
            continue
        if (row['stationId'] != TARGET_ORDERS[order] or row['turnSeq'] != '61'
                or row['explicit_nonboarding_label'] != '0' or '(경유)' in row['stationName']):
            raise ValueError(f'Unexpected H404 target at stop sequence {order}')
        if order in targets:
            raise ValueError(f'Duplicate H404 target at stop sequence {order}')
        targets[order] = dict(zip(TARGET_FIELDS, (ROUTE_ID, row['stationId'], order,
                                                  row['stationName'], direction(order))))
    if set(targets) != set(TARGET_ORDERS):
        raise ValueError('H404 target sequences are missing from the official route snapshot')
    return dict(sorted(targets.items()))


def key_of(row, targets):
    if str(row.get('routeId')) != ROUTE_ID:
        return None
    order = int(row['staOrder'])
    if order not in targets:
        return None
    if str(row['stationId']) != targets[order]['station_id']:
        raise ValueError(f'Unexpected station ID at H404 sequence {order}: {row["stationId"]}')
    return date.fromisoformat(row['sDay']), order


def classify(row, key):
    status, code, events, header = response_parts(row)
    query_time = header.get('queryTime') or row.get('fetched_at_kst')
    if status != 'events_returned':
        return status, code, [], query_time
    try:
        day, order = key
        expected = (day.strftime('%Y%m%d'), ROUTE_ID, str(row['stationId']), str(order))
        for event in events:
            actual = (str(event['infotm']).replace('-', ''),
                      *(str(event[field]) for field in ('routeId', 'stationId', 'staOrder')))
            if actual != expected:
                raise ValueError('Event identity differs from query')
        if not any(service_timestamp(event.get(field), day) for event in events
                   for field in ('arrivalDate', 'depatureDate', 'RArrivalDate')):
            raise ValueError('GBIS events have no usable timestamp for this service date')
    except (KeyError, TypeError, ValueError, AttributeError):
        return 'invalid_response', code, [], query_time
    return status, code, events, query_time


def departure_time(event, service_day):
    return service_timestamp(event.get('depatureDate'), service_day)


def verify_baseline(targets):
    raw_path = ARCHIVE_PREFIX.with_suffix('.jsonl')
    csv_path = ARCHIVE_PREFIX.with_suffix('.csv')
    source_line_bytes = []
    seen, selected_csv = set(), Counter()
    for line, row in read_raw(raw_path):
        key = key_of(row, targets)
        if key is None:
            continue
        status, _, events, _ = classify(row, key)
        if key in seen or status != 'events_returned':
            raise ValueError(f'Invalid baseline query {key}: {status}')
        seen.add(key)
        source_line_bytes.append(line)
        for event in events:
            selected_csv[(row['sDay'], targets[key[1]]['station_name'],
                          *(str(event[field]) if event.get(field) is not None else '' for field in GBIS_FIELDS))] += 1
    expected = {(day, order) for day in days_between(START, END) for order in targets}
    if seen != expected:
        raise ValueError('Baseline day/stop query grid does not match the 17-day target')
    csv_events = 0
    matching = Counter()
    groups, reference, captured = set(), set(), set()
    for row in read_csv(csv_path):
        csv_events += 1
        day = date.fromisoformat(row['service_date'])
        order = int(row['staOrder'])
        vehicle_run = run_key(row)
        if order in targets:
            matching[(row['service_date'], row['station_name'], *(row[field] for field in GBIS_FIELDS))] += 1
        if vehicle_run is None:
            raise ValueError('The full baseline CSV contains an unkeyed event')
        groups.add((day, *vehicle_run))
        if order in (61, 63, 124) or departure_time(row, day) is None:
            continue
        leg = (day, *vehicle_run, direction(order))
        reference.add(leg)
        if order in targets:
            captured.add(leg)
    if selected_csv != matching:
        raise ValueError('Selected raw baseline events differ from the full archive CSV')
    coverage = {}
    for label, first, through in [('all', START, END), ('earlier_9_days', START, date(2026, 11, 16)),
                                  ('later_8_days', date(2026, 11, 17), END)]:
        reference_slice = {leg for leg in reference if first <= leg[0] <= through}
        present = captured & reference_slice
        reference_counts = Counter(leg[-1] for leg in reference_slice)
        present_counts = Counter(leg[-1] for leg in present)
        coverage[label] = {
            'first': str(first), 'through': str(through),
            'reference': len(reference_slice), 'captured': len(present),
            'reference_by_direction': {dr: reference_counts[dr] for dr in DIRECTIONS},
            'captured_by_direction': {dr: present_counts[dr] for dr in DIRECTIONS},
        }
    if (csv_events, len(groups), len(reference), len(captured)) != (45560, 403, 738, 737):
        raise ValueError('The verified H404 baseline no longer reproduces the documented archive')
    if (coverage['later_8_days']['reference'], coverage['later_8_days']['captured']) != (344, 344):
        raise ValueError('The later-eight-day comparison does not reproduce')
    content = b''.join(source_line_bytes)
    if not BASELINE.is_file() or BASELINE.read_bytes() != content:
        write_bytes(BASELINE, content)
    report = {
        'full_jsonl_source': file_ref(raw_path), 'full_csv_source': file_ref(csv_path),
        'baseline_query_count': len(seen), 'baseline_event_rows': sum(selected_csv.values()),
        'baseline_raw_sha256': hashlib.sha256(content).hexdigest(),
        'full_csv_event_rows': csv_events, 'full_vehicle_route_sequence_groups': len(groups),
        'observed_leg_coverage': coverage,
        'missed_leg_counts_by_service_day_and_direction': [
            {'service_date': str(day), 'direction': dr, 'count': count}
            for (day, dr), count in sorted(Counter((leg[0], leg[-1]) for leg in reference - captured).items())
        ],
    }
    write_json(HERE / 'baseline_validation.json', report)
    return report


def select_queries(paths, targets):
    candidates, attempts = {}, Counter()
    for path in paths:
        for _, row in read_raw(path):
            key = key_of(row, targets)
            if key is None:
                continue
            status, code, events, query_time = classify(row, key)
            attempts[key] += 1
            parsed = timestamp(query_time)
            rank = PRIORITY[status], parsed.timestamp() if parsed else float('-inf')
            previous = candidates.get(key)
            if previous is None or rank >= previous[0]:
                candidates[key] = (rank, status, code, events, query_time, row, path)
    return candidates, attempts


def observed_departures(events, day):
    found = []
    seen = set()
    invalid = duplicated = 0
    for event in events:
        observed = departure_time(event, day)
        if observed is None:
            invalid += bool(event.get('depatureDate'))
            continue
        identity = run_key(event)
        if identity is not None:
            event_key = (*identity, observed)
            if event_key in seen:
                duplicated += 1
                continue
            seen.add(event_key)
        found.append((observed, identity, event.get('runSeq')))
    found.sort(key=lambda item: (item[0], item[1] or ('', '')))
    return found, invalid, duplicated


def analyze(targets, paths, first, through, output):
    queries, attempts = select_queries(paths, targets)
    through = through or max(key[0] for key in queries)
    if first > through:
        raise ValueError('The first day follows the last day')
    departures, availability, daily = [], [], []
    for day in days_between(first, through):
        statuses, groups, unkeyed, totals = {}, {}, Counter(), Counter()
        for dr in DIRECTIONS:
            statuses[dr], groups[dr] = Counter(), set()
        for order, target in targets.items():
            key = day, order
            chosen = queries.get(key)
            if chosen:
                _, status, code, events, query_time, raw_row, path = chosen
            else:
                status, code, events, query_time, raw_row, path = 'not_collected', None, [], None, {}, None
            observations, invalid, duplicated = observed_departures(events, day)
            dr = target['direction']
            statuses[dr][status] += 1
            totals[dr] += len(observations)
            previous = None
            gaps = []
            for observed, identity, sequence in observations:
                gap = (observed - previous).total_seconds() / 60 if previous else None
                if gap is not None:
                    gaps.append(gap)
                if identity is None:
                    unkeyed[dr] += 1
                else:
                    groups[dr].add(identity)
                departures.append(dict(service_date=str(day), **target,
                                       departure_time_kst=observed.isoformat(sep=' ', timespec='seconds'),
                                       gap_from_previous_minutes=gap, vehicle_id=identity[0] if identity else '',
                                       route_sequence=identity[1] if identity else '', run_sequence=sequence))
                previous = observed
            available = status == 'events_returned'
            availability.append(dict(service_date=str(day), **target, status=status, attempt_count=attempts[key],
                                     http_status=raw_row.get('http_status'), result_code=code,
                                     event_count=len(events) if available else None,
                                     departure_count=len(observations) if available else None,
                                     invalid_departures=invalid if available else None,
                                     duplicate_departures=duplicated if available else None,
                                     first_departure=observations[0][0].isoformat(sep=' ') if observations else '',
                                     last_departure=observations[-1][0].isoformat(sep=' ') if observations else '',
                                     max_gap_minutes=max(gaps) if gaps else None, query_time=query_time,
                                     source_file=file_ref(path) if path else '', source_archive=raw_row.get('source_archive')))
        for dr in DIRECTIONS:
            status = statuses[dr]
            available = bool(status['events_returned'])
            daily.append(dict(service_date=str(day), weekday_iso=day.isoweekday(), direction=dr,
                              expected_stops=sum(status.values()), **{k: status[k] for k in (*PRIORITY, 'not_collected')},
                              recorded_departure_rows=totals[dr] if available else None,
                              observed_direction_runs=len(groups[dr]) if available else None,
                              unkeyed_departure_rows=unkeyed[dr] if available else None))
    files = {
        'observed_departures.csv': (DEPARTURE_FIELDS, departures),
        'stop_day_availability.csv': (AVAILABILITY_FIELDS, availability),
        'direction_day.csv': (DIRECTION_DAY_FIELDS, daily),
    }
    file_hashes = {filename: write_csv(output / filename, fields, rows)
                   for filename, (fields, rows) in files.items()}
    timetable = list(read_csv(PUBLISHED_TIMETABLE))
    planned = Counter(row['terminal_stop_id'] for row in timetable if row['route_id'] == ROUTE_ID)
    report = {
        'first': str(first), 'through': str(through), 'target_stops': len(targets),
        'query_status_counts': dict(Counter(row['status'] for row in availability)),
        'departure_rows': len(departures),
        'direction_run_total_from_observations': sum(row['observed_direction_runs'] or 0 for row in daily),
        'published_timetable_reference_only': {
            'source': file_ref(PUBLISHED_TIMETABLE), 'valid_from': sorted({row['valid_from'] for row in timetable}),
            'published_departures_by_terminal_stop_id': dict(planned),
        },
        'input_jsonl': [file_ref(path) for path in paths],
        'file_sha256': file_hashes,
    }
    write_json(output / 'analysis_summary.json', report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw', type=Path, action='append', default=[], help='Additional GBIS response JSONL')
    parser.add_argument('--raw-dir', type=Path, action='append', default=[], help='Add every completed *.jsonl in a directory')
    parser.add_argument('--first', type=date.fromisoformat, default=START)
    parser.add_argument('--through', type=date.fromisoformat, help='Last date including days with no collection')
    parser.add_argument('--output-dir', type=Path, default=HERE)
    args = parser.parse_args()
    targets = get_targets()
    baseline = verify_baseline(targets)
    paths = [BASELINE, *args.raw]
    for path in args.raw_dir:
        if not path.is_dir():
            raise ValueError(f'Raw input directory does not exist: {path}')
        paths.extend(p for p in sorted(path.glob('*.jsonl'))
                     if '.partial.' not in p.name and not p.name.endswith('.checkpoint.jsonl'))
    paths = list(dict.fromkeys(p.resolve() for p in paths))
    write_csv(HERE / 'collection_targets.csv', TARGET_FIELDS, targets.values())
    args.output_dir.mkdir(parents=True, exist_ok=True)
    report = analyze(targets, paths, args.first, args.through, args.output_dir)
    print(f'Baseline: {baseline["baseline_query_count"]} queries, '
          f'{baseline["observed_leg_coverage"]["all"]["captured"]}/'
          f'{baseline["observed_leg_coverage"]["all"]["reference"]} direction runs')
    print(f'{report["first"]} to {report["through"]}: {report["query_status_counts"]}, '
          f'{report["departure_rows"]} observed departures')


if __name__ == '__main__':
    main()
