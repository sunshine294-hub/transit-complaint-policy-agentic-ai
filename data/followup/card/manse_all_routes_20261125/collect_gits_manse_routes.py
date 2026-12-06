"""Download the public GITS route-hour workbooks through its search form."""

from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
from itertools import batched
from pathlib import Path
from zipfile import BadZipFile, ZipFile
import csv
import json
import re
import sys
import time
import unicodedata

from bs4 import BeautifulSoup
from openpyxl import load_workbook
import requests


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
BASE = 'https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/'
LANDING = BASE + 'passengersByRoute.do'
ROUTE_LIST = BASE + 'getChangeBusLine.do'
WORKBOOK = BASE + 'passengersByRouteLoad.do'
CITIES = {'수원시': '3101', '안산시': '3109', '오산시': '3114', '화성시': '3124'}
CITY_NAMES = {code: name for name, code in CITIES.items()}
VERIFIED_ALIASES = {'241244040': '22-3(신경대)'}
HEADERS = ('년도', '월', '지역', '노선', '시•종점 (출발•도착지점)', '일시', '시간',
           '승차', '하차', '전체', '승차', '하차', '전체', '승차', '하차', '전체')
COUNT_FIELDS = ('single_boardings', 'single_alightings', 'transfer_boardings',
                'alightings_after_transfer_boarding', 'all_boardings', 'all_alightings')
KST = timezone(timedelta(hours=9))


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def write_csv(name, fields, records):
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(records)


def write_json(path, content):
    working = path.with_suffix('.tmp')
    working.write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    working.replace(path)


def station_key(name):
    return ''.join(char for char in unicodedata.normalize('NFKC', name).casefold() if char.isalnum())


def display_name(value):
    return str(int(value)) if isinstance(value, (int, float)) else str(value).strip()


def route_inventory():
    scope = {row['route_id']: row['route_name'] for row in
             read_csv(DATA / 'followup/service/gbis_route_sample_coverage.csv')}
    wb = load_workbook(DATA / 'transit/gbis/GGD_RouteInfo_M.xlsx', read_only=True, data_only=True)
    sheet = wb.active
    sheet.reset_dimensions()
    rows = iter(sheet.values)
    next(rows)
    inventory = {}
    all_city_label_ids = defaultdict(set)
    for row in rows:
        route_id = display_name(row[4])
        jurisdiction = row[1].strip()
        route_name = display_name(row[3])
        all_city_label_ids[(jurisdiction, route_name)].add(route_id)
        if route_id not in scope:
            continue
        rec = dict(route_id=route_id, gbis_route=route_name, jurisdiction=jurisdiction,
                   operator=row[2], origin=row[5], destination=row[7])
        if route_id in inventory and inv_key(inventory[route_id]) != inv_key(rec):
            raise ValueError(f'GBIS route metadata conflict: {route_id}')
        inventory[route_id] = rec
    wb.close()
    if set(inventory) != set(scope) or len(inventory) != 155:
        raise ValueError('GBIS inventory does not cover the 155 scoped route IDs')
    for route in inventory.values():
        if route['gbis_route'] != scope[route['route_id']] or route['jurisdiction'] not in CITIES:
            raise ValueError(f'Unexpected GBIS route scope: {route}')
        route['gbis_city_label_id_count'] = len(all_city_label_ids[(route['jurisdiction'], route['gbis_route'])])
    return sorted(inventory.values(), key=lambda item: (item['jurisdiction'], item['gbis_route'], item['route_id']))


def inv_key(route):
    return tuple(route[key] for key in ('route_id', 'gbis_route', 'jurisdiction', 'operator', 'origin', 'destination'))


def request_form(session):
    response = session.get(LANDING, timeout=(8, 30))
    response.raise_for_status()
    document = BeautifulSoup(response.content, 'html.parser')
    form = document.find('form', id='form1')
    if form is None:
        raise ValueError('GITS webpage did not return the public search form')
    fields = [(node['name'], node.get('value', '')) for node in form.select('input[type=hidden][name]')
              if node['name'] != 'mode']
    official_city_options = {opt.get('value'): opt.get_text(strip=True).lstrip('_ ')
                             for opt in document.select('#selectHidden1 option[value]')}
    for name, code in CITIES.items():
        if official_city_options.get(code) != name:
            raise ValueError(f'GITS city code did not match its official selectable label: {name}, {code}, {official_city_options.get(code)}')
    year_options = {opt.get('value') for opt in form.select('#year1 option')}
    month_options = {opt.get('value') for opt in form.select('#month1 option')}
    if '2026' not in year_options or not {'10', '11'} <= month_options:
        raise ValueError('The public form does not offer 2026-10 and 2026-11')
    return fields


