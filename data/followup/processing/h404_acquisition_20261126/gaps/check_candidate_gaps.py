"""Compare the GBIS candidate stops on the same weekday and service hour."""

import argparse
import csv
import hashlib
import json
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path


HERE = Path(__file__).resolve().parent
FOLLOWUP = HERE.parents[2]
SERVICE = FOLLOWUP / 'service'
PUBLIC = SERVICE / 'new_public_20261125'
ROLLING = SERVICE / 'rolling_observations'
FULL = SERVICE / 'manse_all_routes_20261125'
SCREEN = FOLLOWUP / 'processing' / 'service' / 'representative_gap_screen'
CANDIDATES = SCREEN / 'full_archive_missed_gap_candidates.csv'
CAPTURE = HERE / 'targeted_responses.jsonl'
PROSPECTIVE_CAPTURE = HERE / 'prospective_responses.jsonl'
WEEKDAYS = ('월', '화', '수', '목', '금', '토', '일')
QUERY_SOURCES = (
    *sorted(FULL.glob('gbis_*_coverage.csv')),
    *sorted(PUBLIC.glob('gbis_*_coverage.csv')),
    *sorted((ROLLING / 'other_routes').glob('gbis_*_coverage.csv')),
)

sys.path[:0] = [str(SCREEN), str(ROLLING), str(PUBLIC)]
from build import service_minute
from collect_gbis import KEYS, fetch, key_of
from collect_daily import PUBLIC_LOOKBACK_DAYS, latest_completed_day, verify_response
from gbis_records import KST, response_parts, service_timestamp


def csv_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def json_rows(path):
    if path.exists():
        with path.open('rb') as stream:
            for line in stream:
                if line.endswith(b'\n'):
                    yield json.loads(line)


def candidate_stop(row):
    return row['route_id'], row['other_station_id'], row['other_stop_sequence']


def query_key(row):
    return row['route_id'], row['station_id'], row['stop_sequence'], row['service_date']


def build_targets(candidates, weeks):
    targets = {}
    for index, row in enumerate(candidates, 1):
        original = date.fromisoformat(row['service_date'])
        for week in weeks:
            day = original + timedelta(weeks=week)
            key = (*candidate_stop(row), day.isoformat())
            target = targets.setdefault(key, dict(
                service_date=day.isoformat(), weekday=WEEKDAYS[day.weekday()],
                route_id=key[0], route_name=row['route_name'], station_id=key[1],
                station_name=row['other_station_name'], stop_sequence=key[2],
                direction=row['direction'], hours=set(), candidate_ids=[]))
            target['hours'].add(int(row['service_hour']))
            target['candidate_ids'].append(index)
    return {
        key: dict(target, hours='|'.join(map(str, sorted(target['hours']))),
                  candidate_ids='|'.join(map(str, target['candidate_ids'])))
        for key, target in targets.items()
    }


def read_existing(keys):
    found = {}
    sources = set()
    for path in QUERY_SOURCES:
        selected = {}
        for row in csv_rows(path):
            key = query_key(row)
            if key in keys and row['status'] in {'events_returned', 'no_records_returned'}:
                selected[key] = row, Counter()
        if not selected:
            continue
        sources.add(path)
        event_file = path.with_name(path.name.removesuffix('_coverage.csv') + '.csv')
        sources.add(event_file)
        event_counts = Counter()
        for row in csv_rows(event_file):
            day = row['service_date']
            key = (row['routeId'], row['stationId'], row['staOrder'], day)
            if key not in selected:
                continue
            if row['infotm'].replace('-', '') != day.replace('-', ''):
                raise ValueError(f'Event date does not match lookup {key}')
            event_counts[key] += 1
            if row['depatureDate']:
                minute = service_minute(datetime.fromisoformat(row['depatureDate']), day)
                selected[key][1][minute] += 1
        for key, (row, departures) in selected.items():
            if (event_counts[key] != int(row['event_count']) or
                    sum(departures.values()) != int(row['departure_count'])):
                raise ValueError(f'Event or departure totals do not match {key}')
            prior = found.get(key)
            if prior and prior['status'] == row['status'] == 'events_returned':
                if prior['departures'] != departures:
                    raise ValueError(f'Archived departure records disagree for {key}')
            if not prior or prior['status'] != 'events_returned':
                found[key] = dict(status=row['status'], departures=departures,
                                  events=event_counts[key], http_status=row['http_status'],
                                  result_code=row['result_code'], error='',
                                  source=event_file.relative_to(FOLLOWUP).as_posix())
    return found, sources


def strip_response(row):
    """Retain public route, stop and clock evidence without vehicle identifiers."""
    row = verify_response(row)
    status, _, events, header = response_parts(row)
    if row.get('payload'):
        event_fields = ('routeId', 'stationId', 'staOrder', 'infotm',
                        'arrivalDate', 'depatureDate', 'RArrivalDate')
        kept = [{field: e.get(field) for field in event_fields} for e in events]
        row['payload'] = {'response': {'msgHeader': header, 'msgBody': {'pastArrivalList': kept}}}
    return dict(row, normalized_status=status)


