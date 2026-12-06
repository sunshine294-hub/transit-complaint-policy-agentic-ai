"""Extract the published GITS averages for Manse-gu and H404 corridor stops."""

import csv
from collections import Counter
import json
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook
from shapely.geometry import Point, shape
from shapely.strtree import STRtree


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1]
FIELDS = (
    'year', 'gits_city', 'rider_category', 'day_type', 'gits_stop_id',
    'gits_stop_number', 'gits_stop_name', 'mean_transfer_minutes',
    'manse_town_code_2026', 'manse_town_name_2026', 'h404_stop',
    'gbis_stop_name_2026', 'stop_longitude', 'stop_latitude', 'source_file',
)


def spreadsheet_rows(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        workbook.active.reset_dimensions()
        yield from workbook.active.values
    finally:
        workbook.close()


def text_cell(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def main():
    station_sheet = spreadsheet_rows(DATA / 'transit/gbis/GGD_StationInfo_M.xlsx')
    station_columns = next(station_sheet)
    stations = {}
    for row in station_sheet:
        station = dict(zip(station_columns, row))
        stop_id = station['STATION_ID']
        if station['X'] and station['Y']:
            point = Point(float(station['X']), float(station['Y']))
            record = (station['STATION_NM'], point)
            if stop_id in stations and record != stations[stop_id]:
                raise ValueError(f'Conflicting GBIS stop rows for {stop_id}')
            stations[stop_id] = record

    towns = json.loads((DATA / 'geography/manse_gu_towns_2026-10-01.geojson').read_text(encoding='utf-8'))['features']
    town_index = STRtree([shape(town['geometry']) for town in towns])
    with (DATA / 'ridership/stcis_2025_h404_corridor_stop_daily_average.csv').open(encoding='utf-8-sig', newline='') as stream:
        h404_stops = {row['gbis_station_id'] for row in csv.DictReader(stream)}

    source_counts = Counter()
    missing_coordinates = Counter()
    focus_counts = Counter()
    seen_keys = set()
    result = []
    for path in sorted(HERE.glob('gits_2025_transfer_time_*.xlsx')):
        with ZipFile(path) as archive:
            if archive.testzip() is not None:
                raise ValueError(f'Invalid workbook: {path.name}')
        rows = spreadsheet_rows(path)
        next(rows)
        if next(rows)[:8] != ('연도', '행정구역', '사용자구분', '일시 구분', '정류소ID', '정류소번호', '정류소명', '환승시간(분)'):
            raise ValueError(f'Unexpected workbook columns: {path.name}')
        expected_city = '화성시' if '_hwaseong_' in path.name else '수원시'
        expected_category = '일반' if '_general.' in path.name else '학생'
        for row in rows:
            year, city, category, day_type, raw_stop_id, raw_number, name, mean_minutes = row[:8]
            if (year, city, category, day_type) != (2025, expected_city, expected_category, '주말'):
                raise ValueError(f'Unexpected scope: {path.name}, {row!r}')
            stop_id = text_cell(raw_stop_id)
            key = (year, city, category, day_type, stop_id)
            if key in seen_keys or not stop_id.isdecimal() or not isinstance(mean_minutes, (int, float)) or mean_minutes < 0:
                raise ValueError(f'Invalid transfer row: {path.name}, {row!r}')
            seen_keys.add(key)
            source_counts[path.name] += 1

            station = stations.get(stop_id)
            town = {}
            name_2026 = lon = lat = ''
            if station is None:
                missing_coordinates[path.name] += 1
            else:
                name_2026, point = station
                lon, lat = point.x, point.y
                candidates = town_index.query(point, predicate='covered_by')
                if len(candidates) > 1:
                    raise ValueError(f'Stop intersects multiple town boundaries: {stop_id}')
                if len(candidates) == 1:
                    town = towns[candidates[0]]['properties']

            h404_stop = stop_id in h404_stops
            if town or h404_stop:
                focus_counts[(city, category, bool(town), h404_stop)] += 1
                result.append((int(year), city, category, day_type, stop_id,
                               text_cell(raw_number), name, mean_minutes,
                               town.get('adm_cd2', ''), town.get('adm_nm', ''), int(h404_stop),
                               name_2026, lon, lat, path.name))

    if len(source_counts) != 4:
        raise ValueError(f'Expected four source workbooks, read {len(source_counts)}')
    output = HERE / 'gits_2025_manse_and_h404_stop_transfer_times.csv'
    with output.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(FIELDS)
        writer.writerows(sorted(result, key=lambda row: (row[4], row[2], row[1])))
    print('Source rows:', dict(source_counts))
    print('Source rows without GBIS coordinates:', dict(missing_coordinates))
    print('Output rows:', len(result), dict(focus_counts))


if __name__ == '__main__':
    main()
