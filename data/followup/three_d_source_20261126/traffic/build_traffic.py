"""Validate and extract the Manse-gu crossing and signals layers."""

import csv
import hashlib
import io
import json
import runpy
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import pyogrio
import shapefile
from pyproj import CRS, Transformer
from shapely import make_valid
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
FIELD = DATA / 'followup/field'
BOUNDARY = DATA / 'geography/manse_gu_boundary_2026-10-01.geojson'
PBF = DATA / 'osm/south-korea-261123.osm.pbf'
ARCHIVE = HERE / 'hwaseong_crosswalks_20230210.egg'
SMART_SOURCE = HERE / 'hwaseong_its_smart_intersections.source.json'
OSM_TIME = '2026-11-23T21:21:17Z'
TO_METRES = Transformer.from_crs(4326, 5179, always_xy=True).transform

OSM_CONFIG = '''[general]
attribute_name_laundering=no

[points]
osm_id=yes
attributes=highway,crossing,crossing:signals,traffic_signals,crossing:markings,traffic_signals:direction
other_tags=no

[lines]
other_tags=no

[multipolygons]
other_tags=no

[multilinestrings]
other_tags=no

[other_relations]
other_tags=no
'''


def sha256(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def feature(geometry, properties):
    return {'type': 'Feature', 'geometry': mapping(geometry), 'properties': properties}


def write_layer(name, features):
    output = HERE / name
    payload = {'type': 'FeatureCollection', 'features': features}
    output.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    return {'file': name, 'features': len(features), 'sha256': sha256(output)}


def build_crosswalks(metric_boundary):
    # Reuse the archive reader, including its block length and CRC checks.
    read_archive = runpy.run_path(str(FIELD / 'build_field_sources.py'))['read_archive']
    archive = ARCHIVE.read_bytes()
    members = read_archive(archive)
    prefix = 'RDL_PDSR_AS.'
    source_crs = CRS.from_wkt(members[prefix + 'prj'].decode('ascii'))
    reader = shapefile.Reader(
        **{suffix: io.BytesIO(members[prefix + suffix]) for suffix in ('shp', 'shx', 'dbf')},
        encoding='cp949',
    )
    metric = Transformer.from_crs(source_crs, 5179, always_xy=True).transform
    geographic = Transformer.from_crs(source_crs, 4326, always_xy=True).transform
    features = []
    for row in reader.iterShapeRecords():
        geometry = make_valid(shape(row.shape.__geo_interface__))
        if transform(metric, geometry).intersects(metric_boundary):
            attributes = row.record.as_dict()
            attributes['in_manse_intersects'] = True
            features.append(feature(transform(geographic, geometry), attributes))

    output = write_layer('manse_gu_official_crosswalks_20230210.geojson', features)
    return features, {
        'source': ARCHIVE.name,
        'source_sha256': hashlib.sha256(archive).hexdigest(),
        'crc_checked_members': sorted(members),
        'source_crs': source_crs.name,
        'source_records': len(reader),
        'unique_management_ids': len({row['properties']['FTR_IDN'] for row in features}),
        'source_equal_to_previous_archive': sha256(ARCHIVE) == sha256(FIELD / ARCHIVE.name),
        'layer_equal_to_previous_extract': output['sha256'] == sha256(FIELD / 'manse_gu_crosswalks_20230210.geojson'),
        'district_intersecting': output,
    }


def load_osm_points(boundary, metric_boundary):
    with TemporaryDirectory(dir=HERE) as temp:
        config = Path(temp) / 'osmconf.ini'
        config.write_text(OSM_CONFIG, encoding='utf-8')
        pyogrio.set_gdal_config_options({'OSM_CONFIG_FILE': str(config)})
        try:
            frame = pyogrio.read_dataframe(PBF, layer='points', bbox=boundary.bounds)
        finally:
            pyogrio.set_gdal_config_options({'OSM_CONFIG_FILE': None})

    groups = {'signals': [], 'crossing_signals': [], 'crossings': []}
    for fields in frame.to_dict('records'):
        highway = fields.get('highway')
        if highway not in {'traffic_signals', 'crossing'}:
            continue
        geometry = fields.pop('geometry')
        if not metric_boundary.covers(transform(TO_METRES, geometry)):
            continue
        tags = {key: value for key, value in fields.items() if isinstance(value, str) and value}
        tags['osm_snapshot_utc'] = OSM_TIME
        record = feature(geometry, tags)
        if highway == 'traffic_signals':
            groups['signals'].append(record)
        else:
            groups['crossings'].append(record)
            flagged = tags.get('crossing') == 'traffic_signals' or tags.get('crossing:signals') == 'yes'
            if flagged and tags.get('crossing:signals') != 'no':
                groups['crossing_signals'].append(record)

    return groups


def build_smart_intersections(metric_boundary):
    source = json.loads(SMART_SOURCE.read_text(encoding='utf-8'))
    ids = {row['sintId'] for row in source}
    if not source or len(source) != len(ids):
        raise ValueError('Expected a non-empty list with distinct smart intersection IDs')

    selected = []
    for row in source:
        lon, lat = row['gisPosx'], row['gisPosy']
        if not (126 < lon < 128 and 36 < lat < 38):
            raise ValueError(f"Unexpected Hwaseong coordinate for smart intersection {row['sintId']}")
        location = Point(lon, lat)
        if metric_boundary.covers(transform(TO_METRES, location)):
            selected.append(feature(location, row))

    return selected, {
        'source_url': 'https://its.hscity.go.kr/v1/hsits/sints',
        'source': SMART_SOURCE.name,
        'source_sha256': sha256(SMART_SOURCE),
        'source_records': len(source),
        'district_inside': write_layer('manse_gu_hscity_its_smart_intersections.geojson', selected),
    }


def site_coverage(layers):
    with (FIELD / 'field_survey_sites.csv').open(encoding='utf-8-sig', newline='') as handle:
        sites = [site for site in csv.DictReader(handle) if site['site_id'] in {'H404-1', 'H404-124'}]
    if len(sites) != 2:
        raise ValueError('Expected both Bio Valley terminal site records')

    metric_layers = {
        name: [transform(TO_METRES, shape(row['geometry'])) for row in records]
        for name, records in layers.items()
    }
    coverage = {}
    for site in sites:
        location = transform(TO_METRES, Point(float(site['station_lon']), float(site['station_lat'])))
        counts = {}
        for name, geometries in metric_layers.items():
            distances = [location.distance(geometry) for geometry in geometries]
            counts[name] = {
                'within_500_m': sum(distance <= 500 for distance in distances),
                'nearest_m': round(min(distances), 1) if distances else None,
            }
        coverage[site['station_id']] = counts
    return coverage


def main():
    district = json.loads(BOUNDARY.read_text(encoding='utf-8-sig'))
    boundary = unary_union([make_valid(shape(row['geometry'])) for row in district['features']])
    metric_boundary = transform(TO_METRES, boundary)
    crosswalks, official = build_crosswalks(metric_boundary)
    smart_intersections, smart_validation = build_smart_intersections(metric_boundary)
    groups = load_osm_points(boundary, metric_boundary)
    osm = {
        'source': PBF.name,
        'snapshot_utc': OSM_TIME,
        'traffic_signal_nodes': write_layer('manse_gu_osm_traffic_signals_20261123.geojson', groups['signals']),
        'crossing_nodes': write_layer('manse_gu_osm_crossings_20261123.geojson', groups['crossings']),
        'explicit_signal_crossing_nodes': write_layer('manse_gu_osm_signalized_crossings_20261123.geojson', groups['crossing_signals']),
        'traffic_signal_tag_counts': dict(Counter(row['properties'].get('traffic_signals', '') for row in groups['signals'])),
    }
    coverage = site_coverage({'official_crosswalks': crosswalks, 'smart_intersections': smart_intersections, **groups})
    result = {
        'district_boundary': BOUNDARY.name,
        'district_boundary_sha256': sha256(BOUNDARY),
        'output_crs': 'EPSG:4326',
        'distance_crs': 'EPSG:5179',
        'official_crosswalks': official,
        'hscity_its_smart_intersections': smart_validation,
        'osm': osm,
        'bio_valley_terminal': coverage,
    }
    (HERE / 'validation.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
