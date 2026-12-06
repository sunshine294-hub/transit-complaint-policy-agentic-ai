"""Audit public TAIMS reference coverage without exposing card records/tokens."""
from pathlib import Path
from collections import Counter
import csv, hashlib, io, json, math, zipfile, sys
import joblib
import pyarrow.parquet as pq
import pyarrow.parquet as pq
from shapely.geometry import shape, Point
from shapely.ops import unary_union, transform
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parents[2]
PRIVATE = DATA / 'private' / '교통카드_개인승하차_서울TAIMS'

def read_csv(body):
    return list(csv.DictReader(io.StringIO(body.decode('utf-8-sig'))))

def coordinates(row):
    try:
        a, b = float(row['BSST_LAT']), float(row['BSST_LON'])
        if not a or not b:
            return None
        # The source labels are not reliable geographic axis labels: observed
        # values in LAT are ~127xx, LON ~37xx (degrees and decimal minutes).
        x, y = (a, b) if abs(a) > abs(b) else (b, a)
        if abs(x) > 180:
            if x % 100 >= 60 or y % 100 >= 60:
                return None
            x, y = int(x / 100) + x % 100 / 60, int(y / 100) + y % 100 / 60
        return (x, y) if 120 < x < 135 and 30 < y < 42 else None
    except (ValueError, TypeError):
        return None

