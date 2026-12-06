"""Recover evidence for the 23 unresolved GBIS candidates without agency requests."""

import argparse
import csv
import errno
import hashlib
import json
import os
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path


HERE = Path(__file__).resolve().parent
FOLLOWUP = HERE.parents[2]
PREVIOUS = HERE.parents[1] / 'h404_acquisition_20261126' / 'gaps'
PUBLIC = FOLLOWUP / 'service' / 'new_public_20261125'
ROLLING = FOLLOWUP / 'service' / 'rolling_observations'
sys.path.insert(0, str(PREVIOUS))
from check_candidate_gaps import (
    KEYS, KST, PUBLIC_LOOKBACK_DAYS, build_targets, candidate_stop, fetch, json_rows,
    key_of, latest_completed_day, response_parts, strip_response, verify_response,
)
from render_priority_evidence import FUTURE, PRIOR, render, representative_key, write_csv


WORKERS = 4
RETRYABLE_EXIT = 75


def csv_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def target_rows(candidates, selections):
    targets = build_targets(candidates, selections)
    for row in targets.values():
        row['candidate_ids'] = '|'.join(candidates[int(index)-1]['candidate_id']
                                        for index in row['candidate_ids'].split('|'))
    return targets


def adjacent_queries(candidates, historical):
    target = {}
    for row in candidates:
        if int(row['service_hour']) < 23:
            continue
        for day in historical[row['candidate_id']]:
            for offset in (-1, 1):
                neighbor = date.fromisoformat(day) + timedelta(days=offset)
                target[(*candidate_stop(row), neighbor.isoformat())] = {'station_name': row['other_station_name']}
    return target


def load_observations(keys, include_history=True):
    historical_sources = [
        PREVIOUS / 'targeted_responses.jsonl',
        *sorted(PUBLIC.glob('gbis_h404*.jsonl')),
        *sorted(PUBLIC.glob('gbis_manse_samples*.jsonl')),
        PRIOR,
    ]
    sources = [
        *(historical_sources if include_history else []),
        *sorted((ROLLING / 'daily').glob('*/*.jsonl')),
        PREVIOUS / 'prospective_responses.jsonl',
        FUTURE,
    ]
    found = {}
    for path in sources:
        for row in json_rows(path):
            key = key_of(row)
            if key not in keys:
                continue
            row = verify_response(row)
            status, code, events, _ = response_parts(row)
            current = (row, path, status, code, events)
            previous = found.get(key)
            if not previous or status == 'events_returned' or previous[2] not in {
                'events_returned', 'no_records_returned'
            }:
                found[key] = current
    return found


def eligible_date(path, day, now):
    earliest = now.date() - timedelta(days=PUBLIC_LOOKBACK_DAYS) if path == FUTURE else date.min
    return earliest <= date.fromisoformat(day) <= latest_completed_day(now)


def eligible_targets(path, targets, now):
    return {key: row for key, row in targets.items() if eligible_date(path, key[-1], now)}


def collect(path, targets, found, now, *, clock=None):
    clock = clock or (lambda: datetime.now(KST))
    no_record_attempts = defaultdict(set)
    if path == FUTURE:
        for row in json_rows(path):
            if response_parts(row)[0] == 'no_records_returned' and row.get('fetched_at_kst'):
                no_record_attempts[key_of(row)].add(date.fromisoformat(row['fetched_at_kst'][:10]))
    pending = []
    for key, row in sorted(eligible_targets(path, targets, now).items()):
        previous = found.get(key)
        if previous and previous[2] == 'events_returned':
            continue
        if previous and previous[2] == 'no_records_returned':
            if path != FUTURE:
                continue
            if stamp := previous[0].get('fetched_at_kst'):
                no_record_attempts[key].add(date.fromisoformat(stamp[:10]))
        attempts = no_record_attempts[key]
        if now.date() in attempts or len(attempts) >= 2:
            continue
        pending.append(dict(zip(KEYS, key), station_name=row['station_name']))
    print(f'{path.name}: {len(pending)} pending queries (complete through {latest_completed_day(now)})', flush=True)
    counts = Counter()
    if not pending:
        return counts
    if path.exists():
        with path.open('rb+') as stream:
            content = stream.read()
            if not content.endswith(b'\n'):
                stream.truncate(content.rfind(b'\n') + 1)
    # The first real query tests reachability without spending an extra lookup.
    batches = [pending[:1], *(pending[i:i+WORKERS] for i in range(1, len(pending), WORKERS))]
    expired = 0
    with path.open('a', encoding='utf-8', newline='\n') as stream, ThreadPoolExecutor(WORKERS) as pool:
        for batch in batches:
            futures = []
            for target in batch:
                if eligible_date(path, target['sDay'], clock()):
                    futures.append(pool.submit(fetch, target))
                else:
                    expired += 1
            for result in as_completed(futures):
                response = result.result()
                if response.get('error') and not response.get('fetched_at_kst'):
                    continue  # The shared collector halted this request before an observed result.
                row = strip_response(response)
                state = capture_state(row)
                counts[state] += 1
                row['capture_state'] = state
                stream.write(json.dumps(row, ensure_ascii=False) + '\n')
                stream.flush()
                os.fsync(stream.fileno())
            if any(counts[state] for state in ('connection_unavailable', 'source_throttled', 'source_denied')):
                break
    print(dict(counts, deferred=len(pending) - sum(counts.values()) - expired,
               expired_before_submission=expired), flush=True)
    return counts


