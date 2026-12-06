"""Normalise and aggregate GITS route-hour transfer boarding/alighting counts."""

import csv
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
SOURCE_COLUMNS = ('년도', '월', '지역', '노선', '시•종점 (출발•도착지점)', '일시', '시간',
                  '승차', '하차', '전체', '승차', '하차', '전체', '승차', '하차', '전체')
OUTPUT_COLUMNS = ('year_month', 'city', 'route', 'route_endpoints', 'sample_day_type',
                  'published_hour_band', 'single_boardings', 'single_alightings',
                  'transfer_boardings', 'alightings_after_transfer_boarding',
                  'all_boardings', 'all_alightings')
ROUTES = {'H404', '400', '400A'}


def parse_record(row):
    year, month, city, route, endpoints, day, hour, *counts = row
    route = str(int(route)) if isinstance(route, (int, float)) else route
    if city != '화성시' or route not in ROUTES or day not in {'평일', '주말'} or not hour:
        raise ValueError(f'Unexpected route or sample scope: {row!r}')
    numbers = tuple(int(value) for value in counts)
    if len(numbers) != 9 or any(n < 0 or (isinstance(v, float) and v != n) for v, n in zip(counts, numbers)):
        raise ValueError(f'Invalid count values: {row!r}')
    b0, a0, sum0, b1, a1, sum1, ball, aall, sumall = numbers
    if (b0 + a0, b1 + a1, ball + aall, b0 + b1, a0 + a1) != (sum0, sum1, sumall, ball, aall):
        raise ValueError(f'Count totals do not reconcile: {row!r}')
    return (f'{int(year):04d}-{int(month):02d}', city, route, endpoints,
            'representative_wednesday' if day == '평일' else 'representative_saturday',
            hour, b0, a0, b1, a1, ball, aall)


def october_rows():
    path = DATA / 'ridership/gits_2026-10_h404_400_400a_route_hourly.xlsx'
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook['PassengersByRoute']
        sheet.reset_dimensions()
        values = sheet.values
        next(values)
        next(values)
        if next(values) != SOURCE_COLUMNS:
            raise ValueError('Unexpected October workbook column headers')
        return [parse_record(row) for row in values]
    finally:
        workbook.close()


def historical_h404_rows():
    path, = (DATA / 'capstone').rglob('*2023-01_2026-09.csv')
    with path.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.reader(stream)
        next(reader)
        return [parse_record(row) for row in reader if row[3] == 'H404']


def write_csv(path, header, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)


def main():
    october = october_rows()
    historical = historical_h404_rows()
    rows = historical + october
    keys = {(row[0], row[2], row[4], row[5]) for row in rows}
    if len(keys) != len(rows):
        raise ValueError('Duplicate month, route, sample day and hour')
    if len(october) != 128 or {row[0] for row in october} != {'2026-10'}:
        raise ValueError('Unexpected October workbook coverage')
    grouped = defaultdict(list)
    for row in rows:
        grouped[row[:5]].append(row)

    summary = []
    for key, reported in sorted(grouped.items()):
        _, _, _, _, _, _, b0, a0, b1, a1, ball, aall = zip(*reported)
        boardings = sum(ball)
        transfer_share = round(sum(b1) / boardings, 6) if boardings else ''
        summary.append((*key, len(reported), sum(b0), sum(a0), sum(b1), sum(a1),
                        boardings, sum(aall), transfer_share))

    write_csv(HERE / 'gits_route_hour_2026-10_observed_transfer.csv', OUTPUT_COLUMNS, sorted(october))
    write_csv(HERE / 'gits_route_sample_day_observed_transfer.csv',
              (*OUTPUT_COLUMNS[:5], 'published_hour_count', *OUTPUT_COLUMNS[6:],
               'share_of_boardings_classified_as_transfer'), summary)
    print(f'October route-hour records: {len(october)}')
    print(f'Historical H404 route-hour records: {len(historical)}')
    print(f'Aggregated route/sample-day records: {len(summary)}')


if __name__ == '__main__':
    main()
