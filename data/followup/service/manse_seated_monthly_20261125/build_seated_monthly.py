"""Summarize public STOP ledger counts and leave identifying fields in the raw source."""

import csv
import hashlib
import io
import json
import re
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path


HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / 'manse_seat_history_20261125'
ARCHIVE = SOURCE / 'manse_seated_bus_operation_ledgers_2026.zip'
INDEX = SOURCE / 'manse_seated_bus_ledger_member_index.csv'
FIRST_DAY = date(2026, 1, 1)
LAST_DAY = date(2026, 10, 31)
MEMBER_NAME = re.compile(r'(\d+)_(\d+)_(\d{8})_STOP\.csv')
TRIP_RATE_CELL = re.compile(r'\d+(?:\.\d+)?(\(미운행\))?')
SOURCE_NONOPERATION_COUNT = 'source_nonoperation_labeled_trips'
DAILY_MEASURES = ('recorded_trips', 'planned_detections_per_recorded_trip',
                  'planned_detection_events_for_recorded_trips', 'detected_events',
                  'source_daily_collection_pct', SOURCE_NONOPERATION_COUNT)


def read_report(archive, indexed):
    member = archive.getinfo(indexed['zip_member'])
    identity = MEMBER_NAME.fullmatch(member.filename.rsplit('/', 1)[-1])
    if identity is None or identity.groups() != tuple(indexed[name] for name in
            ('route_id', 'source_card_route_id', 'service_date')):
        raise ValueError(f'Unexpected index identity: {member.filename}')
    if member.file_size != int(indexed['source_bytes']) or f'{member.CRC:08x}' != indexed['source_crc32']:
        raise ValueError(f'ZIP metadata mismatch: {member.filename}')
    # The full member read verifies its CRC. Only numeric summary values leave this function.
    lines = archive.read(member).splitlines()[:10]
    rows = list(csv.reader(io.StringIO('\n'.join(line.decode('cp949') for line in lines))))
    if len(rows) != 10 or rows[0][:2] != ['운행일', indexed['service_date']] or rows[1][0] != '노선번호':
        raise ValueError(f'Unexpected ledger date or layout: {member.filename}')
    if rows[1][1].strip().removesuffix('번') != indexed['route_name']:
        raise ValueError(f'Ledger route labels differ: {member.filename}')
    if (rows[4][0], rows[6][0], rows[6][3], rows[7][0]) != ('총운행회차', '계획검지수', '검지수▶', '평균수집률(%)'):
        raise ValueError(f'Unexpected count labels: {member.filename}')

    trips = int(rows[4][1].strip().removesuffix('회'))
    planned_per_trip = int(rows[6][1].strip().removesuffix('개'))
    daily_rate = Decimal(rows[7][1].strip())
    detections = [int(value) for value in rows[6][4:] if value.strip()]
    if trips < 0 or planned_per_trip <= 0 or not 0 <= daily_rate <= 100:
        raise ValueError(f'Out-of-range counts or collection rate: {member.filename}')
    if len(detections) != trips or any(not 0 <= n <= planned_per_trip for n in detections):
        raise ValueError(f'Detection columns do not match recorded trips: {member.filename}')
    trip_rates = [TRIP_RATE_CELL.fullmatch(value.strip()) for value in rows[7][4:]]
    if rows[7][3] != '수집률(%)▶' or len(trip_rates) != trips or any(rate is None for rate in trip_rates):
        raise ValueError(f'Unexpected trip collection-rate columns: {member.filename}')
    labeled_trips = sum(rate.group(1) is not None for rate in trip_rates)
    return dict(zip(DAILY_MEASURES, (trips, planned_per_trip, planned_per_trip * trips, sum(detections),
                                      daily_rate, labeled_trips)))


def daily_rows():
    with INDEX.open(encoding='utf-8-sig', newline='') as stream:
        index = list(csv.DictReader(stream))
    routes, records = {}, {}
    with zipfile.ZipFile(ARCHIVE) as archive:
        paths = {row['zip_member'] for row in index}
        if len(paths) != len(index) or len(archive.infolist()) != len(index) or set(archive.namelist()) != paths:
            raise ValueError('ZIP and index members differ')
        for row in index:
            route_id, route_name = row['route_id'], row['route_name']
            if routes.setdefault(route_id, route_name) != route_name:
                raise ValueError(f'Inconsistent names for route {route_id}')
            service_date = date.fromisoformat(row['service_date'])
            key = (route_id, service_date)
            if key in records or not FIRST_DAY <= service_date <= LAST_DAY:
                raise ValueError(f'Duplicate or out-of-range route-day: {key}')
            records[key] = read_report(archive, row)
    if len(routes) != 12:
        raise ValueError(f'Expected 12 seated routes, found {len(routes)}')

    for route_id, route_name in sorted(routes.items()):
        for offset in range((LAST_DAY - FIRST_DAY).days + 1):
            day = FIRST_DAY + timedelta(days=offset)
            values = records.get((route_id, day))
            yield dict(route_id=route_id, route_name=route_name, service_date=day.isoformat(),
                       ledger_status='valid' if values is not None else 'missing_ledger',
                       **(values or dict.fromkeys(DAILY_MEASURES)))


