"""Screen repeated observed departure gaps at fixed GBIS representative stops."""

import csv
import hashlib
import json
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from itertools import pairwise
from pathlib import Path


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[3]
SERVICE = DATA / 'followup' / 'service'
ROLLING = SERVICE / 'rolling_observations'
FULL = SERVICE / 'manse_all_routes_20261125'
FULL_PERIODS = ('2026-11-21_to_2026-11-22', '2026-11-24')
WEEKDAYS = ('월', '화', '수', '목', '금', '토', '일')
THRESHOLDS = (30, 60)

sys.path[:0] = [str(ROLLING), str(ROLLING / 'other_routes'), str(HERE.parent)]
from representative_series import (BASELINE, BASELINE_ARCHIVE, LAST_BASELINE_DAY, LAST_DAY,
                                   SCOPE, load_baseline, observations_for_day)
from build_observed_gaps import csv_rows, service_minute
from build_targets import GEOMETRY_LIMIT, MOBILE_STOPS, direction_for, direction_rule, eligible_stop


def stop_key(row):
    return row['route_id'], row['station_id'], row['stop_sequence']


def archive_status(base, targets):
    days = {}
    future_inputs = []
    for offset in range(1, (LAST_DAY - LAST_BASELINE_DAY).days + 1):
        day = LAST_BASELINE_DAY + timedelta(days=offset)
        rows = observations_for_day(day, base, targets)
        days[day.isoformat()] = dict(Counter(
            rows.get(key, {}).get('status', 'not_collected') for key in targets))
        path = ROLLING / 'daily' / SCOPE / f'{day.isoformat()}.jsonl'
        if path.exists():
            future_inputs.append(path)
    return {'baseline': dict(Counter(row['status'] for day in base.values() for row in day.values())),
            'later_days': days,
            'later_total': dict(sum((Counter(counts) for counts in days.values()), Counter()))}, future_inputs


def read_history(pairs):
    coverage = {}
    times = defaultdict(Counter)
    counts = Counter()
    for source, index in pairs:
        index_keys = set()
        for row in csv_rows(index):
            key = date.fromisoformat(row['service_date']), stop_key(row)
            if key in coverage:
                raise ValueError(f'Duplicate request key: {key}')
            index_keys.add(key)
            coverage[key] = row
        for row in csv_rows(source):
            day = row['service_date']
            key = date.fromisoformat(day), (row['routeId'], row['stationId'], row['staOrder'])
            if key not in index_keys or row['infotm'] != day.replace('-', ''):
                raise ValueError(f'Event does not match an indexed request: {key}')
            counts[key] += 1
            if row['depatureDate']:
                minute = service_minute(datetime.fromisoformat(row['depatureDate']), day)
                times[key][minute] += 1
        for key in index_keys:
            if (counts[key] != int(coverage[key]['event_count'])
                    or sum(times[key].values()) != int(coverage[key]['departure_count'])):
                raise ValueError(f'Event or departure count does not match its index: {key}')
    return coverage, times


