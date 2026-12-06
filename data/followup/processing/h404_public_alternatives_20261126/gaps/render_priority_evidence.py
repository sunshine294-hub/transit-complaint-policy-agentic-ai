"""Preserve the original full-hour rule and expose observed boundary evidence."""

import csv
import hashlib
import json
import os
from collections import Counter, defaultdict
from contextlib import contextmanager
from datetime import date, timedelta
from itertools import pairwise
from pathlib import Path

from build import clock, departure_hours
from check_candidate_gaps import candidate_stop, service_timestamp


HERE = Path(__file__).resolve().parent
FOLLOWUP = HERE.parents[2]
PRIOR = HERE / 'additional_public_responses.jsonl'
FUTURE = HERE / 'priority_future_responses.jsonl'


@contextmanager
def atomic_text(path, encoding, newline=None):
    temporary = path.with_name(f'.{path.name}.tmp')
    try:
        with temporary.open('w', encoding=encoding, newline=newline) as stream:
            yield stream
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def write_csv(path, rows):
    with atomic_text(path, 'utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def representative_key(row, day):
    return (row['route_id'], row['representative_station_id'], row['representative_stop_sequence'], day)


def minutes(record, service_day, *fields):
    values = set()
    substituted = 0
    for event in record[4] if record else []:
        for index, field in enumerate(fields):
            stamp = service_timestamp(event.get(field), service_day)
            if stamp:
                values.add(((stamp.date() - service_day).days * 24 + stamp.hour) * 60 + stamp.minute)
                substituted += bool(index)
                break
    return sorted(values), substituted


def partial_measure(ordered, left, right):
    span_overlap = max(0, min(ordered[-1], right) - max(ordered[0], left)) if ordered else 0
    gaps = [(end - start, start, end, min(end, right) - max(start, left))
            for start, end in pairwise(ordered) if start < right and end > left]
    return span_overlap, max(gaps, key=lambda gap: (gap[0], gap[3]), default=None)


def status(record):
    return record[2] if record else 'not_collected'


def origin(record):
    return record[1].relative_to(FOLLOWUP).as_posix() if record else ''


def stamp_or_blank(day, minute):
    return clock(day, minute) if minute is not None else ''


def observed(record, day, hour):
    times, _ = minutes(record, day, 'depatureDate')
    strict = departure_hours(times).get(hour)
    span, overlap = partial_measure(times, hour * 60, (hour + 1) * 60)
    return times, strict, span, overlap


def top_value(gap):
    return gap[0] if gap else ''


def nearby_full_hour(ordered, hour):
    if len(ordered) < 2 or ordered[-1] - ordered[0] < 60:
        return None, None
    left = hour * 60
    adjusted = min(max(left, ordered[0]), ordered[-1] - 60)
    offset = adjusted - left
    if abs(offset) > 15:
        return None, None
    return offset, partial_measure(ordered, adjusted, adjusted + 60)[1]


def historical_evidence(candidates, historical, found):
    for row in candidates:
        for day_str, result in sorted(historical[row['candidate_id']].items()):
            day = date.fromisoformat(day_str)
            hour = int(row['service_hour'])
            exact = found.get((*candidate_stop(row), day_str))
            representative = found.get(representative_key(row, day_str))
            departures, strict, span, overlap = observed(exact, day, hour)
            shifted_by, shifted_gap = nearby_full_hour(departures, hour)
            arrivals, _ = minutes(exact, day, 'arrivalDate')
            blended, replacements = minutes(exact, day, 'depatureDate', 'arrivalDate')
            arrival_gap = departure_hours(arrivals).get(hour)
            blended_gap = departure_hours(blended).get(hour)
            representative_gap = observed(representative, day, hour)[1]
            assert not strict, (row['candidate_id'], day)
            assert result['query_status'] == status(exact), (row['candidate_id'], day)
            assert result['first_departure_kst'] == stamp_or_blank(day, min(departures, default=None))
            assert result['last_departure_kst'] == stamp_or_blank(day, max(departures, default=None))
            yield dict(
                candidate_id=row['candidate_id'], route_id=row['route_id'], route_name=row['route_name'],
                station_id=row['other_station_id'], station_name=row['other_station_name'],
                stop_sequence=row['other_stop_sequence'], direction=row['direction'],
                comparison_service_date=day, service_hour=hour, strict_original_status=result['hour_status'],
                exact_query_status=status(exact), exact_recorded_departure_minutes='|'.join(map(str, departures)),
                first_departure_kst=result['first_departure_kst'], last_departure_kst=result['last_departure_kst'],
                hour_covered_min=span, observed_overlapping_departure_gap_min=top_value(overlap),
                observed_gap_overlap_min=overlap[3] if overlap else '',
                observed_gap_start_kst=clock(day, overlap[1]) if overlap else '',
                observed_gap_end_kst=clock(day, overlap[2]) if overlap else '',
                nearby_full_hour_shift_min=shifted_by,
                nearby_full_hour_gap_min=top_value(shifted_gap),
                arrival_only_full_hour_gap_min=top_value(arrival_gap),
                dep_or_arrival_full_hour_gap_min=top_value(blended_gap),
                arrival_fallback_event_rows=replacements,
                representative_station_id=row['representative_station_id'],
                representative_station_name=row['representative_station_name'],
                representative_stop_sequence=row['representative_stop_sequence'],
                representative_query_status=status(representative),
                representative_full_hour_gap_min=top_value(representative_gap),
                exact_source=origin(exact), representative_source=origin(representative))


def coverage(targets, found):
    for key, target in sorted(targets.items(), key=lambda item: (item[0][-1], item[0][:3])):
        record = found.get(key)
        yield dict(service_date=key[-1], route_id=key[0], station_id=key[1], stop_sequence=key[2],
                   station_name=target['station_name'], query_status=status(record),
                   http_status=record[0].get('http_status') if record else '',
                   result_code=record[3] if record else '', events=len(record[4]) if record else '',
                   source_url=record[0].get('url') if record else '', source=origin(record))


def midnight_evidence(candidates, historical, found):
    for row in candidates:
        if int(row['service_hour']) < 23:
            continue
        for base_day in sorted(historical[row['candidate_id']]):
            day = date.fromisoformat(base_day)
            midnight = day + timedelta(days=1)
            for offset in (-1, 0, 1):
                service_day = day + timedelta(days=offset)
                record = found.get((*candidate_stop(row), service_day.isoformat()))
                times, _ = minutes(record, service_day, 'depatureDate')
                requested_midnight = [(t, stamp_or_blank(service_day, t)) for t in times
                                      if (service_day + timedelta(days=t // (24*60))) == midnight
                                      and t % (24*60) < 240]
                yield dict(candidate_id=row['candidate_id'], route_name=row['route_name'],
                           station_name=row['other_station_name'], stop_sequence=row['other_stop_sequence'],
                           comparison_service_date=day, lookup_service_date=service_day,
                           query_day_offset=offset, query_status=status(record),
                           first_departure_kst=stamp_or_blank(service_day, min(times, default=None)),
                           last_departure_kst=stamp_or_blank(service_day, max(times, default=None)),
                           next_calendar_day_00_to_04_departures='|'.join(stamp for _, stamp in requested_midnight),
                           source=origin(record))


def future_evidence(candidates, found):
    for row in candidates:
        for weeks in (1, 2):
            day = date.fromisoformat(row['service_date']) + timedelta(weeks=weeks)
            hour = int(row['service_hour'])
            exact = found.get((*candidate_stop(row), day.isoformat()))
            times, strict, span, overlap = observed(exact, day, hour)
            hour_status = status(exact)
            if hour_status == 'events_returned':
                hour_status = ('recorded_gap_ge_60' if strict[0] >= 60 else 'recorded_gap_under_60') if strict else (
                    'outside_bracketed_hours' if len(times) >= 2 else 'fewer_than_two_departure_minutes')
            yield dict(candidate_id=row['candidate_id'], service_date=day, route_name=row['route_name'],
                       station_name=row['other_station_name'], stop_sequence=row['other_stop_sequence'],
                       service_hour=hour, query_status=status(exact), hour_status=hour_status,
                       full_hour_gap_min=top_value(strict), hour_covered_min=span,
                       observed_overlapping_departure_gap_min=top_value(overlap),
                       first_departure_kst=stamp_or_blank(day, min(times, default=None)),
                       last_departure_kst=stamp_or_blank(day, max(times, default=None)), source=origin(exact))


def counts_by_candidate(rows):
    groups = defaultdict(list)
    for row in rows:
        groups[row['candidate_id']].append(row)
    return groups


def candidate_overview(candidates, evidence, future_rows):
    history = counts_by_candidate(evidence)
    future = counts_by_candidate(future_rows)
    for candidate in candidates:
        row_id = candidate['candidate_id']
        prior = history[row_id]
        follow_on = future[row_id]
        dates = lambda key: '|'.join(str(row['comparison_service_date']) for row in prior if (row[key] or 0) >= 60)
        yield dict(candidate_id=row_id, route_name=candidate['route_name'], station_name=candidate['other_station_name'],
                   stop_sequence=candidate['other_stop_sequence'], original_service_date=candidate['service_date'],
                   service_hour=candidate['service_hour'], original_gap_min=candidate['other_gap_min'],
                   strict_historical_comparison_count=candidate['assessable_comparison_dates'],
                   partial_departure_ge_60_dates=dates('observed_overlapping_departure_gap_min'),
                   nearby_full_hour_ge_60_dates=dates('nearby_full_hour_gap_min'),
                   arrival_only_full_hour_ge_60_dates=dates('arrival_only_full_hour_gap_min'),
                   dep_or_arrival_full_hour_ge_60_dates=dates('dep_or_arrival_full_hour_gap_min'),
                   representative_full_hour_ge_60_dates=dates('representative_full_hour_gap_min'),
                   strict_future_ge_60_dates='|'.join(str(row['service_date']) for row in follow_on
                                                       if row['hour_status'] == 'recorded_gap_ge_60'),
                   strict_future_under_60_dates='|'.join(str(row['service_date']) for row in follow_on
                                                         if row['hour_status'] == 'recorded_gap_under_60'))


def render(candidates, historical, older, adjacent, future, found):
    evidence = list(historical_evidence(candidates, historical, found))
    older_rows = list(coverage(older, found))
    adjacent_rows = list(coverage(adjacent, found))
    midnight_rows = list(midnight_evidence(candidates, historical, found))
    future_rows = list(future_evidence(candidates, found))
    overview = list(candidate_overview(candidates, evidence, future_rows))
    outputs = dict(priority_alternative_candidate_summary=overview, priority_historical_boundary_evidence=evidence,
                   older_comparison_coverage=older_rows, adjacent_date_coverage=adjacent_rows,
                   midnight_service_date_evidence=midnight_rows, priority_future_evidence=future_rows)
    expected = sorted(Counter(key[-1] for key in future).items())
    outputs['priority_future_schedule'] = [dict(
        service_date=service_day, planned_query_keys=count,
        suggested_collection_date=date.fromisoformat(service_day) + timedelta(days=1),
        suggested_collection_time_kst='07:30',
        last_public_lookback_date=date.fromisoformat(service_day) + timedelta(days=7),
    ) for service_day, count in expected]
    for name, rows in outputs.items():
        write_csv(HERE / f'{name}.csv', rows)
    captured = [record for record in found.values() if record[1] in {PRIOR, FUTURE}]
    report = dict(priority_candidates=len(candidates), exact_comparison_rows=len(evidence),
                  exact_comparison_query_counts=Counter(row['exact_query_status'] for row in evidence),
                  partial_departure_positive_rows=sum((row['observed_overlapping_departure_gap_min'] or 0) >= 60
                                                      for row in evidence),
                  partial_departure_positive_candidates=sum(bool(row['partial_departure_ge_60_dates']) for row in overview),
                  nearby_full_hour_positive_candidates=sum(bool(row['nearby_full_hour_ge_60_dates']) for row in overview),
                  either_boundary_method_positive_candidates=sum(bool(row['partial_departure_ge_60_dates']
                                                                      or row['nearby_full_hour_ge_60_dates'])
                                                                 for row in overview),
                  arrival_only_full_hour_positive_candidates=sum(bool(row['arrival_only_full_hour_ge_60_dates']) for row in overview),
                  dep_or_arrival_full_hour_positive_candidates=sum(bool(row['dep_or_arrival_full_hour_ge_60_dates']) for row in overview),
                  representative_positive_candidates=sum(bool(row['representative_full_hour_ge_60_dates']) for row in overview),
                  older_comparison_status=Counter(row['query_status'] for row in older_rows),
                  adjacent_query_status=Counter(row['query_status'] for row in adjacent_rows),
                  newly_saved_status=Counter(row[2] for row in captured),
                  future_query_keys_by_date=dict(expected),
                  future_query_status=Counter(status(found.get(key)) for key in future),
                  sha256={name: hashlib.sha256((HERE / name).read_bytes()).hexdigest() for name in (
                      *(f'{key}.csv' for key in outputs), 'priority_future_targets.csv',
                      *(path.name for path in (PRIOR, FUTURE) if path.exists()))})
    with atomic_text(HERE / 'verification.json', 'utf-8', newline='\n') as stream:
        stream.write(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({key: value for key, value in report.items() if key != 'sha256'}, ensure_ascii=False, indent=2))