def read_captured(keys):
    raw_sources = [*sorted((ROLLING / 'daily').glob('*/*.jsonl')), CAPTURE, PROSPECTIVE_CAPTURE]
    found = {}
    captured = defaultdict(list)
    sources = set()
    for path in raw_sources:
        for row in json_rows(path):
            key = key_of(row)
            if key not in keys:
                continue
            sources.add(path)
            checked = verify_response(row)
            status, code, events, _ = response_parts(checked)
            day = date.fromisoformat(key[-1])
            departures = Counter()
            for event in events:
                stamp = service_timestamp(event.get('depatureDate'), day)
                if stamp:
                    minute = ((stamp.date() - day).days * 24 + stamp.hour) * 60 + stamp.minute
                    departures[minute] += 1
            prior = found.get(key)
            if (not prior or prior['status'] != 'events_returned' or status == 'events_returned'):
                found[key] = dict(status=status, departures=departures, events=len(events),
                                  http_status=checked.get('http_status'), result_code=code,
                                  error=checked.get('error'),
                                  source=path.relative_to(FOLLOWUP).as_posix())
            if path in {CAPTURE, PROSPECTIVE_CAPTURE}:
                captured[key].append((status, row.get('fetched_at_kst') or ''))
    return found, captured, sources


def capture(path, targets, archived, retained):
    now = datetime.now(KST)
    cutoff = latest_completed_day(now)
    earliest = now.date() - timedelta(days=PUBLIC_LOOKBACK_DAYS) if path == PROSPECTIVE_CAPTURE else date.min
    pending = []
    for key, row in targets.items():
        if not earliest <= date.fromisoformat(key[-1]) <= cutoff:
            continue
        status = archived.get(key, {}).get('status')
        if status == 'events_returned':
            continue
        attempts = retained.get(key, [])
        if path == CAPTURE and status == 'no_records_returned':
            continue
        no_result_attempts = [stamp for status, stamp in attempts if status == 'no_records_returned']
        if len(no_result_attempts) >= 2 or any(stamp.startswith(now.date().isoformat())
                                               for stamp in no_result_attempts):
            continue
        pending.append((key, row))
    pending.sort(key=lambda pair: (pair[0][-1], pair[0][:3]), reverse=True)
    print(f'new queries: {len(pending)}, latest complete service date: {cutoff}', flush=True)
    if not pending:
        return
    if path.exists():
        with path.open('rb+') as stream:
            content = stream.read()
            if not content.endswith(b'\n'):
                stream.truncate(content.rfind(b'\n') + 1)
    with path.open('a', encoding='utf-8', newline='\n') as stream, ThreadPoolExecutor(6) as pool:
        arguments = (dict(zip(KEYS, key), station_name=row['station_name']) for key, row in pending)
        counts = Counter()
        for i, response in enumerate(pool.map(fetch, arguments), 1):
            saved = strip_response(response)
            counts[saved['normalized_status']] += 1
            stream.write(json.dumps(saved, ensure_ascii=False) + '\n')
            stream.flush()
            if i % 50 == 0 or i == len(pending):
                print(f'{i}/{len(pending)}: {dict(counts)}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true', help='Read the public GBIS endpoint')
    parser.add_argument('--prospective', action='store_true', help='Include the next two same weekdays')
    parser.add_argument('--prospective-only', action='store_true', help='Fetch eligible prospective dates only')
    args = parser.parse_args()
    candidates = list(csv_rows(CANDIDATES))
    if len(candidates) != 300:
        raise ValueError('Unexpected candidate input size')
    prospective = build_targets(candidates, (1, 2))
    write_csv(HERE / 'prospective_targets.csv', list(prospective.values()))
    weeks = (-1, -2, 1, 2) if args.prospective or args.prospective_only else (-1, -2)
    targets = build_targets(candidates, weeks)
    originals = build_targets(candidates, (0,))
    keys = set(targets) | set(originals)
    archived, sources = read_existing(keys)
    daily, retained, live_sources = read_captured(keys)
    if args.fetch:
        # Archived successful responses take precedence. Reuse the date-specific
        # scheduler's output when it covers one of the candidate locations.
        covered = merge_observations(archived, daily)
        if not args.prospective_only:
            capture(CAPTURE, build_targets(candidates, (-1, -2)), covered, retained)
        if 1 in weeks:
            capture(PROSPECTIVE_CAPTURE, prospective, covered, retained)
        daily, retained, live_sources = read_captured(keys)
    from summarize_candidates import summarize
    summarize(candidates, weeks, targets, merge_observations(archived, daily), sources | live_sources, retained)


def merge_observations(archived, daily):
    merged = dict(archived)
    for key, row in daily.items():
        prior = merged.get(key)
        if not prior or (prior['status'] != 'events_returned' and row['status'] == 'events_returned'):
            merged[key] = row
    return merged


if __name__ == '__main__':
    main()
