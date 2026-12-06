"""Audit and summarize the public 2026-10-17 Seoul commuting files."""

from collections import Counter
import csv
from decimal import Decimal
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

from download import FILES

HERE = Path(__file__).parent
GEOGRAPHY = HERE.parents[2] / 'geography'
MODE_OR_PURPOSE = {'OA-22657': 'move_trans', 'OA-22300': 'move_purpose'}
MODE_NAMES = {
    '1': 'air', '2': 'train', '3': 'express_bus', '4': 'metropolitan_bus',
    '5': 'local_bus', '6': 'subway', '7': 'walking', '8': 'car', '9': 'other',
}


def scope(code):
    if code.startswith('4159'):
        return 'hwaseong'
    if code.startswith('4111'):
        return 'suwon'
    return 'other'


def read_target_codes():
    official_current = GEOGRAPHY / 'manse_gu_town_registered_population_2026-10.csv'
    with official_current.open(encoding='utf-8-sig', newline='') as stream:
        current = {
            row['town_name']: row['boundary_adm_cd2'][:8]
            for row in csv.DictReader(stream)
        }
    assert len(current) == 10
    return current


def audit(dataset, filename, town_codes):
    path = HERE / filename
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    dimension = MODE_OR_PURPOSE[dataset]
    expected_header = [
        'o_admdong_cd', 'd_admdong_cd', 'st_time_cd', 'fns_time_cd', 'in_forn_div_nm',
        'forn_citiz_nm', dimension, 'move_dist', 'move_time', 'cnt', 'etl_ymd',
    ]
    dates = Counter()
    origins = Counter()
    destinations = Counter()
    values = Counter()
    cross_rows = Counter()
    cross_counts = Counter()
    aggregate_rows = Counter()
    aggregate_counts = Counter()
    with ZipFile(path) as archive:
        members = archive.infolist()
        assert len(members) == 1 and members[0].filename.endswith('.csv'), members
        member = members[0]
        with archive.open(member) as binary, io.TextIOWrapper(
            binary, encoding='utf-8-sig', newline=''
        ) as stream:
            reader = csv.reader(stream)
            header = next(reader)
            assert header == expected_header, header
            for row in reader:
                origin, destination, departure, _, _, _, category, _, _, count, day = row
                dates[day] += 1
                origins[origin] += 1
                destinations[destination] += 1
                values[category] += 1
                origin_scope, destination_scope = scope(origin), scope(destination)
                if {origin_scope, destination_scope} == {'hwaseong', 'suwon'}:
                    key = (origin, destination, category, departure)
                    aggregate_rows[key] += 1
                    number = Decimal(count)
                    aggregate_counts[key] += number
                    direction_key = (origin_scope, destination_scope, category)
                    cross_rows[direction_key] += 1
                    cross_counts[direction_key] += number
    assert dict(dates) == {'20261017': sum(values.values())}, dates
    assert cross_rows, 'No rows found for Hwaseong and Suwon'
    for code in origins.keys() | destinations.keys():
        assert len(code) == 8 and code.isdigit(), code
    csv_name = f'hwaseong_suwon_20261017_{dimension}.csv'
    with (HERE / csv_name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow([
            'origin_code', 'destination_code', dimension, 'source_departure_time_code',
            'source_rows', 'sum_modelled_movement_count',
        ])
        for key, number in sorted(aggregate_rows.items()):
            writer.writerow([*key, number, str(aggregate_counts[key])])
    return {
        'file': filename,
        'size_bytes': path.stat().st_size,
        'sha256': digest,
        'csv_member': member.filename,
        'csv_bytes': member.file_size,
        'zip_member_crc32': f'{member.CRC:08x}',
        'columns': header,
        'utf8_rows': sum(dates.values()),
        'dates': dates,
        'category_source_rows': values,
        'unique_origin_codes': len(origins),
        'unique_destination_codes': len(destinations),
        'manse_town_codes': {
            town: {'code': code, 'origin_rows': origins[code], 'destination_rows': destinations[code]}
            for town, code in town_codes.items()
        },
        'observed_hwaseong_and_suwon_codes': {
            code: {'area': scope(code), 'origin_rows': origins[code], 'destination_rows': destinations[code]}
            for code in sorted(origins.keys() | destinations.keys()) if scope(code) != 'other'
        },
        'hwaseong_suwon_aggregated_csv': csv_name,
        'hwaseong_suwon_aggregated_csv_rows': len(aggregate_rows),
        'hwaseong_suwon_source_rows': sum(cross_rows.values()),
        'hwaseong_suwon_summary': [
            {
                'origin': origin,
                'destination': destination,
                'category': category,
                **({'mode': MODE_NAMES.get(category)} if dimension == 'move_trans' else {}),
                'source_rows': rows,
                'sum_modelled_movement_count': str(cross_counts[(origin, destination, category)]),
            }
            for (origin, destination, category), rows in sorted(cross_rows.items())
        ],
    }


if __name__ == '__main__':
    codes = read_target_codes()
    report = {}
    for dataset, filename in FILES.items():
        print(f'Auditing {filename}', flush=True)
        report[dataset] = audit(dataset, filename, codes)
        print(f'{dataset}: {report[dataset]["utf8_rows"]:,} rows; '
              f'{report[dataset]["hwaseong_suwon_source_rows"]:,} between Hwaseong and Suwon', flush=True)
    (HERE / 'verification.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
    )
