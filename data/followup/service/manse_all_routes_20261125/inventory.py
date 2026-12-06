import csv
import json
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
SERVICE = HERE.parent
sys.path.insert(0, str(SERVICE))
from collect_gbis_route_sample import registry, workbook_rows, excluded, ROUTE_BOOK, ROUTE_STOP_BOOK

DATA = SERVICE.parents[1]
PREVIOUS = SERVICE / 'new_public_20261125'
DATES = tuple((date(2026, 11, 8) + timedelta(days=offset)).isoformat() for offset in range(17))
STOP_FIELDS = {'ROUTE_ID', 'ROUTE_NM', 'STATION_ID', 'STATION_NM', 'STA_ORDER'}
ROUTE_FIELDS = {'노선ID', '노선번호'}
CSV_FIELDS = ('route_id', 'route_name', 'station_id', 'station_name', 'stop_sequence',
              'in_manse', 'manse_town', 'listed_route', 'stop_label_excluded', 'endpoint_kind')


def source_rows():
    stations = registry()
    route_catalog = defaultdict(list)
    for row in workbook_rows(ROUTE_BOOK, ROUTE_FIELDS):
        if row['노선ID']:
            route_catalog[str(row['노선ID'])].append(row)
    by_route = defaultdict(dict)
    for row in workbook_rows(ROUTE_STOP_BOOK, STOP_FIELDS):
        if row['ROUTE_ID'] and row['STATION_ID'] and row['STA_ORDER'] is not None:
            route_id, station_id = str(row['ROUTE_ID']), str(row['STATION_ID'])
            order = int(row['STA_ORDER'])
            local = stations.get(station_id)
            by_route[route_id][(route_id, station_id, order)] = {
                'route_id': route_id, 'route_name': row['ROUTE_NM'], 'station_id': station_id,
                'station_name': row['STATION_NM'], 'stop_sequence': order, 'in_manse': int(local is not None),
                'manse_town': local['town_name'] if local else '',
                'listed_route': int(route_id in route_catalog),
                'stop_label_excluded': int(excluded(row['ROUTE_NM'], row['STATION_NM'])),
                'endpoint_kind': '',
            }
    universe = {rid for rid, rows in by_route.items() if any(row['in_manse'] for row in rows.values())}
    return stations, route_catalog, by_route, universe


def past_keys():
    known = set()
    for path in sorted(PREVIOUS.glob('*_coverage.csv')):
        with path.open(encoding='utf-8-sig', newline='') as stream:
            for row in csv.DictReader(stream):
                if row['status'] in ('events_returned', 'no_records_returned'):
                    known.add((row['route_id'], row['station_id'], int(row['stop_sequence']), row['service_date']))
    return known


def write_csv(path, entries):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, CSV_FIELDS)
        writer.writeheader()
        writer.writerows(entries)


def main():
    stations, catalog, by_route, universe = source_rows()
    print('station register in scope', len(stations), 'routes', len(universe), 'catalog', sum(r in catalog for r in universe))
    print('route columns', list(next(iter(catalog.values()))[0]))
    rows = []
    for route in sorted(universe):
        route_rows = list(by_route[route].values())
        min_order = min(row['stop_sequence'] for row in route_rows)
        max_order = max(row['stop_sequence'] for row in route_rows)
        for row in sorted(route_rows, key=lambda r: (r['stop_sequence'], r['station_id'])):
            if row['stop_sequence'] in (min_order, max_order):
                row['endpoint_kind'] = 'route_first' if row['stop_sequence'] == min_order else 'route_last'
            rows.append(row)
    keys = {(row['route_id'], row['station_id'], row['stop_sequence']) for row in rows}
    print('unlisted', [(r, len(by_route[r]), Counter(x['route_name'] for x in by_route[r].values())) for r in sorted(universe - catalog.keys())])
    print('catalog count with service labels excluded', [(r, Counter(x['노선번호'] for x in catalog[r])) for r in sorted(universe & catalog.keys()) if all(excluded(x['노선번호']) for x in catalog[r])])
    known = past_keys()
    selected_routes = {r for r in (universe & catalog.keys()) if not all(excluded(x['노선번호']) for x in catalog[r])}
    subsets = {
        'all_routes_all_sequences': rows,
        'all_routes_in_district': [row for row in rows if row['in_manse']],
        'listed_eligible_in_district': [row for row in rows if row['route_id'] in selected_routes and row['in_manse'] and not row['stop_label_excluded']],
        'listed_eligible_all_sequences': [row for row in rows if row['route_id'] in selected_routes and not row['stop_label_excluded']],
        'listed_eligible_first_last': [row for row in rows if row['route_id'] in selected_routes and row['endpoint_kind'] and not row['stop_label_excluded']],
    }
    summary = {}
    for label, subset in subsets.items():
        qkeys = {(row['route_id'], row['station_id'], row['stop_sequence']) for row in subset}
        todo = {(*key, day) for key in qkeys for day in DATES}
        one = {(*key, DATES[-1]) for key in qkeys}
        summary[label] = {
            'route_count': len({key[0] for key in qkeys}),
            'station_count': len({key[1] for key in qkeys}),
            'route_station_sequence_count': len(qkeys),
            'all_days': len(todo),
            'all_days_reused': len(todo & known),
            'all_days_new': len(todo - known),
            'latest_day': len(one),
            'latest_day_reused': len(one & known),
            'latest_day_new': len(one - known),
        }
        print(label, summary[label], flush=True)
    assert len(keys) == len(rows)
    write_csv(HERE / 'route_station_sequences.csv', rows)
    (HERE / 'inventory.json').write_text(json.dumps({
        'station_count_in_existing_registry': len(stations),
        'identified_route_count': len(universe),
        'catalog_route_count': len(selected_routes),
        'catalog_missing_route_ids': sorted(universe - catalog.keys()),
        'dates': DATES, 'scopes': summary,
    }, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()