"""Collect the fixed 44 priority past-arrival links from the public GBIS service."""

import argparse
import csv
import hashlib
import json
import os
import time as clock
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


HERE = Path(__file__).resolve().parent
KST = timezone(timedelta(hours=9))
ENDPOINT = 'https://m.gbis.go.kr/api/pastArrival'
MANIFEST = HERE / 'priority_future_targets.csv'
MANIFEST_KEY_SHA256 = '5e97a77a3176c556148ee9fd8e9e064a8a88eebadb745e3633a6dd288651e283'
KEYS = ('routeId', 'stationId', 'staOrder', 'sDay')
CSV_KEYS = ('route_id', 'station_id', 'stop_sequence', 'service_date')
TIME_FIELDS = ('arrivalDate', 'depatureDate', 'RArrivalDate')
HTTP_STOP = (401, 403, 429)
EMPTY_LIMIT = 2
RETRY_FAILURE_LIMIT = 3
TRANSPORT_ATTEMPTS_PER_DAY = 2
TRANSPORT_BACKOFF = timedelta(minutes=30)
LEGACY_HALTED = 'halted after HTTP authorization or rate-limit response'


def key_of(row):
    return tuple(str(row[field]) for field in KEYS)


def load_targets(path=MANIFEST):
    with path.open(encoding='utf-8-sig', newline='') as source:
        rows = list(csv.DictReader(source))
    keys = sorted(tuple(row[field] for field in CSV_KEYS) for row in rows)
    digest = hashlib.sha256(json.dumps(keys, separators=(',', ':')).encode()).hexdigest()
    if digest != MANIFEST_KEY_SHA256:
        raise ValueError('Manifest is not the approved 44 route/stop/sequence/date keys')
    return {tuple(row[field] for field in CSV_KEYS): row for row in rows}


def fetch_window(service_day):
    return (datetime.combine(service_day + timedelta(days=1), time(7, 15), KST),
            service_day + timedelta(days=7))


def iso_timestamp(value):
    stamp = datetime.fromisoformat(value)
    return stamp.astimezone(KST) if stamp.tzinfo else stamp.replace(tzinfo=KST)


def is_event_time(value, service_day):
    try:
        return 0 <= (iso_timestamp(value).date() - service_day).days <= 1
    except (TypeError, ValueError):
        return False


def normalize(payload, key):
    """Validate the response and retain the public fields used by local analysis."""
    response = payload['response']
    original_header = response['msgHeader']
    code = int(original_header['resultCode'])
    body = response.get('msgBody') or {}
    raw = body.get('pastArrivalList') or []
    events = [raw] if isinstance(raw, dict) else raw
    if not isinstance(events, list) or (code == 0) != bool(events):
        raise ValueError('GBIS code and event rows disagree')
    day = date.fromisoformat(key[-1])
    expected = (*key[:3], day.strftime('%Y%m%d'))
    for event in events:
        observed = (*(str(event[field]) for field in KEYS[:3]), str(event['infotm']).replace('-', ''))
        if observed != expected:
            raise ValueError('GBIS event keys disagree with the requested stop and service day')
    if events and not any(is_event_time(e.get(field), day) for e in events for field in TIME_FIELDS):
        raise ValueError('GBIS event records have no usable timestamp for the requested service day')
    kept_events = [{field: event.get(field) for field in (*KEYS[:3], 'infotm', *TIME_FIELDS)} for event in events]
    header = {field: original_header[field] for field in ('queryTime', 'resultMessage') if field in original_header}
    header['resultCode'] = code
    output = {'response': {'msgHeader': header, 'msgBody': {'pastArrivalList': kept_events}}}
    status = {0: 'events_returned', 4: 'no_records_returned'}.get(code, 'other_source_status')
    return output, status