def round_value(value):
    return value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def monthly_rows(daily):
    groups = defaultdict(list)
    for row in daily:
        groups[(row['route_id'], row['route_name'], row['service_date'][:7])].append(row)
    for (route_id, route_name, month), days in sorted(groups.items()):
        valid = [row for row in days if row['ledger_status'] == 'valid']
        rates = [row['source_daily_collection_pct'] for row in valid]
        trips = sum(row['recorded_trips'] for row in valid)
        planned = sum(row['planned_detection_events_for_recorded_trips'] for row in valid)
        detected = sum(row['detected_events'] for row in valid)
        labeled_trips = sum(row[SOURCE_NONOPERATION_COUNT] for row in valid)
        yield dict(route_id=route_id, route_name=route_name, year_month=month,
                   calendar_days=len(days), valid_days=len(valid), missing_days=len(days) - len(valid),
                   recorded_trips=trips if valid else None,
                   recorded_trips_per_valid_day=round_value(Decimal(trips) / len(valid)) if valid else None,
                   source_daily_collection_mean_pct=round_value(sum(rates) / len(rates)) if rates else None,
                   source_daily_collection_min_pct=min(rates, default=None),
                   planned_detection_events_for_recorded_trips=planned if valid else None,
                   detected_events=detected if valid else None,
                   pooled_detection_pct=round_value(Decimal(100) * detected / planned) if planned else None,
                   source_nonoperation_labeled_trips=labeled_trips if valid else None)


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=tuple(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    daily = list(daily_rows())
    monthly = list(monthly_rows(daily))
    example, = [row for row in monthly if row['route_name'] == '5609' and row['year_month'] == '2026-10']
    valid = [row for row in daily if row['ledger_status'] == 'valid']
    labeled_trips = sum(row[SOURCE_NONOPERATION_COUNT] for row in valid)
    checks = {
        'full_route_month_scope': len(monthly) == 120,
        'daily_scope_matches_available_ledgers': len(valid) == len(daily) == 3648,
        'route_5609_october_reproduced': (example['recorded_trips'], example['valid_days']) == (929, 31),
        'source_nonoperation_counts_reproduced': (labeled_trips, example[SOURCE_NONOPERATION_COUNT]) == (172, 3),
        'monthly_totals_reconcile': all(sum(row[field] for row in valid) == sum(row[field] or 0 for row in monthly)
            for field in ('recorded_trips', 'planned_detection_events_for_recorded_trips', 'detected_events',
                          SOURCE_NONOPERATION_COUNT)),
    }
    if not all(checks.values()):
        raise ValueError(f'Archive scope or totals did not reconcile: {checks}')

    daily_path = HERE / 'manse_seated_route_daily_2026-01_to_10.csv'
    monthly_path = HERE / 'manse_seated_route_monthly_2026-01_to_10.csv'
    write_csv(daily_path, daily)
    write_csv(monthly_path, monthly)
    review = {
        'period': [FIRST_DAY.isoformat(), LAST_DAY.isoformat()], 'routes': 12,
        'monthly_rows': len(monthly), 'daily_rows': len(daily), 'valid_days': len(valid),
        'missing_days': len(daily) - len(valid), 'recorded_trips': sum(row['recorded_trips'] for row in valid),
        SOURCE_NONOPERATION_COUNT: labeled_trips,
        'route_days_with_source_nonoperation_labels': sum(row[SOURCE_NONOPERATION_COUNT] > 0 for row in valid),
        'route_months_with_source_nonoperation_labels': sum((row[SOURCE_NONOPERATION_COUNT] or 0) > 0 for row in monthly),
        'source_daily_rate_and_pooled_rate_differ_more_than_0_05_pp': sum(
            abs(row['source_daily_collection_pct'] - Decimal(100) * row['detected_events'] /
                row['planned_detection_events_for_recorded_trips']) > Decimal('0.05')
            for row in valid if row['planned_detection_events_for_recorded_trips']),
        'example_5609_2026_10': example, 'checks': checks,
        'sha256': {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                   for path in (ARCHIVE, INDEX, monthly_path, daily_path)},
    }
    encoded = json.dumps(review, ensure_ascii=False, indent=2, default=str) + '\n'
    (HERE / 'verification.json').write_text(encoded, encoding='utf-8')
    print(encoded)


if __name__ == '__main__':
    main()
