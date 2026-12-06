"""Select official road-ledger signal candidates by route/segment IDs."""
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[1] / 'review'
ROOT = HERE.parents[4]
TOWNS = ROOT / 'data/geography/manse_gu_town_registered_population_2026-10.csv'
CITY = '화성시'
# These are historical-name candidates only, never confirmed administrative joins.
HISTORICAL_NAMES = ('남양동', '향남면', '우정면')

def read_csv(path, encoding):
    with path.open(encoding=encoding, newline='') as handle:
        return list(csv.DictReader(handle))

def write_csv(name, rows):
    if not rows:
        raise ValueError(f'Empty output: {name}')
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

def key(row, fields):
    return tuple(int(row[k]) for k in fields[:2])

def main():
    towns = read_csv(TOWNS, 'utf-8-sig')
    town_names = [r['town_name'] for r in towns]
    signals = read_csv(SOURCE / 'road_signal_csv.source', 'cp949')
    totals = read_csv(SOURCE / 'road_ledger_totals.source.csv', 'cp949')
    sf, tf = list(signals[0]), list(totals[0])
    grouped = defaultdict(list)
    for ordinal, row in enumerate(totals, 1):
        grouped[key(row, tf)].append((ordinal, row))

    def endpoint(address):
        if CITY not in address:
            return 'other_or_unknown', ''
        current = [name for name in town_names if name in address]
        if len(current) == 1:
            return 'manse_current_town_name', current[0]
        old = [name for name in HISTORICAL_NAMES if name in address]
        if len(old) == 1:
            return 'historical_name_candidate', old[0]
        return 'other_or_unknown', ''

    key_evidence = []
    key_status = {}
    for (route, segment), records in sorted(grouped.items()):
        classes = []
        evidence = []
        for ordinal, row in records:
            a, b = endpoint(row[tf[5]]), endpoint(row[tf[6]])
            current = a[0] == b[0] == 'manse_current_town_name'
            historic_both = all(x[0] in ('manse_current_town_name', 'historical_name_candidate') for x in (a, b))
            any_manse = any(x[0] in ('manse_current_town_name', 'historical_name_candidate') for x in (a, b))
            label = 'both_current' if current else 'both_with_historical_names' if historic_both else 'one_endpoint_candidate' if any_manse else 'no_endpoint_candidate'
            classes.append(label)
            evidence.append({'totals_source_row': ordinal, **{k: row[k] for k in tf[:7]}, 'start_address_class': a[0], 'end_address_class': b[0], 'start_town_token': a[1], 'end_town_token': b[1]})
        if all(c == 'both_current' for c in classes):
            status = 'both_endpoints_current_manse_in_all_matches'
        elif any(c == 'both_current' for c in classes):
            status = 'both_endpoints_current_manse_in_some_matches'
        elif all(c == 'both_with_historical_names' for c in classes):
            status = 'both_endpoints_include_unverified_historical_names'
        elif any(c in ('both_with_historical_names', 'one_endpoint_candidate') for c in classes):
            status = 'mixed_or_boundary_endpoint_candidate'
        else:
            status = 'no_manse_endpoint_candidate'
        key_status[(route, segment)] = status
        key_evidence.append({'route_id_normalized': route, 'segment_id_normalized': segment, 'total_rows_matching_key': len(records), 'id_filter_status': status, 'official_total_records': json.dumps(evidence, ensure_ascii=False)})
    write_csv('route_segment_id_evidence.csv', key_evidence)
    selected = []
    all_signals = []
    for ordinal, row in enumerate(signals, 1):
        k = key(row, sf)
        status = key_status.get(k, 'id_not_found_in_totals')
        output = {'signal_source_row': ordinal, 'route_id_normalized': k[0], 'segment_id_normalized': k[1], **row, 'id_filter_status': status, 'location_status': 'not_spatially_verified'}
        all_signals.append(output)
        if status not in ('id_not_found_in_totals', 'no_manse_endpoint_candidate'):
            selected.append(output)
    write_csv('all_signals_with_id_filter_status.csv', all_signals)
    write_csv('manse_gu_road_signal_id_candidates.csv', selected)
    strict = [r for r in selected if r['id_filter_status'] == 'both_endpoints_current_manse_in_all_matches']
    if strict:
        write_csv('manse_gu_road_signal_both_current_endpoint_candidates.csv', strict)
    counts = Counter(r['id_filter_status'] for r in all_signals)
    report = {
        'source_rows': len(signals),
        'signal_route_segment_ids': len({key(r, sf) for r in signals}),
        'totals_rows': len(totals),
        'totals_route_segment_ids': len(grouped),
        'id_key_is_equipment_id': False,
        'id_key_contains_administrative_district_code': False,
        'normalization': 'base-10 integer route and segment values; original strings retained',
        'source_status_counts': dict(counts),
        'candidate_rows': len(selected),
        'both_current_endpoint_candidate_rows': len(strict),
        'historical_names_not_verified': HISTORICAL_NAMES,
        'current_town_names': town_names,
        'geometry_available': False,
        'confirmed_manse_signal_locations': None,
        'limitation': 'Endpoint names only. Even matching both endpoints cannot prove every intermediate chainage lies within Manse-gu; duplicate route/segment keys can represent conflicting ledger alternatives. No coordinates inferred.',
        'hashes': {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in [TOWNS, SOURCE / 'road_signal_csv.source', SOURCE / 'road_ledger_totals.source.csv']},
    }
    (HERE / 'validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
