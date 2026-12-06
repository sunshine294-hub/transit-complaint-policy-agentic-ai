"""Render same-weekday gap evidence and verify the original screen's baseline."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

from build import clock, day_hour_status, departure_hours


HERE = Path(__file__).resolve().parent
FOLLOWUP = HERE.parents[2]
SOURCE = FOLLOWUP / 'processing/service/representative_gap_screen/full_archive_missed_gap_candidates.csv'
WINDOW = 60


def write_table(name, rows):
    path = HERE / f'{name}.csv'
    columns = list(rows[0])
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)
    with path.open(encoding='utf-8-sig', newline='') as stream:
        expected = [['' if row[key] is None else str(row[key]) for key in columns] for row in rows]
        assert list(csv.reader(stream)) == [columns, *expected], path.name
    return path


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def clock_or_blank(day, minute):
    return clock(day, minute) if minute is not None else ''


def summarize(candidates, weeks, targets, observations, sources, retained):
    profiles = {key: departure_hours(record['departures']) for key, record in observations.items()}
    details, results = [], []
    baseline_gaps = set()
    baseline_stops = set()
    repeated_original_gaps = set()
    for index, row in enumerate(candidates, 1):
        original = date.fromisoformat(row['service_date'])
        hour = int(row['service_hour'])
        stop = row['route_id'], row['other_station_id'], row['other_stop_sequence']
        gap = profiles[(*stop, original.isoformat())][hour]
        expected = str(gap[0]), clock(original, gap[1]), clock(original, gap[2])
        assert expected == tuple(row[field] for field in (
            'other_gap_min', 'other_gap_start_kst', 'other_gap_end_kst')), (index, expected)
        assert gap[0] >= WINDOW
        baseline_gaps.add((*stop, original.isoformat(), *gap))
        baseline_stops.add(stop)
        by_window = defaultdict(list)
        for relative_week in weeks:
            day = original + timedelta(weeks=relative_week)
            assert day != original and day.weekday() == original.weekday()
            key = (*stop, day.isoformat())
            target = targets[key]
            record = observations.get(key, {'status': 'not_collected', 'departures': {}})
            departures = record['departures']
            measured = profiles.get(key, {}).get(hour)
            status = day_hour_status(record, departures, measured)
            if measured:
                status = 'recorded_gap_ge_60' if measured[0] >= WINDOW else 'recorded_gap_under_60'
            item = dict(
                candidate_id=index, original_service_date=original.isoformat(), service_date=day.isoformat(),
                weekday=target['weekday'], weeks_from_original=relative_week, service_hour=hour,
                route_id=stop[0], route_name=row['route_name'], station_id=stop[1],
                station_name=row['other_station_name'], stop_sequence=stop[2], direction=row['direction'],
                query_status=record['status'], hour_status=status, event_count=record.get('events'),
                distinct_departure_minutes=len(departures) if record['status'] == 'events_returned' else None,
                first_departure_kst=clock_or_blank(day, min(departures, default=None)),
                last_departure_kst=clock_or_blank(day, max(departures, default=None)),
                longest_overlapping_gap_min=measured and measured[0],
                gap_start_kst=clock(day, measured[1]) if measured else '',
                gap_end_kst=clock(day, measured[2]) if measured else '',
                http_status=record.get('http_status'), result_code=record.get('result_code'),
                error=record.get('error'), source_relative_to_followup=record.get('source'))
            details.append(item)
            by_window[status].append(item['service_date'])

        hits = by_window['recorded_gap_ge_60']
        under = by_window['recorded_gap_under_60']
        observed = len(hits) + len(under)
        if hits:
            repeated_original_gaps.add((*stop, original.isoformat(), *gap))
        if hits and under:
            verdict = 'repeated_on_some_comparison_dates'
        elif hits:
            verdict = 'repeated_on_all_assessable_dates'
        elif under:
            verdict = 'not_repeated_on_assessable_dates'
        else:
            verdict = 'no_assessable_comparison'
        results.append(dict(
            candidate_id=index, **row,
            comparison_dates=len(weeks), assessable_comparison_dates=observed,
            repeated_60min_dates=len(hits), under_60min_dates=len(under),
            unverified_comparison_dates=len(weeks) - observed,
            dates_repeated_60min='|'.join(sorted(hits)), dates_under_60min='|'.join(sorted(under)),
            recurrence_status=verdict))

    if len(details) != len(results) * len(weeks):
        raise ValueError('Each candidate must have exactly one comparison per selected week')
    key_dates = {(r['route_id'], r['station_id'], r['stop_sequence'], r['service_date']) for r in details}
    assert key_dates == set(targets)
    day_counts = defaultdict(Counter)
    query_stats = Counter()
    for key in targets:
        record = observations.get(key, {'status': 'not_collected'})
        status = record['status']
        day_counts[key[-1]][status] += 1
        query_stats[status] += 1

    descriptor = 'prospective' if 1 in weeks else 'historical'
    file_names = (
        write_table(f'{descriptor}_candidate_date_evidence', details),
        write_table(f'{descriptor}_candidate_recurrence', results),
        HERE / 'prospective_targets.csv',
    )
    captures = {key: attempts for key, attempts in retained.items() if key in targets}
    evidence_source = Counter('new_public_target_query' if (observations.get(key, {}).get('source') or '').endswith(
        '/targeted_responses.jsonl') else 'previous_archive' if key in observations else 'uncollected' for key in targets)
    report = dict(
        original_candidate_rows=len(candidates), baseline_candidates_reproduced=len(results),
        unique_original_stop_day_gaps=len(baseline_gaps), unique_candidate_route_stop_sequences=len(baseline_stops),
        comparison_weeks=weeks, candidate_date_rows=len(details), unique_comparison_keys=len(targets),
        effective_query_status_counts=query_stats, effective_query_status_by_date=dict(sorted(day_counts.items())),
        query_provenance=evidence_source,
        new_capture_query_status_counts=Counter(status for attempts in captures.values() for status, _ in attempts),
        candidate_date_status_counts=Counter(row['hour_status'] for row in details),
        candidate_recurrence_status_counts=Counter(row['recurrence_status'] for row in results),
        repeated_on_comparison_at_least_once=sum(bool(r['repeated_60min_dates']) for r in results),
        repeated_on_comparison_at_least_twice=sum(r['repeated_60min_dates'] >= 2 for r in results),
        unique_original_gaps_repeated_at_least_once=len(repeated_original_gaps),
        routes_repeated_at_least_once=len({r['route_id'] for r in results if r['repeated_60min_dates']}),
        all_comparison_dates_assessable=sum(r['assessable_comparison_dates'] == len(weeks) for r in results),
        input_sha256={path.relative_to(FOLLOWUP).as_posix(): digest(path) for path in sorted({SOURCE, *sources})},
        output_sha256={path.name: digest(path) for path in file_names},
    )
    (HERE / f'{descriptor}_verification.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if not k.endswith('sha256')},
                     ensure_ascii=False, indent=2), flush=True)
