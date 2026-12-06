"""Acquire a bounded set of public GBIS mobile past-arrival responses."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from threading import Event, local
from urllib.parse import parse_qs, urlsplit

import requests

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
H404 = '233000378'
SUWON = (H404, '201000592', '61')
ENDPOINT = 'https://m.gbis.go.kr/api/pastArrival'
KEYS = ('routeId', 'stationId', 'staOrder', 'sDay')
ARCHIVES = (
    'transit/schedules/gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.jsonl',
    'extra_transit/gbis_h404_alternatives_observed_20261121_24.jsonl',
    'followup/field/gbis_bio_valley_connections_20261121_22_24.jsonl',
)
KST = timezone(timedelta(hours=9))
CLIENT = local()
PAUSE = Event()


def records(path):
    with path.open(encoding='utf-8') as stream:
        for line in stream:
            if line.endswith('\n'):
                yield json.loads(line)


def key_of(row):
    return tuple(str(row[field]) for field in KEYS)


def sources():
    stops, archive = {}, {}
    for source in ARCHIVES:
        for row in records(DATA / source):
            parts = urlsplit(row['url'])
            if parts.path != '/api/pastArrival':
                continue
            params = {key: values[0] for key, values in parse_qs(parts.query).items()}
            key = key_of(params)
            name = row.get('station_name') or ('바이오단지종점' if key[1] == '233000297' else '')
            stops[key[:3]] = name
            payload = row.get('payload')
            if payload and payload.get('response', {}).get('msgHeader', {}).get('resultCode') in (0, 4):
                archive[key] = dict(params, station_name=name, url=row['url'], payload=payload,
                                    source_archive=source, http_status=row.get('http_status', 200))
    assert len(stops) == 163 and sum(stop[0] == H404 for stop in stops) == 124, len(stops)
    assert all(stops.values())
    return stops, archive


def fetch(params):
    query = {key: params[key] for key in KEYS}
    url = requests.Request('GET', ENDPOINT, params=query).prepare().url
    halted = dict(params, url=url, error='halted after HTTP authorization or rate-limit response')
    if PAUSE.is_set():
        return halted
    if not hasattr(CLIENT, 'session'):
        CLIENT.session = requests.Session()
        CLIENT.session.headers.update({'Accept': 'application/json'})
    if PAUSE.wait(0.45):
        return halted
    for attempt in range(2):
        if PAUSE.is_set():
            return halted
        status = None
        started = datetime.now(KST).isoformat(timespec='seconds')
        try:
            response = CLIENT.session.get(url, timeout=(5, 9))
            status = response.status_code
            response.raise_for_status()
            payload = response.json()
            code = payload['response']['msgHeader']['resultCode']
            if str(code) not in ('0', '4'):
                raise ValueError(f'GBIS application resultCode {code}')
            return dict(params, url=url, payload=payload, http_status=status, fetched_at_kst=started)
        except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
            error = str(exc)
            if status in (401, 403, 429):
                PAUSE.set()
                break
            if attempt == 0 and PAUSE.wait(1.5):
                return halted
    return dict(params, url=url, http_status=status, fetched_at_kst=started, error=error)


def successful(row):
    code = row.get('payload', {}).get('response', {}).get('msgHeader', {}).get('resultCode')
    return not row.get('error') and str(code) in ('0', '4')


def capture(path, tasks, archive):
    retained = {key_of(row): row for row in records(path) if successful(row)} if path.exists() else {}
    checkpoint = path.with_suffix('.partial.jsonl')
    if checkpoint.exists():
        retained.update({key_of(row): row for row in records(checkpoint) if successful(row)})
    missing = [key for key in tasks if key not in retained]
    pending = [key for key in missing if key not in archive]
    print(f'{path.name}: {len(tasks)} queries, {len(pending)} network, {len(retained)} checkpointed', flush=True)
    with checkpoint.open('a', encoding='utf-8', newline='\n') as stream:
        for key in missing:
            if key in archive:
                row = archive[key]
                retained[key] = row
                stream.write(json.dumps(row, ensure_ascii=False) + '\n')
        stream.flush()
        with ThreadPoolExecutor(max_workers=6) as executor:
            inputs = (dict(zip(KEYS, key), station_name=tasks[key]) for key in pending)
            errors = 0
            for index, row in enumerate(executor.map(fetch, inputs), 1):
                retained[key_of(row)] = row
                stream.write(json.dumps(row, ensure_ascii=False) + '\n')
                errors += bool(row.get('error'))
                if index % 20 == 0 or index == len(pending):
                    stream.flush()
                if index % 100 == 0 or index == len(pending):
                    print(f'{path.name}: {index}/{len(pending)} network queries, {errors} errors', flush=True)
    with path.open('w', encoding='utf-8', newline='\n') as stream:
        for key in tasks:
            stream.write(json.dumps(retained[key], ensure_ascii=False) + '\n')
    checkpoint.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--first', type=date.fromisoformat, default=date(2026, 11, 8))
    parser.add_argument('--last', type=date.fromisoformat, default=date(2026, 11, 24))
    parser.add_argument('--scope', choices=('h404', 'connections', 'probe'), required=True)
    args = parser.parse_args()
    stops, archive = sources()
    days = [(args.first + timedelta(days=i)).isoformat() for i in range((args.last - args.first).days + 1)]
    ordered = sorted(stops, key=lambda key: (key[0], int(key[2]), key[1]))
    if args.scope == 'probe':
        selected = [SUWON]
        archive = {}
    else:
        selected = [stop for stop in ordered if (stop[0] == H404) == (args.scope == 'h404')]
    tasks = {(*stop, day): stops[stop] for day in days for stop in selected}
    path = HERE / f'gbis_{args.scope}_{days[0]}_to_{days[-1]}.jsonl'
    capture(path, tasks, archive)


if __name__ == '__main__':
    main()