def main():
    extended = '--extended' in sys.argv
    min_day, max_day = ('20261005', '20261201') if extended else ('20261019', '20261129')
    boundary_source = DATA / 'geography' / 'manse_gu_boundary_2026-10-01.geojson'
    geo = json.loads(boundary_source.read_text(encoding='utf-8'))
    polygon = unary_union([shape(f['geometry']) for f in geo['features']])
    project = Transformer.from_crs(4326, 5179, always_xy=True).transform
    projected = transform(project, polygon)
    all_bus, all_rail, all_routes, day_reports = {}, {}, {}, []
    for path in sorted(PRIVATE.glob('TAIMS_*.zip')):
        day = path.stem.split('_')[-1]
        if not min_day <= day <= max_day:
            continue
        report = dict(day=day, archive=path.name, refs={})
        with zipfile.ZipFile(path) as archive:
            for member, target, key in [('VW_KSCC_DO_CARD.csv', all_routes, 'ROUTE_ID'),
                                         ('VW_KSCC_DH_CARD.csv', all_bus, 'BSST_ID'),
                                         ('VW_KSCC_DV_CARD.csv', all_rail, 'OUT_STN_NUM')]:
                if member not in archive.namelist():
                    report['refs'][member] = dict(status='member_absent')
                    continue
                body = archive.read(member)
                rows = read_csv(body)
                report['refs'][member] = dict(rows=len(rows), bytes=len(body), sha256=hashlib.sha256(body).hexdigest(),
                                              fields=list(rows[0]) if rows else [])
                for row in rows:
                    if row.get(key):
                        target[row[key]] = row
                if key == 'BSST_ID':
                    coords = [coordinates(row) for row in rows]
                    report['bus_reference_region_rows'] = dict(Counter(row['SIDO_NM'] + '/' + row['SIGUN_NM'] for row in rows))
                    report['bus_rows_with_usable_coordinate_interpretation'] = sum(c is not None for c in coords)
                    report['bus_rows_inside_manse_boundary'] = sum(c is not None and polygon.covers(Point(c)) for c in coords)
                    report['bus_rows_named_hwaseong'] = sum('화성' in row['SIGUN_NM'] or '만세' in row['SIGUN_NM'] for row in rows)
                if key == 'ROUTE_ID':
                    report['h404_route_reference_text_matches'] = {
                        needle: sum(needle in ' '.join(row.values()) for row in rows)
                        for needle in ['H404', '400-4', '233000378', '41111014', '화성도시공사']}
        day_reports.append(report)
    model = joblib.load(PRIVATE / 'destination_model_20261205' / 'destination_ranker.joblib')
    origins, destinations = set(model['origin_map']), set(model['destinations'])
    coords_by_bus = {key: c for key, row in all_bus.items() if (c := coordinates(row)) is not None}
    inside_ids = {key for key, c in coords_by_bus.items() if polygon.covers(Point(c))}
    local_source = DATA / '화성시_만세구_정류소판정.csv'
    with local_source.open(encoding='utf-8-sig', newline='') as f:
        local = [r for r in csv.DictReader(f) if r['판정'] == '만세구']
    local_ids = {r['정류소아이디'] for r in local}
    # This is an equality diagnostic only; no cross-system ID mapping assumption.
    id_equality = local_ids.intersection(all_bus)
    ids_in_vocabulary = lambda vocabulary: {value.split(':', 1)[1] for value in vocabulary}
    def vocabulary_summary(vocabulary):
        ids = ids_in_vocabulary(vocabulary)
        return dict(keys=len(vocabulary), unique_raw_stop_ids=len(ids),
                    stop_ids_matching_taims_bus_reference=len(ids.intersection(all_bus)),
                    stop_ids_matching_taims_rail_reference=len(ids.intersection(all_rail)),
                    bus_stop_ids_geographically_inside_manse=len(ids.intersection(inside_ids)),
                    raw_numeric_id_equal_to_gbis_manse=len(ids.intersection(local_ids)),
                    geographic_manse_match_rate=len(ids.intersection(inside_ids)) / len(ids) if ids else None)
    distances = [projected.distance(Point(*project(*c))) for c in coords_by_bus.values()]
    report = dict(checked_archive_days=len(day_reports), boundary_bounds=list(polygon.bounds),
                  reference_bus_unique_ids=len(all_bus), reference_rail_unique_ids=len(all_rail),
                  reference_route_unique_ids=len(all_routes), bus_ids_with_coordinate_interpretation=len(coords_by_bus),
                  bus_ids_inside_manse_boundary=len(inside_ids),
                  bus_ids_named_hwaseong=sum('화성' in r['SIGUN_NM'] or '만세' in r['SIGUN_NM'] for r in all_bus.values()),
                  nearest_taims_bus_reference_distance_to_manse_boundary_m=min(distances) if distances else None,
                  manse_gbis_source_rows=len(local), manse_gbis_unique_ids=len(local_ids),
                  raw_gbis_bus_id_equality_count=len(id_equality),
                  model_origins=vocabulary_summary(origins), model_destinations=vocabulary_summary(destinations),
                  stop_id_mapping_caution='Raw numeric equality is not a validated crosswalk; TAIMS and GBIS namespaces differ.',
                  coordinate_interpretation='Magnitude-determined axes; degrees+decimal minutes converted to decimal degrees. DV has no coordinates. Spatial coverage only for usable DH bus coordinates.',
                  rail_coverage_limit='Rail DV reference has names/IDs but no coordinates; no geographic inference of missing rail coordinates.',
                  daily=day_reports)
    extension = DATA / 'private' / 'taims_extension_20261205' / 'extended_journeys.parquet'
    if extension.exists():
        # Never inspect new Nov30/Dec1 outcome rows for this coverage audit.
        frame = pq.read_table(extension, filters=[('service_day', '<=', '20261129'), ('model_eligible', '=', True)],
                              columns=['origin_key','destination_key','split','service_day']).to_pandas()
        train = frame[frame.split.eq('train')]
        report['v2_training_vocabulary_coverage'] = {
            'six_week_selection_train_rows': len(train),
            'six_week_origins': vocabulary_summary(set(train.origin_key)),
            'six_week_destinations': vocabulary_summary(set(train.destination_key)),
            'available_refit_through_20261129_origins': vocabulary_summary(set(frame.origin_key)),
            'available_refit_through_20261129_destinations': vocabulary_summary(set(frame.destination_key)),
            'new_holdout_outcome_rows_inspected': False,
        }
    extension = DATA / 'private' / 'taims_extension_20261205' / 'extended_journeys.parquet'
    if extension.exists():
        # Never inspect new Nov30/Dec1 outcome rows for this coverage audit.
        frame = pq.read_table(extension, filters=[('service_day', '<=', '20261129'), ('model_eligible', '=', True)],
                              columns=['origin_key','destination_key','split','service_day']).to_pandas()
        train = frame[frame.split.eq('train')]
        report['v2_training_vocabulary_coverage'] = {
            'six_week_selection_train_rows': len(train),
            'six_week_origins': vocabulary_summary(set(train.origin_key)),
            'six_week_destinations': vocabulary_summary(set(train.destination_key)),
            'available_refit_through_20261129_origins': vocabulary_summary(set(frame.origin_key)),
            'available_refit_through_20261129_destinations': vocabulary_summary(set(frame.destination_key)),
            'new_holdout_outcome_rows_inspected': False,
        }
    report['source_period'] = [min_day, max_day]
    output = 'coverage_audit_58days.json' if extended else 'coverage_audit.json'
    (ROOT / output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'daily'}, ensure_ascii=False))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        import traceback
        print('COVERAGE_FAILED', type(exc).__name__, 'line', traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
