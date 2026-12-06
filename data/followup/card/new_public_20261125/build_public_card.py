"""Validate the public files and extract the Manse-gu and H404 records."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from hashlib import sha256
from io import BytesIO, TextIOWrapper
from pathlib import Path
from zipfile import ZipFile
import csv
import gzip
import json
import re
import tarfile

from bs4 import BeautifulSoup
from openpyxl import load_workbook


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
COUNT_FIELDS = ('boardings', 'first_boardings', 'transfer_boardings', 'alightings')
GITS_FIELDS = ('single_boardings', 'single_alightings', 'transfer_boardings',
               'alightings_after_transfer_boarding', 'all_boardings', 'all_alightings')


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def write_csv(name, fields, rows):
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as stream:
        output = csv.writer(stream)
        output.writerow(fields)
        output.writerows(rows)


def parse_count(value):
    if value in ('', None):
        return None
    number = Decimal(str(value))
    if not number.is_finite() or number < 0 or number != int(number):
        raise ValueError(f'Invalid count: {value!r}')
    return int(number)


def province_rows(day_rows, expected_date, towns, h404):
    focus = []
    seen = set()
    seen_focus_ids = set()
    audit = Counter()
    service_date = f'{expected_date[:4]}-{expected_date[4:6]}-{expected_date[6:]}'
    for raw in day_rows:
        if not raw:
            audit['blank_source_lines'] += 1
            continue
        observed_date, city, stop_id, ars, name, *counts = raw
        if observed_date != expected_date or len(counts) != 4:
            raise ValueError(f'Unexpected row shape: {raw!r}')
        key = (city, stop_id)
        if key in seen:
            audit['repeated_city_station_key_rows'] += 1
        seen.add(key)
        audit['source_rows'] += 1
        board, first, transfer, alight = (parse_count(value) for value in counts)
        if None in (board, first, transfer, alight):
            audit['rows_with_blank_counts'] += 1
        if None not in (board, first, transfer) and board != first + transfer:
            audit['unexpected_boarding_sum_rows'] += 1
        town = towns.get(stop_id)
        on_route = stop_id in h404
        if town is None and not on_route:
            continue
        seen_focus_ids.add(stop_id)
        audit['focus_rows'] += 1
        audit['focus_within_manse_rows'] += town is not None
        audit['focus_h404_stop_rows'] += on_route
        audit['focus_with_blank_counts'] += None in (board, first, transfer, alight)
        audit['focus_zero_reported_boardings'] += board == 0
        focus.append((service_date, city, stop_id, ars, name, board, first, transfer, alight,
                      town[0] if town else '', town[1] if town else '', int(on_route)))
    audit['focus_distinct_date_station_pairs'] = len(seen_focus_ids)
    audit['expected_manse_ids_absent_in_source'] = len(towns.keys() - seen_focus_ids)
    audit['expected_h404_ids_absent_in_source'] = len(h404 - seen_focus_ids)
    return focus, audit


def collect_province(towns, h404):
    fields = ('service_date', 'source_jurisdiction', 'gbis_station_id', 'ars', 'source_station_name',
              *COUNT_FIELDS, 'manse_town_code_2026', 'manse_town_name_2026', 'h404_stop')
    results = {}
    daily_coverage = []
    for archive_source in sorted(HERE.glob('gg_stop_boarding_alighting_*.source.zip')):
        month = re.search(r'\d{4}-\d\d', archive_source.name).group()
        output_rows, totals = [], Counter()
        with ZipFile(archive_source) as archive:
            if archive.testzip() is not None or len(archive.namelist()) != 1:
                raise ValueError(f'Invalid province ZIP: {archive_source.name}')
            with tarfile.open(fileobj=BytesIO(archive.read(archive.namelist()[0]))) as tar:
                dates = []
                for member in tar.getmembers():
                    match = re.fullmatch(r'CARD_STATION(?:04|45)_(\d{8})\.csv\.gz', member.name)
                    if not match or not member.isfile():
                        raise ValueError(f'Unexpected archive member: {member.name}')
                    compact = match[1]
                    current_date = date(int(compact[:4]), int(compact[4:6]), int(compact[6:]))
                    dates.append(current_date)
                    with gzip.GzipFile(fileobj=tar.extractfile(member)) as zipped:
                        with TextIOWrapper(zipped, encoding='cp949', newline='') as stream:
                            parser = csv.reader(stream)
                            columns = next(parser)
                            if columns != ['승하차일자', '관할관청', '정류소ID', '정류소번호', '정류소명', '승차합계', '초승', '환승', '하차']:
                                raise ValueError(f'Unexpected province CSV columns: {columns}')
                            focus, audit = province_rows(parser, compact, towns, h404)
                            totals.update(audit)
                            output_rows.extend(focus)
                            daily_coverage.append(dict(service_date=current_date.isoformat(), **audit))
                first = date.fromisoformat(month + '-01')
                expected = [first + timedelta(days=i) for i in range(31) if (first + timedelta(days=i)).month == first.month]
                if dates != expected:
                    raise ValueError(f'Unexpected province archive date range: {dates}')
        write_csv(f'gg_manse_h404_stop_day_{month}.csv', fields, output_rows)
        results[archive_source.name] = dict(totals, days=len(dates), first=str(dates[0]), last=str(dates[-1]),
                                           focus_distinct_station_ids=len({row[2] for row in output_rows}),
                                           sha256=sha256(archive_source.read_bytes()).hexdigest())

    sample_source = HERE / 'gg_stop_boarding_alighting_2025-06-01.source.csv'
    with sample_source.open(encoding='cp949', newline='') as stream:
        parser = csv.reader(stream)
        columns = next(parser)
        if columns != ['일자', '시군명', '정류소아이디', '정류소ARS', '정류소명', '승차인원합계', '최초승차인원수', '환승인원수', '하차인원합계']:
            raise ValueError(f'Unexpected sample CSV columns: {columns}')
        output_rows, audit = province_rows(parser, '20250601', towns, h404)
    write_csv('gg_manse_h404_stop_day_2025-06-01_sample.csv', fields, output_rows)
    results[sample_source.name] = dict(audit, days=1, sha256=sha256(sample_source.read_bytes()).hexdigest())
    coverage_fields = ('service_date', *sorted(set().union(*(set(row) for row in daily_coverage)) - {'service_date'}))
    write_csv('gg_stop_day_coverage_2026-08_to_09.csv', coverage_fields,
              [[row.get(field, 0) for field in coverage_fields] for row in daily_coverage])
    return results


def collect_gits():
    records = []
    dedup = set()
    audits = {}
    for path in sorted(HERE.glob('gits*.source.xlsx')):
        with ZipFile(path) as archive:
            if archive.testzip() is not None:
                raise ValueError(f'Invalid GITS workbook: {path.name}')
        with_path = load_workbook(path, read_only=True, data_only=True)
        with_path.active.reset_dimensions()
        rows = list(with_path.active.values)
        with_path.close()
        if rows[2][:7] != ('년도', '월', '지역', '노선', '시•종점 (출발•도착지점)', '일시', '시간'):
            raise ValueError(f'Unexpected GITS headings: {path.name}')
        audits[path.name] = {'rows': len(rows)-3, 'sha256': sha256(path.read_bytes()).hexdigest()}
        for y, m, city, route, termini, sample, hour, *counts in rows[3:]:
            name = str(int(route)) if isinstance(route, (int, float)) else route
            b1, a1, s1, b2, a2, s2, b, a, total = [parse_count(count) for count in counts]
            if (b1 + a1, b2 + a2, b + a, b1 + b2, a1 + a2) != (s1, s2, total, b, a):
                raise ValueError(f'GITS counts do not reconcile in {path.name}')
            key = (f'{int(y):04d}-{int(m):02d}', name, sample, hour)
            if key in dedup:
                raise ValueError(f'Duplicate GITS route-hour key: {key}')
            dedup.add(key)
            records.append((*key, city, termini, b1, a1, b2, a2, b, a))
    write_csv('gits_route_hour_2026-10_to_11_new.csv',
              ('year_month', 'route', 'representative_day', 'published_hour_band', 'city', 'termini', *GITS_FIELDS), sorted(records))
    audits['row_count'] = len(records)
    h404_totals = defaultdict(Counter)
    for month, route, sample, _, _, _, _, _, transfers, _, board, alight in records:
        if month == '2026-11' and route == 'H404':
            h404_totals[sample].update({'hours': 1, 'boardings': board, 'alightings': alight, 'transfer_boardings': transfers})
    audits['h404_2026_11'] = dict(h404_totals)
    return audits


def collect_stcis(corridor):
    records = defaultdict(list)
    files = {}
    for path in sorted((HERE / 'stcis').glob('*.source.html')):
        ars, day = path.name.removesuffix('.source.html').split('_')
        parsed = BeautifulSoup(path.read_bytes(), 'html.parser')
        name, returned_ars, returned_date = parsed.select_one('#firstcol').stripped_strings
        if (returned_ars, returned_date[:10]) != (ars, day):
            raise ValueError(f'STCIS station or date mismatch: {path.name}')
        hours = [cell.get_text(strip=True) for cell in parsed.select('#table_header td[colspan="2"]')]
        if not hours:
            hours = [cell.get_text(strip=True) for cell in parsed.select('td[colspan="2"].header_style')]
        values = [parse_count(cell.get_text(strip=True).replace(',', '')) for cell in parsed.select('#table_div tr#firstTr td')]
        if hours != [f'{i:02d}' for i in (*range(4, 24), *range(4))] or len(values) != 48:
            raise ValueError(f'STCIS hours or counts are incomplete: {path.name}')
        candidates = {row['gbis_station_id'] for row in corridor if row['ars_code'] == ars}
        gbis_id, = candidates
        records[day[:7]].extend((day, ars, gbis_id, name, hour, values[i * 2], values[i * 2 + 1])
                                for i, hour in enumerate(hours))
        files[path.name] = sha256(path.read_bytes()).hexdigest()
    counts = {}
    for month, monthly in sorted(records.items()):
        dates = sorted({row[0] for row in monthly})
        keys = {(row[0], row[1], row[4]) for row in monthly}
        if len(keys) != len(monthly):
            raise ValueError(f'Duplicate STCIS date, ARS and hour keys: {month}')
        write_csv(f'stcis_h404_corridor_stop_hour_{dates[0]}_to_{dates[-1][-2:]}.csv',
                  ('service_date', 'ars', 'gbis_station_id', 'station_name', 'hour', 'boardings', 'alightings'), monthly)
        counts[month] = {'row_count': len(monthly), 'dates': dates}
    coverage = read_csv(HERE / 'stcis_station_day_query_coverage.csv')
    published = {f'{row["ars"]}_{row["service_date"]}.source.html': row['sanitized_response_sha256']
                 for row in coverage if row['query_status'] == 'published'}
    if published != files or len(coverage) != len({(row['service_date'], row['ars']) for row in coverage}):
        raise ValueError('STCIS source files and query coverage disagree')
    return {'months': counts, 'query_status': dict(Counter(row['query_status'] for row in coverage)), 'files': files}


def main():
    towns = {row['gbis_station_id']: (row['town_code'], row['town_name'])
             for row in read_csv(DATA / 'followup/service/ktdb_manse_gbis_stop_coverage.csv')}
    corridor = read_csv(DATA / 'ridership/stcis_2025_h404_corridor_stop_daily_average.csv')
    h404 = {row['gbis_station_id'] for row in corridor if row['gbis_station_id'] != '277103124'}
    audits = {'scope': {'manse_registered_station_ids': len(towns), 'h404_distinct_boarding_station_ids': len(h404)},
              'gits': collect_gits(), 'stcis': collect_stcis(corridor), 'province': collect_province(towns, h404)}
    (HERE / 'verification.json').write_text(json.dumps(audits, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(audits, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