def selectable_routes(session, refresh):
    output = {}
    directory = HERE / 'catalogs'
    directory.mkdir(exist_ok=True)
    for code in sorted(CITY_NAMES):
        path = directory / f'gits_{code}_route_choices.source.json'
        if refresh or not path.exists():
            response = session.get(ROUTE_LIST, params={'admin': code}, headers={'Referer': LANDING}, timeout=(8, 25))
            response.raise_for_status()
            items = response.json()
            if not isinstance(items, list) or not items or any('bus_line' not in row for row in items):
                raise ValueError(f'Unexpected GITS selectable route response for {code}')
            path.write_bytes(response.content)
        items = json.loads(path.read_bytes())
        output[code] = {str(row['bus_line']).strip() for row in items}
    return output


def map_route_choices(inventory, choices):
    mapped = defaultdict(list)
    for route in inventory:
        code = CITIES[route['jurisdiction']]
        label = route['gbis_route']
        known = choices[code]
        aliases = sorted(option for option in known if station_key(option) == station_key(label))
        verified_alias = VERIFIED_ALIASES.get(route['route_id'])
        route.update(city_code=code, gits_route='', choice_status='not_listed')
        if label in known:
            route.update(gits_route=label, choice_status='exact')
        elif verified_alias in known:
            route.update(gits_route=verified_alias, choice_status='verified_historical_label')
        elif len(aliases) == 1:
            route.update(gits_route=aliases[0], choice_status='punctuation_alias')
        elif aliases:
            route.update(choice_status='ambiguous_catalog_label')
        if route['gits_route']:
            mapped[(code, route['gits_route'])].append(route)
    return mapped


def parse_workbook(content, month, city, labels):
    with ZipFile(BytesIO(content)) as archive:
        if archive.testzip() is not None:
            raise ValueError('GITS workbook failed its ZIP integrity check')
    wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
    sheet = wb['PassengersByRoute']
    sheet.reset_dimensions()
    cells = list(sheet.values)
    wb.close()
    if len(cells) < 3 or cells[2] != HEADERS:
        raise ValueError(f'GITS workbook differs from the official header: {cells[:3]!r}')
    output = []
    keys = set()
    for year, mm, region, route, endpoints, sample, hour, *counts in cells[3:]:
        name = display_name(route)
        period = f'{int(year):04d}-{int(mm):02d}'
        if period != month or region != city or name not in labels or sample not in {'평일', '주말'}:
            raise ValueError(f'Unexpected GITS workbook scope: {period}, {region}, {name}, {sample}')
        numbers = tuple(Decimal(str(item)) for item in counts)
        if len(numbers) != 9 or any(not n.is_finite() or n < 0 or n != int(n) for n in numbers):
            raise ValueError(f'Unexpected GITS workbook count: {counts!r}')
        b1, a1, t1, b2, a2, t2, b, a, t = map(int, numbers)
        if (b1 + a1, b2 + a2, b + a, b1 + b2, a1 + a2) != (t1, t2, t, b, a):
            raise ValueError('GITS card subtotals do not reconcile')
        key = (name, endpoints, sample, hour)
        if key in keys:
            raise ValueError(f'Duplicate GITS route endpoints and representative period: {key!r}')
        keys.add(key)
        output.append(dict(year_month=period, jurisdiction=region, gits_route=name, gits_endpoints=endpoints,
                           representative_day='wednesday' if sample == '평일' else 'saturday', hour_band=hour,
                           **dict(zip(COUNT_FIELDS, (b1, a1, b2, a2, b, a)))))
    return output


def known_sources(month):
    previous = DATA / 'followup/card/new_public_20261125'
    sources = [
        (('H404-1', '20-3', '20-4'), previous / f'gits_{month}_h404-1_20-3_20-4_route_hourly.source.xlsx'),
        (('H404', '400', '400A'), previous / 'gits_2026-11_h404_400_400a_route_hourly.source.xlsx' if month == '2026-11'
         else DATA / 'ridership/gits_2026-10_h404_400_400a_route_hourly.xlsx'),
    ]
    output = []
    for names, path in sources:
        data = path.read_bytes()
        raw = parse_workbook(data, month, CITY_NAMES['3124'], names)
        output.append((raw, dict(query_month=month, city_code='3124', requested_routes=list(names), status='published',
                                 source_file=path.relative_to(DATA).as_posix(), source_sha256=sha256(data).hexdigest(),
                                 returned_rows=len(raw), reused=True)))
    return output