def departure_hours(times):
    """Longest overlapping consecutive gap for each fully bracketed service hour."""
    ordered = sorted(times)
    if len(ordered) < 2:
        return {}
    hourly = {}
    for first, last in pairwise(ordered):
        gap = last - first, first, last
        for hour in range(first // 60, (last - 1) // 60 + 1):
            left = hour * 60
            if ordered[0] <= left and left + 60 <= ordered[-1]:
                if hour not in hourly or gap[0] > hourly[hour][0]:
                    hourly[hour] = gap
    return hourly


def day_hour_status(row, departures, gap):
    if gap is not None:
        return 'assessable'
    if row['status'] != 'events_returned':
        return row['status']
    if len(departures) < 2:
        return 'no_departure_clock' if not departures else 'one_distinct_departure_minute'
    return 'outside_bracketed_hours'


def recurrence(base, targets, departures):
    dates = defaultdict(list)
    for day in sorted(base):
        dates[day.weekday()].append(day)
    last_hour = max(23, max(minute for record in departures.values() for minute in record) // 60)
    profiles = {key: departure_hours(minutes) for key, minutes in departures.items()}
    for key, target in sorted(targets.items()):
        for weekday, days in sorted(dates.items()):
            for hour in range(last_hour + 1):
                gaps = [profiles.get((day, key), {}).get(hour) for day in days]
                counts = Counter(day_hour_status(base[day][key], departures[(day, key)], gap)
                                 for day, gap in zip(days, gaps))
                measured = [(day.isoformat(), gap[0]) for day, gap in zip(days, gaps) if gap is not None]
                row = {field: target[field] for field in ('route_id', 'route_name', 'station_id',
                                                         'station_name', 'stop_sequence')}
                row.update(weekday=WEEKDAYS[weekday], service_hour=hour, dates_in_baseline=len(days),
                           assessable_dates=counts['assessable'],
                           unverified_dates=len(days) - counts['assessable'],
                           no_result_dates=counts['no_records_returned'],
                           no_departure_clock_dates=counts['no_departure_clock'],
                           one_distinct_departure_minute_dates=counts['one_distinct_departure_minute'],
                           outside_bracketed_hour_dates=counts['outside_bracketed_hours'],
                           other_query_status_dates=sum(counts.values()) - sum(counts[name] for name in (
                               'assessable', 'no_records_returned', 'no_departure_clock',
                               'one_distinct_departure_minute', 'outside_bracketed_hours')))
                for limit in THRESHOLDS:
                    hits = [day for day, length in measured if length >= limit]
                    row[f'days_ge_{limit}'] = len(hits) if measured else None
                    row[f'percent_ge_{limit}'] = round(100 * len(hits) / len(measured), 2) if measured else None
                    row[f'dates_ge_{limit}'] = '|'.join(hits)
                row['max_recorded_gap_min'] = max((length for _, length in measured), default=None)
                yield row


def stop_metadata():
    prior = {stop_key(row): row for row in csv_rows(GEOMETRY_LIMIT)}
    route_stops = defaultdict(list)
    for row in csv_rows(MOBILE_STOPS):
        key = row['route_id'], row['stationId'], int(row['stationSeq'])
        route_stops[key[0]].append((key, row))
    result = {}
    for points in route_stops.values():
        turn = direction_rule(points)
        for (route_id, station, order), row in points:
            key = route_id, station, str(order)
            result[key] = (direction_for(order, turn), eligible_stop(row, prior[key]))
    if set(result) != set(prior):
        raise ValueError('Geometry and current stop registry differ')
    return result


def clock(day, minute):
    return (datetime.combine(day, datetime.min.time()) + timedelta(minutes=minute)).isoformat(
        sep=' ', timespec='minutes')


def check_full_sample(targets, sampled, full, full_times):
    meta = stop_metadata()
    stats = Counter()
    best_by_hour = {}
    representative_keys = set(targets)
    target_by_route = {key[0]: key for key in targets}
    days = sorted({day for day, _ in full})
    for day in days:
        for key in targets:
            day_key = day, key
            if day_key not in full or sampled[day_key] != full_times[day_key]:
                raise ValueError(f'Representative timestamp multiset does not match full archive: {day_key}')
            stats['exact_representative_point_days'] += 1
            if sampled[day_key]:
                stats['matching_point_days_with_departures'] += 1
    profiles = {key: departure_hours(times) for key, times in sampled.items()}
    for (day, key), departures in full_times.items():
        representative = target_by_route.get(key[0])
        if not representative or key in representative_keys:
            continue
        direction, eligible = meta[key]
        representative_direction, representative_is_eligible = meta[representative]
        if not eligible or not representative_is_eligible or direction not in ('before_turn', 'after_turn'):
            continue
        if direction != representative_direction:
            continue
        stats['comparable_other_point_days_with_departures'] += bool(departures)
        for hour, gap in departure_hours(departures).items():
            if gap[0] < 60:
                continue
            group = day, representative, hour
            best = best_by_hour.get(group)
            if best is None or gap[0] > best[1][0]:
                best_by_hour[group] = key, gap

    candidates = []
    for (day, representative, hour), (other, gap) in sorted(best_by_hour.items()):
        stats['same_direction_route_day_hours_with_other_gap_ge_60'] += 1
        rep_gap = profiles.get((day, representative), {}).get(hour)
        if rep_gap and rep_gap[0] >= 60:
            stats['representative_also_ge_60'] += 1
            continue
        status = 'representative_under_60' if rep_gap else 'representative_hour_unverified'
        stats[status] += 1
        candidates.append(dict(service_date=day.isoformat(), service_hour=hour, route_id=representative[0],
                               route_name=targets[representative]['route_name'], direction=meta[representative][0],
                               representative_station_id=representative[1],
                               representative_station_name=targets[representative]['station_name'],
                               representative_stop_sequence=representative[2], representative_window=status,
                               representative_query_status=full[(day, representative)]['status'],
                               representative_gap_min=rep_gap[0] if rep_gap else None,
                               other_station_id=other[1], other_station_name=full[(day, other)]['station_name'],
                               other_stop_sequence=other[2], other_gap_min=gap[0],
                               other_gap_start_kst=clock(day, gap[1]), other_gap_end_kst=clock(day, gap[2])))
    return stats, candidates


def write_table(path, rows):
    if not rows:
        raise ValueError(f'No rows for {path.name}')
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    base, targets = load_baseline()
    status, future_inputs = archive_status(base, targets)
    representative_csv = BASELINE_ARCHIVE.with_suffix('.csv')
    _, representative_times = read_history([(representative_csv, BASELINE)])
    rows = list(recurrence(base, targets, representative_times))
    full_sources = [(FULL / f'{stem}.csv', FULL / f'{stem}_coverage.csv')
                    for period in FULL_PERIODS for name in ('district', 'mobile_delta')
                    for stem in (f'gbis_{name}_{period}',)]
    full_coverage, full_times = read_history(full_sources)
    if Counter(day.isoformat() for day, _ in full_coverage) != {
            '2026-11-21': 8051, '2026-11-22': 8051, '2026-11-24': 8051}:
        raise ValueError('Unexpected comparison coverage')
    crosscheck, candidates = check_full_sample(targets, representative_times, full_coverage, full_times)
    outputs = {HERE / 'weekday_service_hour_recurrence.csv': rows,
               HERE / 'full_archive_missed_gap_candidates.csv': candidates}
    for path, output_rows in outputs.items():
        write_table(path, output_rows)
    summary = {
        'representatives': len(targets), 'baseline_dates': [date.isoformat() for date in sorted(base)],
        'archive_status': status, 'recurrence_rows': len(rows),
        'assessable_stop_hour_days': sum(row['assessable_dates'] for row in rows),
        'unverified_stop_hour_days': sum(row['unverified_dates'] for row in rows),
        'weekday_hour_groups_repeated_ge_30': sum((row['days_ge_30'] or 0) >= 2 for row in rows),
        'weekday_hour_groups_repeated_ge_60': sum((row['days_ge_60'] or 0) >= 2 for row in rows),
        'routes_repeated_ge_60': len({row['route_id'] for row in rows if (row['days_ge_60'] or 0) >= 2}),
        'full_crosscheck': dict(crosscheck), 'missed_gap_candidate_rows': len(candidates),
        'inputs_sha256': {path.relative_to(DATA).as_posix(): digest(path) for path in (
            representative_csv, BASELINE, GEOMETRY_LIMIT, MOBILE_STOPS, *future_inputs,
            *(path for pair in full_sources for path in pair))},
        'outputs_sha256': {path.name: digest(path) for path in outputs},
    }
    (HERE / 'verification.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n',
                                            encoding='utf-8')
    print(json.dumps({key: value for key, value in summary.items() if not key.endswith('sha256')},
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