def fetch(key, target, started, open_url=urlopen):
    query = dict(zip(KEYS, key))
    url = f'{ENDPOINT}?{urlencode(query)}'
    row = dict(query, station_name=target['station_name'], route_name=target['route_name'], url=url,
               http_status=None, fetched_at_kst=started.isoformat(timespec='seconds'))
    try:
        with open_url(Request(url, headers={'Accept': 'application/json'}), timeout=10) as response:
            row['http_status'] = response.status
            payload = json.loads(response.read())
        row['payload'], row['normalized_status'] = normalize(payload, key)
        return row
    except HTTPError as exc:
        row.update(http_status=exc.code, error=f'HTTP {exc.code}', normalized_status='request_error')
    except KeyboardInterrupt:
        row.update(error='GBIS request interrupted', normalized_status='request_error', interrupted=True)
    except (URLError, TimeoutError, OSError) as exc:
        row.update(error=f'GBIS transport failed ({type(exc).__name__})', normalized_status='request_error')
    except (KeyError, ValueError, TypeError, AttributeError):
        row.update(error='Invalid or mismatched GBIS response', normalized_status='invalid_response')
    return row


def validate_record(row, allowed_targets):
    key = key_of(row)
    if key not in allowed_targets:
        raise ValueError('Archive contains keys outside the fixed target manifest')
    stamp = row.get('fetched_at_kst')
    if not stamp or not datetime.fromisoformat(stamp).tzinfo:
        raise ValueError('Archive record lacks a timezone-aware retrieval timestamp')
    if row.get('error'):
        status = 'invalid_response' if row.get('normalized_status') == 'invalid_response' else 'request_error'
        return dict(row, normalized_status=status)
    normalized, status = normalize(row['payload'], key)
    return dict(row, payload=normalized, normalized_status=status)


def read_archive(path, allowed_targets, skipped_legacy=None):
    records, complete_bytes = [], 0
    if path.exists():
        with path.open('rb') as source:
            for line in source:
                if not line.endswith(b'\n'):
                    break
                row = json.loads(line)
                legacy_unattempted = (row.get('error') == LEGACY_HALTED and not row.get('fetched_at_kst')
                                      and not row.get('payload') and not row.get('http_status'))
                if skipped_legacy is not None and legacy_unattempted and key_of(row) in allowed_targets:
                    skipped_legacy.append(key_of(row))
                else:
                    records.append(validate_record(row, allowed_targets))
                complete_bytes += len(line)
    return records, complete_bytes


def repair_archive(path, allowed_targets):
    records, complete_bytes = read_archive(path, allowed_targets)
    if path.exists() and path.stat().st_size != complete_bytes:
        with path.open('rb+') as stream:
            stream.truncate(complete_bytes)
            stream.flush()
            os.fsync(stream.fileno())
    return records


def decision(key, records, now):
    statuses = [row['normalized_status'] for row in records]
    if 'events_returned' in statuses:
        return 'events_returned'
    earliest, last_day = fetch_window(date.fromisoformat(key[-1]))
    now = now.astimezone(KST)
    if now < earliest:
        return 'not_yet_eligible'
    if now.date() > last_day:
        return 'expired_' + (statuses[-1] if statuses else 'unqueried')
    empty_days = {iso_timestamp(row['fetched_at_kst']).date() for row in records
                  if row['normalized_status'] == 'no_records_returned'}
    if len(empty_days) >= EMPTY_LIMIT:
        return 'code4_retry_exhausted'
    today = [(iso_timestamp(row['fetched_at_kst']), row) for row in records
             if iso_timestamp(row['fetched_at_kst']).date() == now.date()]
    if any(row['normalized_status'] != 'request_error' for _, row in today):
        return 'attempted_today'
    if len(today) >= TRANSPORT_ATTEMPTS_PER_DAY:
        return 'transport_retry_exhausted_today'
    if today and now - max(stamp for stamp, _ in today) < TRANSPORT_BACKOFF:
        return 'transport_backoff'
    return 'ready'


def grouped_by_key(rows):
    grouped = defaultdict(list)
    for row in sorted(rows, key=lambda item: iso_timestamp(item['fetched_at_kst'])):
        grouped[key_of(row)].append(row)
    return grouped


def output_line(row):
    return (json.dumps(row, ensure_ascii=False, sort_keys=True) + '\n').encode('utf-8')


def append_record(path, row):
    with path.open('ab') as stream:
        stream.write(output_line(row))
        stream.flush()
        os.fsync(stream.fileno())