def download_batch(session, inputs, month, code, labels, number):
    batch_code = sha256('|'.join(labels).encode('utf-8')).hexdigest()[:10]
    path = HERE / 'workbooks' / f'gits_{month}_{code}_{number:02d}_{batch_code}.source.xlsx'
    path.parent.mkdir(exist_ok=True)
    manifest = dict(query_month=month, city_code=code, requested_routes=list(labels), status='query_failed',
                    source_file='', source_sha256='', returned_rows=0, reused=False, errors=[])
    form = inputs + [('year1', '2026'), ('month1', str(int(month[-2:]))), ('sidoFirstList', code),
                     ('mode','Excel'), ('T_Start','00'), ('T_End','24'), ('dayPart','01'), ('dayPart','02')]
    form.extend(('lineLocal01', name) for name in labels)
    for _ in range(2):
        try:
            response = session.post(WORKBOOK, data=form, headers={'Referer': LANDING}, timeout=(8, 30))
            manifest['http_status'] = response.status_code
            response.raise_for_status()
            parsed = parse_workbook(response.content, month, CITY_NAMES[code], labels)
            manifest.update(status='published' if parsed else 'no_data_returned', returned_rows=len(parsed),
                            received_at=datetime.now(KST).isoformat(timespec='seconds'))
            if parsed:
                path.write_bytes(response.content)
                manifest.update(source_file=path.relative_to(DATA).as_posix(),
                                source_sha256=sha256(response.content).hexdigest())
            return parsed, manifest
        except requests.RequestException as error:
            manifest['errors'].append(type(error).__name__)
            time.sleep(0.7)
        except (ValueError, TypeError, KeyError, ArithmeticError, OSError, BadZipFile) as error:
            manifest['errors'].append(f'{type(error).__name__}: {error}')
            break
    return [], manifest


def load_records(entry):
    if not entry['source_file']:
        return []
    path = DATA / entry['source_file']
    content = path.read_bytes()
    if sha256(content).hexdigest() != entry['source_sha256']:
        raise ValueError(f'GITS source hash mismatch: {path}')
    return parse_workbook(content, entry['query_month'], CITY_NAMES[entry['city_code']], entry['requested_routes'])


def collect_month(session, inputs, month, query_keys, log):
    seen = set()
    records, entries = [], []
    for rows, entry in known_sources(month) if month == '2026-11' else []:
        key = {(entry['city_code'], label) for label in entry['requested_routes']}
        seen.update(key)
        records.extend(rows)
        entries.append(entry)
    for entry in log:
        cached_keys = {(entry['city_code'], label) for label in entry['requested_routes']}
        if entry['query_month'] != month or entry['reused'] or not cached_keys <= query_keys - seen:
            continue
        if entry['status'] == 'query_failed' and session is not None:
            continue
        seen.update(cached_keys)
        records.extend(load_records(entry))
        entries.append(entry)
    by_city = defaultdict(list)
    separately_batched_labels = set(VERIFIED_ALIASES.values())
    single_batches = []
    for code, name in sorted(query_keys - seen):
        if name in separately_batched_labels:
            single_batches.append((code, 99, (name,)))
        else:
            by_city[code].append(name)
    indexed = {(item['query_month'], item['city_code'], tuple(item['requested_routes'])): item
               for item in log if not item['reused']}
    plans = [(code, n, batch) for code, labels in by_city.items() for n, batch in enumerate(batched(labels, 3), 1)]
    for code, n, batch in plans + single_batches:
        key = (month, code, batch)
        if session is None:
            raise ValueError(f'Incomplete GITS cache for {key}')
        rows, entry = download_batch(session, inputs, month, code, batch, n)
        indexed[key] = entry
        write_json(HERE / 'query_manifest.json', list(indexed.values()))
        time.sleep(0.3)
        entries.append(entry)
        records.extend(rows)
        print(month, code, n, '/'.join(batch), entry['status'], entry['returned_rows'], flush=True)
    return records, entries


def exact_endpoint_match(endpoint_text, route):
    expected = [str(route[field]) for field in ('origin', 'destination')]
    value = station_key(endpoint_text)
    return value in {station_key(''.join(expected)), station_key(''.join(reversed(expected)))}


def assign_routes(records, mapped):
    buckets = defaultdict(list)
    for row in records:
        buckets[(CITIES[row['jurisdiction']], row['gits_route'])].append(row)
    assigned = defaultdict(list)
    for key, found in buckets.items():
        candidates = mapped.get(key, [])
        observed_endpoints = {row['gits_endpoints'] for row in found}
        for row in found:
            finalists = [route for route in candidates if exact_endpoint_match(row['gits_endpoints'], route)]
            if len(finalists) == 1:
                chosen = finalists[0]
                identity = 'matching_endpoints'
            elif (len(candidates) == 1 and len(observed_endpoints) == 1 and candidates[0]['choice_status'] == 'exact'
                  and candidates[0]['gbis_city_label_id_count'] == 1):
                chosen = candidates[0]
                identity = 'unique_city_route_label'
            else:
                chosen = None
                identity = 'unresolved_endpoint'
            route_id = chosen['route_id'] if chosen else ''
            row.update(route_id=route_id, identity_status=identity)
            if route_id:
                assigned[route_id].append(row)
    return assigned, buckets