def capture_state(row):
    if row['normalized_status'] != 'request_error':
        return row['normalized_status']
    status = row.get('http_status')
    if status in (401, 403):
        return 'source_denied'
    if status == 429:
        return 'source_throttled'
    if status is None and row.get('fetched_at_kst'):
        return 'connection_unavailable'
    return 'request_error'


def reports_current(reused):
    path = HERE / 'verification.json'
    try:
        summary = json.loads(path.read_text(encoding='utf-8'))
        outputs = summary['sha256']
        if (FUTURE.is_file() and FUTURE.name not in outputs
                or any(record[1].stat().st_mtime_ns > path.stat().st_mtime_ns for record in reused.values())):
            return False
        return all(hashlib.sha256((HERE / name).read_bytes()).hexdigest() == expected
                   for name, expected in outputs.items())
    except (OSError, ValueError, KeyError, TypeError):
        return False


@contextmanager
def capture_lock():
    if sys.platform != 'win32':
        yield True
        return
    import msvcrt

    with (HERE / 'priority_capture.lock').open('a+b') as stream:
        if stream.tell() == 0:
            stream.write(b'0')
            stream.flush()
        stream.seek(0)
        try:
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as exc:
            if exc.errno not in (errno.EACCES, errno.EAGAIN):
                raise
            yield False
            return
        try:
            yield True
        finally:
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)


def run(args, parser):
    candidates = [r for r in csv_rows(PREVIOUS / 'historical_candidate_recurrence.csv')
                  if r['recurrence_status'] == 'no_assessable_comparison']
    ids = {r['candidate_id'] for r in candidates}
    historical = defaultdict(dict)
    for row in csv_rows(PREVIOUS / 'historical_candidate_date_evidence.csv'):
        if row['candidate_id'] in ids:
            historical[row['candidate_id']][row['service_date']] = row
    assert len(candidates) == 23 and all(len(historical[row['candidate_id']]) == 2 for row in candidates)
    exact = {(*candidate_stop(row), day) for row in candidates for day in historical[row['candidate_id']]}
    representatives = {representative_key(row, day) for row in candidates
                       for day in historical[row['candidate_id']]}
    older = target_rows(candidates, (-3, -4))
    adjacent = adjacent_queries(candidates, historical)
    future = target_rows(candidates, (1, 2))
    keys = exact | representatives | set(older) | set(adjacent) | set(future)
    if len(future) != 44:
        raise ValueError('The prospective capture requires 44 fixed lookup keys')
    now = datetime.now(KST)
    counts = Counter()
    if args.capture_prior:
        counts = collect(PRIOR, {**older, **adjacent}, load_observations(keys), now)
    elif args.capture_due or args.capture_on:
        selected = {key: row for key, row in future.items()
                    if not args.capture_on or key[-1] == args.capture_on.isoformat()}
        if not selected:
            parser.error('Date is outside the priority future targets')
        active = eligible_targets(FUTURE, selected, now)
        found = load_observations(active, include_history=False) if active else {}
        counts = collect(FUTURE, active, found, now)
        if args.capture_due and not counts and reports_current(found):
            return 0
    write_csv(HERE / 'priority_future_targets.csv', list(future.values()))
    render(candidates, historical, older, adjacent, future, load_observations(keys))
    valid = counts['events_returned'] + counts['no_records_returned']
    return RETRYABLE_EXIT if sum(counts.values()) > valid else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--capture-prior', action='store_true', help='Probe older and adjacent dates')
    group.add_argument('--capture-due', action='store_true', help='Capture completed priority service dates')
    group.add_argument('--capture-on', type=date.fromisoformat, help='Capture one completed priority service date')
    args = parser.parse_args()
    with capture_lock() as locked:
        if not locked:
            print('Priority capture is already running', flush=True)
            return 0
        return run(args, parser)


if __name__ == '__main__':
    sys.exit(main())
