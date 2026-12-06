"""Collect publicly displayed GBIS H404 past arrivals for selected service dates."""

import argparse
import csv
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from itertools import product
from pathlib import Path
from time import sleep
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
STOP_LIST = ROOT / 'ridership' / 'stcis_2025_h404_corridor_stop_daily_average.csv'
ENDPOINT = 'https://m.gbis.go.kr/api/pastArrival'
ROUTE_ID = '233000378'
EVENT_FIELDS = (
    'infotm', 'routeId', 'vehId', 'routeSeq', 'runSeq', 'staOrder', 'stationId',
    'arrivalDate', 'depatureDate', 'RArrivalDate', 'density',
)


def fetch(task):
    service_date, order, station_id, station_name = task
    url = ENDPOINT + '?' + urlencode(dict(
        routeId=ROUTE_ID, stationId=station_id, staOrder=order, sDay=service_date,
    ))
    record = dict(service_date=service_date, stop_sequence=order,
                  station_id=station_id, station_name=station_name, url=url)
    sleep(0.8)
    for retry in range(3):
        try:
            request = Request(url, headers={'Accept': 'application/json'})
            with urlopen(request, timeout=18) as response:
                payload = json.load(response)
                return dict(record, http_status=response.status, payload=payload)
        except (URLError, TimeoutError, ValueError) as error:
            if retry == 2 or getattr(error, 'code', None) in (401, 403, 429):
                return dict(record, error=str(error))
            sleep(2 ** retry)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dates', nargs='+', type=date.fromisoformat)
    args = parser.parse_args()
    dates = sorted({day.isoformat() for day in args.dates})
    with STOP_LIST.open(encoding='utf-8-sig', newline='') as handle:
        stops = [
            (int(row['gbis_stop_sequence']), row['gbis_station_id'], row['gbis_station_name'])
            for row in csv.DictReader(handle)
            if row['gbis_route_id'] == ROUTE_ID and row['gbis_station_id']
        ]
    assert len(stops) == len({order for order, _, _ in stops})
    label = '_and_'.join(dates)
    raw_path = OUTPUT / f'gbis_h404_past_arrivals_{label}.jsonl'
    csv_path = OUTPUT / f'gbis_h404_past_arrivals_{label}.csv'
    # Interleave dates for each stop so an interrupted run covers both days.
    tasks = [(day, *stop) for stop, day in product(stops, dates)]
    fields = ('requested_service_date', 'station_name', *EVENT_FIELDS)
    with (ThreadPoolExecutor(max_workers=2) as executor,
          raw_path.open('w', encoding='utf-8', newline='\n') as raw,
          csv_path.open('w', encoding='utf-8-sig', newline='') as output):
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        success = rows = 0
        for index, record in enumerate(executor.map(fetch, tasks), 1):
            raw.write(json.dumps(record, ensure_ascii=False) + '\n')
            result = record.get('payload', {}).get('response', {})
            header = result.get('msgHeader', {})
            body = result.get('msgBody') or {}
            if header.get('resultCode') == 0:
                success += 1
                for event in body.get('pastArrivalList') or []:
                    writer.writerow(dict(
                        requested_service_date=record['service_date'],
                        station_name=record['station_name'],
                        **{key: event.get(key) for key in EVENT_FIELDS},
                    ))
                    rows += 1
            if index % 20 == 0 or index == len(tasks):
                raw.flush()
                output.flush()
                print(f'{index}/{len(tasks)} requests, {success} successful, {rows} events', flush=True)


if __name__ == '__main__':
    main()