def monthly_status(inventory, entries, records, mapped, month, included=None):
    entry_by_key = {(entry['city_code'], name): entry for entry in entries for name in entry['requested_routes']}
    assigned, buckets = assign_routes(records, mapped)
    scope_statuses = []
    for route in inventory:
        route_id = route['route_id']
        key = route['city_code'], route['gits_route']
        entry = entry_by_key.get(key)
        selected = assigned[route_id]
        if not route['gits_route']:
            status = route['choice_status']
        elif included is not None and key not in included:
            status = 'not_requested_november_available'
        elif entry is None or entry['status'] == 'query_failed':
            status = 'query_failed'
        elif selected:
            status = 'published'
        elif buckets[key]:
            status = 'returned_other_or_unresolved_endpoints'
        else:
            status = 'no_data_returned'
        scope_statuses.append(dict(year_month=month, **route, query_status=status, returned_route_hour_rows=len(selected),
                                   returned_wednesday_hours=len({row['hour_band'] for row in selected if row['representative_day'] == 'wednesday'}),
                                   returned_saturday_hours=len({row['hour_band'] for row in selected if row['representative_day'] == 'saturday'}),
                                   gits_observed_endpoints=' | '.join(sorted({row['gits_endpoints'] for row in buckets[key]})),
                                   identity_status=' | '.join(sorted({row['identity_status'] for row in selected})),
                                   source_file=entry['source_file'] if entry else '',
                                   source_sha256=entry['source_sha256'] if entry else ''))
    return scope_statuses


def main():
    inventory = route_inventory()
    session = None
    form = None
    if '--offline' not in sys.argv:
        session = requests.Session()
        session.headers['User-Agent'] = 'Mozilla/5.0'
        form = request_form(session)
    choices = selectable_routes(session, refresh=False)
    mapped = map_route_choices(inventory, choices)
    print('Inventory', len(inventory), 'query keys', len(mapped), 'matched by', dict(Counter(row['choice_status'] for row in inventory)), flush=True)
    if '--plan' in sys.argv:
        for code, names in choices.items():
            print(code, CITY_NAMES[code], 'selectable options', len(names), 'queried routes', sum(i[0] == code for i in mapped), flush=True)
        return
    manifest_path = HERE / 'query_manifest.json'
    old_log = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else []
    novel, novel_entries = collect_month(session, form, '2026-11', set(mapped), old_log)
    november = monthly_status(inventory, novel_entries, novel, mapped, '2026-11')
    October_keys = {(row['city_code'], row['gits_route']) for row in november if row['gits_route']
                    and row['query_status'] in {'no_data_returned', 'returned_other_or_unresolved_endpoints'}}
    older, older_entries = collect_month(session, form, '2026-10', October_keys, old_log + novel_entries)
    october = monthly_status(inventory, older_entries, older, mapped, '2026-10', October_keys)
    status_fields = tuple(november[0])
    hour_fields = ('year_month', 'jurisdiction', 'gits_route', 'gits_endpoints', 'representative_day',
                   'hour_band', *COUNT_FIELDS, 'route_id', 'identity_status')
    write_csv('gits_route_month_coverage.csv', status_fields, november + october)
    write_csv('gits_route_hour_2026-10_to_11.csv', hour_fields, sorted(novel + older,
              key=lambda row: (row['year_month'], row['jurisdiction'], row['gits_route'], row['gits_endpoints'], row['representative_day'], row['hour_band'])))
    write_json(manifest_path, novel_entries + older_entries)
    write_json(HERE / 'verification.json', dict(route_inventory_ids=len(inventory), distinct_city_label_queries=len(mapped),
               catalog_status=dict(Counter(row['choice_status'] for row in inventory)),
               november_status=dict(Counter(row['query_status'] for row in november)),
               october_status=dict(Counter(row['query_status'] for row in october)),
               november_route_hour_rows=len(novel), october_route_hour_rows=len(older),
               assigned_november_route_hour_rows=sum(bool(row['route_id']) for row in novel),
               assigned_october_route_hour_rows=sum(bool(row['route_id']) for row in older),
               query_result_counts=dict(Counter(row['status'] for row in novel_entries + older_entries)),
               public_workbooks=len(list((HERE / 'workbooks').glob('*.xlsx')))))


if __name__ == '__main__':
    main()