def planned(targets, rows, now):
    records = grouped_by_key(rows)
    today = now.astimezone(KST).date()
    paused = any(row.get('http_status') in HTTP_STOP and iso_timestamp(row['fetched_at_kst']).date() == today
                 for row in rows)
    results = {}
    for key in sorted(targets, key=lambda key: (key[-1], *key[:3])):
        status = decision(key, records[key], now)
        results[key] = 'endpoint_paused_today' if paused and status == 'ready' else status
    return results


def collect(targets, path, now=lambda: datetime.now(KST), request=fetch, pause=clock.sleep):
    rows = repair_archive(path, targets)
    eligibility = planned(targets, rows, now())
    pending = [key for key, status in eligibility.items() if status == 'ready']
    print(f'{len(pending)} eligible requests. {dict(Counter(eligibility.values()))}', flush=True)
    if not pending:
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    attempts = Counter()
    consecutive_failures = 0
    for key in pending:
        started = now().astimezone(KST)
        earliest, last_day = fetch_window(date.fromisoformat(key[-1]))
        if not (started >= earliest and started.date() <= last_day):
            continue
        row = request(key, targets[key], started)
        append_record(path, row)
        status = row['normalized_status']
        attempts[status] += 1
        successful = status in ('events_returned', 'no_records_returned')
        consecutive_failures = 0 if successful else consecutive_failures + 1
        if row.get('interrupted') or row.get('http_status') in HTTP_STOP or consecutive_failures >= RETRY_FAILURE_LIMIT:
            print('Paused GBIS requests after an interruption, access/rate response, or repeated failures.', flush=True)
            break
        pause(0.45)
    print(f'Saved actual attempts: {dict(attempts)}', flush=True)
    return 75 if any(attempts[status] for status in ('invalid_response', 'other_source_status', 'request_error')) else 0


def merge(sources, output, targets):
    if output.exists() or output.resolve() in {source.resolve() for source in sources}:
        raise ValueError('Merge output must be a new path')
    kept, skipped = {}, []
    for source in sources:
        if not source.is_file():
            raise ValueError(f'Missing archive: {source.name}')
        rows, complete_bytes = read_archive(source, targets, skipped_legacy=skipped)
        if complete_bytes != source.stat().st_size:
            raise ValueError(f'Archive has a torn final line: {source.name}')
        for row in rows:
            # Build a deterministic origin-independent key from the compatible record.
            identity = dict(key=key_of(row), time=iso_timestamp(row['fetched_at_kst']).isoformat(),
                            status=row['normalized_status'], http_status=row.get('http_status'),
                            payload=row.get('payload'), error=row.get('error'))
            canonical_key = output_line(identity)
            if canonical_key not in kept or output_line(row) < output_line(kept[canonical_key]):
                kept[canonical_key] = row
    if skipped:
        print(f'Excluded {len(skipped)} legacy pause markers with no actual network request.')
    if not kept:
        raise ValueError('There are no recorded observations to merge')
    ordered = sorted(kept.values(), key=lambda row: (iso_timestamp(row['fetched_at_kst']), key_of(row), output_line(row)))
    with output.open('xb') as stream:
        stream.writelines(output_line(row) for row in ordered)
        stream.flush()
        os.fsync(stream.fileno())
    print(f'Merged {len(ordered)} actual attempts; SHA-256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    for command in ('collect', 'status', 'repair'):
        sub = commands.add_parser(command)
        sub.add_argument('--state', type=Path, required=True)
    combine = commands.add_parser('merge')
    combine.add_argument('--output', type=Path, required=True)
    combine.add_argument('sources', nargs='+', type=Path)
    args = parser.parse_args()
    targets = load_targets()
    if args.command == 'collect':
        return collect(targets, args.state)
    if args.command == 'merge':
        merge(args.sources, args.output, targets)
        return 0
    if args.command == 'repair':
        rows = repair_archive(args.state, targets)
        print(f'Validated {len(rows)} complete recorded attempts')
        return 0
    if args.command == 'status':
        rows, _ = read_archive(args.state, targets)
        for key, status in planned(targets, rows, datetime.now(KST)).items():
            print(','.join((*key, status)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
