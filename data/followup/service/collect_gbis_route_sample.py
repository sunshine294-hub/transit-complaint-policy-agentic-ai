"""Read public GBIS past-arrival data at one Manse-gu stop sequence per route."""

import argparse
import csv
import json
import ssl
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from itertools import product
from pathlib import Path
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'vulnerability_map'))
from build import ROUTE_BOOK, ROUTE_STOP_BOOK, excluded, workbook_rows
from build_ktdb_stop_hours import REGISTRY, read_features, town_at, towns_lookup
from shapely.geometry import shape

ENDPOINT = 'https://m.gbis.go.kr/api/pastArrival'
KST = timezone(timedelta(hours=9))
SERVICE_DATES = ('2026-11-21', '2026-11-22', '2026-11-24')
KEY_FIELDS = ('route_id', 'route_name', 'station_id', 'station_name', 'stop_sequence')
EVENT_FIELDS = ('arrivalDate', 'depatureDate', 'infotm', 'routeSeq', 'runSeq')


def registry():
    towns, index = towns_lookup()
    stations = {}
    for item in read_features(REGISTRY):
        town = town_at(towns, index, shape(item['geometry']))
        if town:
            lon, lat = item['geometry']['coordinates']
            stations[item['properties']['stop_id']] = dict(item['properties'], lon=lon, lat=lat,
                                                          town_code=town[0], town_name=town[1])
    return stations


def route_sample():
    stops = registry()
    routes = {
        str(row['노선ID']) for row in workbook_rows(ROUTE_BOOK, {'노선ID', '노선번호'})
        if row['노선ID'] and not excluded(row['노선번호'])
    }
    candidates = defaultdict(list)
    max_sequence = defaultdict(int)
    required = {'ROUTE_ID', 'STATION_ID', 'STA_ORDER', 'ROUTE_NM', 'STATION_NM'}
    for row in workbook_rows(ROUTE_STOP_BOOK, required):
        route_id, stop_id = str(row['ROUTE_ID']), str(row['STATION_ID'])
        if route_id not in routes or row['STA_ORDER'] is None:
            continue
        order = int(row['STA_ORDER'])
        max_sequence[route_id] = max(max_sequence[route_id], order)
        if stop_id in stops and not excluded(row['ROUTE_NM'], row['STATION_NM']):
            candidates[route_id].append(dict(zip(KEY_FIELDS, (
                route_id, row['ROUTE_NM'], stop_id, stops[stop_id]['name'], order,
            ))))
    for route_id, entries in sorted(candidates.items()):
        midpoint = (max_sequence[route_id] + 1) / 2
        yield min(entries, key=lambda row: (abs(row['stop_sequence'] - midpoint), row['stop_sequence']))


def fetch(task):
    stop, service_date = task
    query = dict(routeId=stop['route_id'], stationId=stop['station_id'],
                 staOrder=stop['stop_sequence'], sDay=service_date)
    url = ENDPOINT + '?' + urlencode(query)
    record = dict(stop, service_date=service_date, source_url=url)
    sleep(0.8)
    for attempt in range(2):
        record['requested_at_kst'] = datetime.now(KST).isoformat(timespec='seconds')
        try:
            request = Request(url, headers={'Accept': 'application/json'})
            with urlopen(request, context=ssl.create_default_context(), timeout=10) as response:
                payload = json.load(response)['response']
                header = payload['msgHeader']
                record.update(http_status=response.status, result_code=header['resultCode'],
                              result_message=header.get('resultMessage'),
                              api_query_time_kst=header.get('queryTime'))
                events = (payload.get('msgBody') or {}).get('pastArrivalList') or []
                if isinstance(events, dict):
                    events = [events]
                if not isinstance(events, list) or not all(isinstance(event, dict) for event in events):
                    return dict(record, error='Unexpected historical-arrival payload type')
                if any((str(event.get('stationId')), str(event.get('routeId')), str(event.get('staOrder'))) !=
                       (query['stationId'], query['routeId'], str(query['staOrder'])) for event in events):
                    return dict(record, error='Response route/station/sequence mismatch')
                return dict(record, events=[{key: event.get(key) for key in EVENT_FIELDS} for event in events])
        except (HTTPError, URLError, TimeoutError, ValueError, KeyError, AttributeError, TypeError) as error:
            code = getattr(error, 'code', None)
            if attempt or code in (401, 403, 429):
                return dict(record, http_status=code, error=str(error))
            sleep(2)


def time_hour(value, service_date):
    if value:
        value_dt = datetime.fromisoformat(value)
        hours = (value_dt.date() - date.fromisoformat(service_date)).days * 24 + value_dt.hour
        if not 0 <= hours <= 47:
            raise ValueError(f'Event time is out of range: {value}, service date {service_date}')
        return hours
    return None


