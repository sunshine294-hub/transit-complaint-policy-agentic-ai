"""Read-only reconciliation of supplied daily distinct-vehicle summaries."""
import argparse
import csv
import datetime as dt
import hashlib
import json
import sqlite3
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--csv', type=Path, default=Path(__file__).with_name('route_vehicle_counts.csv'))
    parser.add_argument('--db', type=Path, default=ROOT / 'dashboard/service/transit.sqlite')
    # 제공된 CSV는 2026-11-08~11-29 관측으로 만든 요약이다. DB에 이후 관측일이 쌓여도 같은 기간끼리 대조한다.
    parser.add_argument('--period-from', default='2026-11-08')
    parser.add_argument('--period-to', default='2026-11-29')
    args = parser.parse_args()
    columns = ['route_id', '노선', '평일일수', '평일_중앙값', '평일_최대', '주말일수', '주말_중앙값', '주말_최대']
    with args.csv.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != columns:
            raise ValueError('Unexpected CSV columns')
        supplied = {}
        for row in reader:
            rid = row['route_id']
            if not rid or rid in supplied:
                raise ValueError('Missing or duplicate route ID')
            item = {'routeId': rid, 'name': row['노선']}
            for label, key in [('평일', 'weekday'), ('주말', 'weekend')]:
                days = int(row[label + '일수'])
                item[key] = {'days': days, 'median': float(row[label + '_중앙값']) if row[label + '_중앙값'] != '' else None, 'max': int(row[label + '_최대']) if row[label + '_최대'] != '' else None}
                if days < 0 or (days == 0 and any(item[key][k] is not None for k in ['median', 'max'])):
                    raise ValueError('Invalid days or missing-value semantics')
            supplied[rid] = item
    db = sqlite3.connect(args.db.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        version = db.execute("SELECT value FROM metadata WHERE key='version'").fetchone()[0]
        names = dict(db.execute('SELECT route_id,name FROM routes'))
        daily_rows = db.execute("SELECT route_id,service_date,COUNT(DISTINCT vehicle_id) FROM observations WHERE vehicle_id<>'' AND service_date BETWEEN ? AND ? GROUP BY route_id,service_date ORDER BY route_id,service_date", (args.period_from, args.period_to)).fetchall()
        placeholder_events = db.execute("SELECT COUNT(*) FROM observations WHERE vehicle_id<>'' AND (TRIM(vehicle_id)='' OR LOWER(vehicle_id) IN ('null','none','unknown','0','미상'))").fetchone()[0]
    finally:
        db.close()
    calculated = {}
    for rid, date, count in daily_rows:
        day_type = 'weekday' if dt.date.fromisoformat(date).weekday() < 5 else 'weekend'
        item = calculated.setdefault(rid, {'routeId': rid, 'name': names.get(rid), 'dates': {}, '_weekday': [], '_weekend': []})
        item['dates'][date] = count
        item['_' + day_type].append(count)
    for rid, item in calculated.items():
        for key in ['weekday', 'weekend']:
            values = item.pop('_' + key)
            item[key] = {'days': len(values), 'median': statistics.median(values) if values else None, 'max': max(values) if values else None}
        item['periodFrom'] = min(item['dates'])
        item['periodTo'] = max(item['dates'])
    discrepancies = []
    if set(supplied) != set(calculated):
        discrepancies.append({'type': 'route_set', 'csvOnly': sorted(set(supplied) - set(calculated)), 'dbOnly': sorted(set(calculated) - set(supplied))})
    for rid, actual in supplied.items():
        expected = calculated.get(rid)
        if expected is None:
            continue
        for key in ['name', 'weekday', 'weekend']:
            if actual[key] != expected[key]:
                discrepancies.append({'routeId': rid, 'field': key, 'csv': actual[key], 'db': expected[key]})
    digest = hashlib.sha256(args.csv.read_bytes()).hexdigest()
    verified = not discrepancies and placeholder_events == 0
    metadata = {
        'kind': 'observed_daily_unique_vehicles', 'verified': verified, 'dataVersion': version,
        'referenceOnly': True, 'allocationKnown': False, 'sourcePath': args.csv.resolve().relative_to(ROOT).as_posix(),
        'sourceSha256': digest, 'sourceRows': len(supplied), 'matchedRoutes': len(set(supplied) & set(calculated)),
        'dailyRouteRecords': len(daily_rows), 'periodFrom': min(r[1] for r in daily_rows), 'periodTo': max(r[1] for r in daily_rows),
        'query': "SELECT route_id,service_date,COUNT(DISTINCT vehicle_id) FROM observations WHERE vehicle_id<>'' AND service_date BETWEEN periodFrom AND periodTo GROUP BY route_id,service_date", 'csvPeriod': [args.period_from, args.period_to],
        'dayDefinition': 'weekday=Monday-Friday; weekend=Saturday-Sunday; public holidays are not separately classified',
        'scope': 'Entire route, both directions, cumulative distinct observed vehicle IDs per service date; not simultaneous vehicles or approved fleet allocation',
        'missingDayRule': 'Only dates with nonempty vehicle IDs are counted; absent observations are not zero operation',
        'placeholderVehicleEvents': placeholder_events,
    }
    out = args.csv.parent
    (out / 'verification.json').write_text(json.dumps({**metadata, 'discrepancies': discrepancies}, ensure_ascii=False, indent=2), encoding='utf-8')
    (out / 'profile.json').write_text(json.dumps({**metadata, 'routes': calculated if verified else {}}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({**{k: metadata[k] for k in ['verified', 'sourceRows', 'matchedRoutes', 'dailyRouteRecords', 'periodFrom', 'periodTo', 'placeholderVehicleEvents']}, 'discrepancies': len(discrepancies), 'H404': calculated.get('233000378')}, ensure_ascii=False))
    if not verified:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
