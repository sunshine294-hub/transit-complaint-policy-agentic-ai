"""Rebuild and audit all published pages for ten Manse towns in both directions.

Offline only. Unacquired reports remain unknown, never zero demand.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import csv
import hashlib
import json
from pathlib import Path
import re

from bs4 import BeautifulSoup
from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TOWNS = {
    '4159110100': '새솔동', '4159125000': '우정읍', '4159125300': '향남읍',
    '4159125600': '남양읍', '4159131000': '마도면', '4159132000': '송산면',
    '4159133000': '서신면', '4159134000': '팔탄면', '4159135000': '장안면',
    '4159136000': '양감면',
}
KEY_FIELDS = ('service_date', 'origin_province', 'origin_city', 'origin_town',
              'destination_province', 'destination_city', 'destination_town')
VALUE_FIELDS = ('reported_trips', 'reported_time_minutes', 'reported_distance_m')
ROW_FIELDS = KEY_FIELDS + VALUE_FIELDS + ('scope', 'source_files', 'directions_observed')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save_csv(path, records, fields):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(records)


def expanded_rows(soup):
    pending = {}
    result = []
    for tr in soup.select('table.main_tb tr'):
        cells = tr.find_all(['td', 'th'], recursive=False)
        if not cells:
            continue
        current = {k: v[0] for k, v in pending.items()}
        following = {k: (v[0], v[1] - 1) for k, v in pending.items() if v[1] > 1}
        col = 0
        for cell in cells:
            while col in current:
                col += 1
            text = cell.get_text(' ', strip=True)
            colspan = int(cell.get('colspan', 1))
            rowspan = int(cell.get('rowspan', 1))
            for offset in range(colspan):
                current[col + offset] = text
                if rowspan > 1:
                    following[col + offset] = (text, rowspan - 1)
            col += colspan
        pending = following
        if current:
            result.append([current.get(c, '') for c in range(max(current) + 1)])
    return result


def parse_page(path, day, code, direction):
    soup = BeautifulSoup(path.read_text(encoding='utf-8'), 'html.parser')
    expanded = expanded_rows(soup)
    totals = [int(r[7].replace(',', '')) for r in expanded
              if len(r) == 10 and r[0] == '합계']
    if len(totals) != 1:
        raise ValueError(f'{path.name}: expected one report total, found {len(totals)}')
    data = [r for r in expanded if r and re.match(r'^\d{4}-\d{2}-\d{2}', r[0])]
    parsed = []
    for row in data:
        if len(row) != 10 or not row[0].startswith(day):
            raise ValueError(f'{path.name}: date or ten-column schema mismatch')
        selected = tuple(row[1:4] if direction == 'outbound' else row[4:7])
        if selected[0] != '경기도' or selected[1] not in ('화성시', '화성시 만세구') or selected[2] != TOWNS[code]:
            raise ValueError(f'{path.name}: selected-town mismatch {selected}')
        record = dict(zip(KEY_FIELDS, [day] + row[1:7]))
        for endpoint in ('origin', 'destination'):
            if record[f'{endpoint}_province'] == '경기도' and record[f'{endpoint}_city'] == '화성시 만세구':
                record[f'{endpoint}_city'] = '화성시'
        record.update(reported_trips=int(row[7].replace(',', '')),
                      reported_time_minutes=float(row[8].replace(',', '')),
                      reported_distance_m=int(row[9].replace(',', '')))
        if record['reported_trips'] < 0:
            raise ValueError(f'{path.name}: negative trips')
        parsed.append(record)
    pager = str(soup.select_one('.tbl_paging') or '')
    maximum = max([1] + [int(x) for x in re.findall(r'paging\((\d+)\)', pager)])
    return parsed, totals[0], maximum


def official_code_groups():
    path = ROOT / 'data/geography/mois_hwaseong_administrative_code_changes_2026-02-01.xlsx'
    workbook = load_workbook(path, read_only=True, data_only=True)
    section = town = town_code = None
    records = []
    for row in list(workbook.active.values)[3:]:
        if row[4]:
            section = str(row[4])
        if not section or '41591' not in section or not isinstance(row[9], (int, float)):
            continue
        code = '41591' + str(int(row[9])).zfill(5)
        if code.endswith('00'):
            town, town_code = row[7], code
        records.append(dict(town_code=town_code, town_name=town, legal_area_code=code,
                            legal_area_name=row[7], old_legal_area_code='41590' + str(int(row[8])).zfill(5),
                            level='town' if code.endswith('00') else 'ri'))
    workbook.close()
    if len(records) != 129 or len({r['legal_area_code'] for r in records}) != 129:
        raise ValueError('MOIS Manse code list is not 129 unique codes')
    api_path = ROOT / 'data/ridership/stcis_openapi_20261127/raw/areas_manse.json'
    api_codes = {r['emdCd'] for r in json.loads(api_path.read_bytes())['result']}
    if api_codes != {r['legal_area_code'] for r in records}:
        raise ValueError('MOIS and STCIS Manse code lists differ')
    return records, {str(path.relative_to(ROOT)): sha(path), str(api_path.relative_to(ROOT)): sha(api_path)}


def build(input_dir, output_dir, day):
    output_dir.mkdir(parents=True, exist_ok=True)
    logs_path = input_dir / 'requests.jsonl'
    logs = [json.loads(line) for line in logs_path.read_text(encoding='utf-8-sig').splitlines() if line.strip()] if logs_path.exists() else []
    logs_by_file = {}
    for entry in logs:
        if entry.get('file') and entry.get('sha256'):
            logs_by_file[entry['file'].replace('\\', '/')] = entry
    code_groups, official_hashes = official_code_groups()
    inputs = {'official_code_sources': official_hashes, 'raw_files': {}}
    if logs_path.exists():
        inputs['requests_sha256'] = sha(logs_path)
    groups = defaultdict(list)
    all_rows = []
    compact_day = day.replace('-', '')
    pattern = re.compile(r'od_(\d{10})_(to|from)_all_towns_page(\d+)_' + compact_day + r'\.source\.html$')
    for path in sorted((input_dir / 'raw').glob(f'od_*_{compact_day}.source.html')):
        match = pattern.fullmatch(path.name)
        if not match:
            continue
        code, mode, page_text = match.groups()
        if code not in TOWNS:
            raise ValueError(f'Unexpected selected code: {path.name}')
        direction = 'outbound' if mode == 'to' else 'inbound'
        name = path.relative_to(input_dir).as_posix()
        digest = sha(path)
        entry = logs_by_file.get(name)
        if entry is None or entry['sha256'] != digest:
            raise ValueError(f'{name}: missing or mismatched request-manifest hash')
        if entry.get('direction') not in (None, direction):
            raise ValueError(f'{name}: manifest direction mismatch')
        if entry.get('selected_town') not in (None, TOWNS[code], code):
            raise ValueError(f'{name}: manifest selected town mismatch')
        params = entry.get('parameters', {})
        field = 'searchStgptZoneEmd' if direction == 'outbound' else 'searchAlocZoneEmd'
        expected_codes = {r['legal_area_code'] for r in code_groups if r['town_code'] == code}
        if params.get(field) and set(filter(None, re.split(r'[,_]', params[field]))) != expected_codes:
            raise ValueError(f'{name}: selected legal-code group differs from MOIS')
        parsed, total, maxpage = parse_page(path, day, code, direction)
        inputs['raw_files'][name] = digest
        page_keys = [tuple(row[k] for k in KEY_FIELDS) for row in parsed]
        if len(page_keys) != len(set(page_keys)):
            raise ValueError(f'{name}: duplicate OD key within page')
        groups[code, direction].append(dict(page=int(page_text), maxpage=maxpage, total=total,
                                          rows=parsed, file=name))
        all_rows.extend((record, direction, name, code) for record in parsed)
    checks = []
    issues = []
    for code, town in TOWNS.items():
        for direction in ('outbound', 'inbound'):
            pages = groups.get((code, direction), [])
            expected = max((max(x['page'], x['maxpage']) for x in pages), default=None)
            page_numbers = sorted(x['page'] for x in pages)
            complete_pages = bool(pages) and page_numbers == list(range(1, expected + 1))
            totals = {x['total'] for x in pages}
            keys = [tuple(r[k] for k in KEY_FIELDS) for p in pages for r in p['rows']]
            duplicate_rows = len(keys) - len(set(keys))
            returned = sum(r['reported_trips'] for p in pages for r in p['rows']) if pages else None
            displayed = next(iter(totals)) if len(totals) == 1 else None
            sum_match = returned == displayed if displayed is not None else None
            complete = complete_pages and not duplicate_rows and sum_match is True
            if len(totals) > 1:
                issues.append(f'{code}/{direction}: inconsistent displayed totals')
            if duplicate_rows:
                issues.append(f'{code}/{direction}: duplicate OD keys across pages')
            if complete_pages and sum_match is not True:
                issues.append(f'{code}/{direction}: complete visible pages do not sum to displayed total')
            checks.append(dict(town_code=code, selected_town=town, direction=direction,
                               pages_expected=expected, pages_acquired=len(pages),
                               missing_pages=';'.join(str(x) for x in range(1, (expected or 0) + 1) if x not in page_numbers),
                               OD_rows=len(keys), returned_reported_trips=returned,
                               displayed_total=displayed, duplicate_OD_rows=duplicate_rows,
                               page_trips_equal_total=sum_match, complete_published_report=complete))
    row_index = {}
    witnesses = defaultdict(set)
    source_files = defaultdict(set)
    for record, direction, filename, code in all_rows:
        key = tuple(record[k] for k in KEY_FIELDS)
        if key in row_index and any(row_index[key][k] != record[k] for k in VALUE_FIELDS):
            issues.append(f'Conflicting inbound/outbound values: {key}')
        row_index.setdefault(key, record)
        witnesses[key].add(direction)
        source_files[key].add(filename)
    internal_overlap = internal_unmatched = 0
    unique = []
    for key, record in sorted(row_index.items()):
        origin_local = (record['origin_province'], record['origin_city']) == ('경기도', '화성시') and record['origin_town'] in TOWNS.values()
        destination_local = (record['destination_province'], record['destination_city']) == ('경기도', '화성시') and record['destination_town'] in TOWNS.values()
        if not (origin_local or destination_local):
            raise ValueError(f'Neither endpoint belongs to Manse: {key}')
        if origin_local and destination_local:
            scope = 'internal'
            if witnesses[key] == {'outbound', 'inbound'}:
                internal_overlap += 1
            else:
                internal_unmatched += 1
        else:
            scope = 'outbound_external' if origin_local else 'inbound_external'
        unique.append(dict(record, scope=scope, source_files=';'.join(sorted(source_files[key])),
                           directions_observed=';'.join(sorted(witnesses[key]))))
    all_complete = all(x['complete_published_report'] for x in checks)
    if all_complete and internal_unmatched:
        issues.append(f'{internal_unmatched} internal OD rows not witnessed in both directions')
    coverage = []
    for code, town in TOWNS.items():
        outward = next(c for c in checks if c['town_code'] == code and c['direction'] == 'outbound')
        inward = next(c for c in checks if c['town_code'] == code and c['direction'] == 'inbound')
        coverage.append(dict(town_code=code, town_name=town,
                             official_legal_codes=sum(r['town_code'] == code for r in code_groups),
                             outbound_complete=outward['complete_published_report'], inbound_complete=inward['complete_published_report'],
                             outbound_reported_trips=outward['returned_reported_trips'] if outward['complete_published_report'] else None,
                             inbound_reported_trips=inward['returned_reported_trips'] if inward['complete_published_report'] else None,
                             origin_unique_OD_rows=sum(r['origin_town'] == town and r['origin_city'] == '화성시' and r['origin_province'] == '경기도' for r in unique),
                             destination_unique_OD_rows=sum(r['destination_town'] == town and r['destination_city'] == '화성시' and r['destination_province'] == '경기도' for r in unique)))
    totals = []
    for endpoint in ('origin', 'destination'):
        grouping = defaultdict(list)
        for row in unique:
            grouping[tuple(row[f'{endpoint}_{part}'] for part in ('province', 'city', 'town'))].append(row)
        for place, records in sorted(grouping.items()):
            totals.append(dict(endpoint=endpoint, province=place[0], city=place[1], town=place[2],
                               returned_OD_rows=len(records), returned_reported_trips=sum(r['reported_trips'] for r in records),
                               scope='returned Manse-related OD only; not all trips of external towns'))
    files = {}
    def emit(name, records, fields):
        save_csv(output_dir / name, records, fields)
        files[name] = sha(output_dir / name)
    emit(f'manse_all_town_od_{compact_day}.csv', unique, ROW_FIELDS)
    emit('od_page_completeness.csv', checks, tuple(checks[0]))
    emit('manse_town_coverage.csv', coverage, tuple(coverage[0]))
    emit('endpoint_totals.csv', totals, ('endpoint', 'province', 'city', 'town', 'returned_OD_rows', 'returned_reported_trips', 'scope'))
    emit('official_manse_legal_code_groups.csv', code_groups, tuple(code_groups[0]))
    scope_counts = dict(Counter(r['scope'] for r in unique))
    scope_trips = {scope: sum(r['reported_trips'] for r in unique if r['scope'] == scope) for scope in scope_counts}
    report = dict(built_utc=datetime.now(timezone.utc).isoformat(), service_date=day,
                  status='verified_complete_published_town_reports' if all_complete and not issues else 'incomplete_or_failed_validation',
                  scope_complete=all_complete and not issues,
                  planned_towns=10, planned_direction_groups=20,
                  complete_direction_groups=sum(r['complete_published_report'] for r in checks),
                  complete_outbound_towns=sum(r['complete_published_report'] and r['direction'] == 'outbound' for r in checks),
                  complete_inbound_towns=sum(r['complete_published_report'] and r['direction'] == 'inbound' for r in checks),
                  raw_pages=len(inputs['raw_files']), raw_OD_rows=len(all_rows), unique_OD_rows=len(unique),
                  internal_OD_rows_reconciled_both_directions=internal_overlap,
                  internal_OD_rows_without_both_directions=internal_unmatched,
                  unique_returned_reported_trips=sum(r['reported_trips'] for r in unique),
                  OD_rows_by_scope=scope_counts, reported_trips_by_scope=scope_trips,
                  validation_issues=issues, inputs_sha256=inputs, outputs_sha256=files,
                  limitations=[
                      'Whole-day general-bus and urban-rail aggregate for the stated date only; not 15-minute, route, stop-pair or individual records.',
                      'Completeness means all publicly returned pages for ten official code groups in both directions, not undisclosed or untagged demand.',
                      'Absent OD rows and unacquired reports are unknown, never inferred zero.',
                      'Internal OD observed in outbound and inbound reports is reconciled then counted once.',
                      'External endpoint totals cover Manse-related trips only, not all trips of those external places.',
                  ])
    (output_dir / 'summary.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--date', default='2026-11-14')
    parser.add_argument('--input-dir', type=Path, default=HERE)
    parser.add_argument('--output-dir', type=Path, default=HERE)
    args = parser.parse_args()
    datetime.strptime(args.date, '%Y-%m-%d')
    report = build(args.input_dir.resolve(), args.output_dir.resolve(), args.date)
    print(json.dumps({key: report[key] for key in ('status', 'complete_direction_groups', 'raw_pages', 'unique_OD_rows', 'unique_returned_reported_trips', 'validation_issues')}, ensure_ascii=True))
    if report['validation_issues']:
        raise SystemExit(2)


if __name__ == '__main__':
    main()