def longest_departure_gap(events):
    times = sorted(datetime.fromisoformat(event['depatureDate'])
                   for event in events if event['depatureDate'])
    pairs = list(zip(times, times[1:]))
    if not pairs:
        return '', '', ''
    start, end = max(pairs, key=lambda pair: pair[1] - pair[0])
    return ((end - start).total_seconds() / 60,
            start.isoformat(sep=' ', timespec='minutes'),
            end.isoformat(sep=' ', timespec='minutes'))


def output_tables(path):
    coverage = []
    observed_by_query = []
    latest_hour = 23
    stations = registry()
    date_status = defaultdict(Counter)
    unique_queries = set()
    with path.open(encoding='utf-8') as source:
        for line in source:
            record = json.loads(line)
            keys = {field: record[field] for field in (*KEY_FIELDS, 'service_date')}
            station = stations[keys['station_id']]
            keys.update({field: station[field] for field in ('lon', 'lat', 'town_code', 'town_name')})
            query = (keys['route_id'], keys['service_date'])
            assert query not in unique_queries
            unique_queries.add(query)
            events = record.get('events') or []
            if record.get('result_code') == 0 and not record.get('error'):
                status = 'events_returned' if events else 'no_records_returned'
            elif not record.get('error'):
                status = 'api_nonzero'
            else:
                status = 'request_error'
            count = date_status[keys['service_date']]
            count.update({status: 1, 'events': len(events)})
            gap_min, gap_start, gap_end = longest_departure_gap(events)
            row = dict(keys, query_status=status, record_count=len(events),
                       result_code=record.get('result_code'), http_status=record.get('http_status'),
                       source_url=record['source_url'],
                       first_event_kst='', last_event_kst='', max_departure_gap_minutes=gap_min,
                       gap_start_kst=gap_start, gap_end_kst=gap_end)
            if events:
                times = sorted(value for event in events
                               for value in (event['arrivalDate'], event['depatureDate']) if value)
                if times:
                    row.update(first_event_kst=times[0], last_event_kst=times[-1])
            coverage.append(row)
            arrival = defaultdict(int)
            departure = defaultdict(int)
            for event in events:
                value = str(event['infotm'])
                if value != keys['service_date'].replace('-', ''):
                    raise ValueError(f'Event service date {value} differs for sample {query}')
                arrival[time_hour(event['arrivalDate'], keys['service_date'])] += 1
                departure[time_hour(event['depatureDate'], keys['service_date'])] += 1
            count['arrival_timestamps'] += sum(value for hour, value in arrival.items() if hour is not None)
            count['departure_timestamps'] += sum(value for hour, value in departure.items() if hour is not None)
            latest_hour = max([latest_hour, *[hour for hour in (*arrival, *departure) if hour is not None]])
            observed_by_query.append((keys, status, arrival, departure))
    hourly = []
    for keys, status, arrival, departure in observed_by_query:
        has_events = status == 'events_returned'
        for hour in range(latest_hour + 1):
            hourly.append(dict(keys, service_hour=hour, query_status=status,
                               arrival_event_count=arrival[hour] if has_events else '',
                               departure_event_count=departure[hour] if has_events else ''))
    for csv_path, records in ((HERE / 'gbis_route_sample_coverage.csv', coverage),
                              (HERE / 'gbis_route_sample_by_hour.csv', hourly)):
        if records:
            with csv_path.open('w', encoding='utf-8-sig', newline='') as output:
                writer = csv.DictWriter(output, fieldnames=records[0].keys())
                writer.writeheader()
                writer.writerows(records)
    assert sum(row['arrival_event_count'] or 0 for row in hourly) == sum(
        counts['arrival_timestamps'] for counts in date_status.values())
    assert sum(row['departure_event_count'] or 0 for row in hourly) == sum(
        counts['departure_timestamps'] for counts in date_status.values())
    details = dict(route_count=len({route for route, _day in unique_queries}),
                   queries=len(unique_queries), hourly_rows=len(hourly), latest_service_hour=latest_hour,
                   daily_results=date_status)
    (HERE / 'gbis_route_sample_validation.json').write_text(
        json.dumps(details, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(details, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--summarize', action='store_true', help='Read locally saved observations only')
    args = parser.parse_args()
    out = HERE / 'gbis_route_sample_20261121_22_24.jsonl'
    if not args.summarize:
        tasks = list(product(route_sample(), SERVICE_DATES))
        if out.exists():
            with out.open(encoding='utf-8') as cached:
                done = {(row['route_id'], row['service_date']) for line in cached if (row := json.loads(line))}
            tasks = [task for task in tasks if (task[0]['route_id'], task[1]) not in done]
        print(f'{len(tasks)} pending public requests', flush=True)
        with ThreadPoolExecutor(max_workers=2) as pool, out.open('a', encoding='utf-8') as stream:
            for index, record in enumerate(pool.map(fetch, tasks), 1):
                stream.write(json.dumps(record, ensure_ascii=False) + '\n')
                stream.flush()
                if index % 30 == 0 or index == len(tasks):
                    print(f'{index}/{len(tasks)} requests', flush=True)
    output_tables(out)


if __name__ == '__main__':
    main()
