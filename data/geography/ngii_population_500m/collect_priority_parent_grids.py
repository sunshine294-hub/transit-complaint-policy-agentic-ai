"""Save public NGII 1 km totals and counts aged 65+ for the 500 m priority gaps."""

import argparse
import csv
import hashlib
import json
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MONTH = '202410'
REGION = '4159'
URL = 'https://stat.ngii.go.kr/mn/statLayerIdentify.do'
MAP = 'https://map.ngii.go.kr/ms/map/NlipMap.do?tabGb=statsMap'
INDICATORS = {'020001001': '총 인구 수(전체)', '020001010': '고령 인구 수(전체)'}
SOURCE = HERE / 'ngii_priority_parent_1km_202410.source.jsonl'
PARENTS = HERE / 'manse_priority_parent_population_1km_202410.csv'
CHILDREN = HERE / 'manse_priority_age65_gaps_parent_crosswalk_202410.csv'
REPORT = HERE / 'priority_parent_population_202410.verification.json'


def csv_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def grid_lookup():
    source = HERE.parent / 'manse_gu_sgis_population_grid_1km_2024.geojson'
    features = json.loads(source.read_text(encoding='utf-8'))['features']
    project = Transformer.from_crs(4326, 5179, always_xy=True).transform
    parent_by_bounds = {}
    for feature in features:
        bounds = transform(project, shape(feature['geometry'])).bounds
        edge_x, edge_y, end_x, end_y = (round(value) for value in bounds)
        if end_x - edge_x != 1000 or end_y - edge_y != 1000:
            raise ValueError(f'Unexpected SGIS 1 km bounds: {bounds}')
        parent_by_bounds[edge_x, edge_y] = feature['properties']['grid_id']

    population = {row['grid_id']: row for row in csv_rows(
        HERE / 'manse_gu_ngii_population_age65_500m_202410.csv')}
    children, parent_centres = [], {}
    for row in csv_rows(ROOT / 'vulnerability_map/output/priority_500m.csv'):
        grid_id = row['grid_id']
        population_row = population[grid_id]
        if population_row['ngii_age65_plus_share_pct']:
            continue
        x, y = project(float(row['centre_lon']), float(row['centre_lat']))
        left, bottom = int(x // 1000) * 1000, int(y // 1000) * 1000
        parent = parent_by_bounds[left, bottom]
        if parent != grid_id[:4] + grid_id[5:7]:
            raise ValueError(f'500 m and 1 km grid identifiers do not align: {grid_id}, {parent}')
        parent_centres[parent] = left + 500, bottom + 500
        children.append({
            'grid_id_500m': grid_id,
            'grid_id_1km': parent,
            'town_500m': row['town'],
            'ngii_total_status_500m': population_row['ngii_total_status'],
            'ngii_age65_plus_status_500m': population_row['ngii_age65_plus_status'],
        })
    if len(children) != 89 or len(parent_centres) != 75:
        raise ValueError('Unexpected 500 m gaps or unique 1 km parents')
    return parent_centres, children


def queries(centres):
    return {
        (grid_id, indicator): {
            'stats_id': indicator, 'x_coord': str(x), 'y_coord': str(y),
            'type': '0', 'sigCd': REGION, 'hidden': 'true', 'year': MONTH,
            'mnt': '_202307',
        }
        for grid_id, (x, y) in sorted(centres.items())
        for indicator in INDICATORS
    }


def decode(body, params):
    if body.get('param') != params or body.get('success') != '0':
        raise ValueError(f'NGII returned wrong query parameters: {body!r}')
    records = body.get('statLayerIdentifyResult')
    if not isinstance(records, list) or len(records) > 1:
        raise ValueError(f'Unexpected NGII result: {body!r}')
    if not records:
        return '', 'no_result', ''
    record = records[0]
    if record.get('statsnm') != '인구정보 - (격자) 1KM' or record.get('valuenm') != INDICATORS[params['stats_id']]:
        raise ValueError(f'NGII returned a different indicator: {record!r}')
    value = record.get('value')
    area = record.get('sigungunm') or ''
    # The public map displays population value 0 or null as N/A.
    if value in (0, None, 'N/A', 'N/A ', 'NA'):
        return '', 'na_on_public_map', area
    if (record.get('unit') != '명' or isinstance(value, bool)
            or not isinstance(value, (int, float)) or int(value) != value or value < 0):
        raise ValueError(f'Invalid NGII population number: {record!r}')
    return int(value), 'published', area


def capture(query_map):
    import requests
    import truststore

    truststore.inject_into_ssl()

    def get(entry):
        (grid_id, indicator), params = entry
        for attempt in range(3):
            try:
                response = requests.get(URL, params=params, headers={'Referer': MAP}, timeout=15)
                response.raise_for_status()
                body = response.json()
                decode(body, params)
                return {'grid_id': grid_id, 'indicator': indicator, 'response': body}
            except (requests.RequestException, ValueError) as error:
                if attempt == 2:
                    return {'grid_id': grid_id, 'indicator': indicator, 'query': params, 'error': str(error)}
                time.sleep(attempt + 1)

    with SOURCE.open('w', encoding='utf-8', newline='\n') as stream:
        with ThreadPoolExecutor(max_workers=4) as workers:
            for index, result in enumerate(workers.map(get, query_map.items()), 1):
                stream.write(json.dumps(result, ensure_ascii=False) + '\n')
                stream.flush()
                if index % 25 == 0:
                    print(f'{index}/{len(query_map)} public NGII requests', flush=True)


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def make_outputs(centres, children, query_map):
    records = {}
    for line in SOURCE.read_text(encoding='utf-8').splitlines():
        entry = json.loads(line)
        key = entry['grid_id'], entry['indicator']
        if key in records:
            raise ValueError(f'Duplicate NGII response: {key}')
        records[key] = decode(entry['response'], query_map[key]) if 'response' in entry else ('', 'request_error', '')
    if records.keys() != query_map.keys():
        raise ValueError('Missing or extra NGII response keys')

    totals_500m = {row['grid_id']: int(row['ngii_population_total']) for row in csv_rows(
        HERE / 'manse_gu_ngii_population_age65_500m_202410.csv') if row['ngii_population_total']}
    comparable_children = 0
    for row in children:
        child, parent = row['grid_id_500m'], row['grid_id_1km']
        parent_total, status, _ = records[parent, '020001001']
        if child in totals_500m and status == 'published':
            comparable_children += 1
            if totals_500m[child] > parent_total:
                raise ValueError(f'500 m total exceeds parent total: {child}, {parent}')

    parents = []
    for grid_id, (x, y) in sorted(centres.items()):
        total, total_status, total_area = records[grid_id, '020001001']
        older, older_status, older_area = records[grid_id, '020001010']
        if total_status == older_status == 'published' and older > total:
            raise ValueError(f'1 km age 65+ exceeds total: {grid_id}')
        parents.append({
            'grid_id_1km': grid_id,
            'epsg5179_centre_easting': x,
            'epsg5179_centre_northing': y,
            'reference_month': '2024-10',
            'ngii_total': total if total_status == 'published' else '',
            'ngii_age65_plus': older if older_status == 'published' else '',
            'ngii_age65_plus_share_pct': round(100 * older / total, 6)
            if total_status == older_status == 'published' else '',
            'ngii_total_status': total_status,
            'ngii_age65_plus_status': older_status,
            'ngii_query_area': total_area or older_area,
        })
    published_parents = {row['grid_id_1km'] for row in parents if row['ngii_age65_plus_share_pct'] != ''}
    write_csv(PARENTS, parents)
    write_csv(CHILDREN, children)
    report = {
        'source_url': URL,
        'official_map_url': MAP,
        'reference_month': '2024-10',
        'ngii_historical_hwaseong_query_code': REGION,
        '500m_gaps': len(children),
        '1km_parent_grids': len(parents),
        'requests': len(query_map),
        '500m_published_totals_checked_against_published_parent_total': comparable_children,
        'parent_total_status': Counter(row['ngii_total_status'] for row in parents),
        'parent_age65_plus_status': Counter(row['ngii_age65_plus_status'] for row in parents),
        'parents_with_published_age65_plus_and_total': len(published_parents),
        '500m_gaps_with_published_parent_age65_plus_and_total': sum(
            row['grid_id_1km'] in published_parents for row in children),
        'output_sha256': {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                          for path in (SOURCE, PARENTS, CHILDREN)},
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture', action='store_true', help='Refresh public map responses before verification')
    args = parser.parse_args()
    parent_centres, child_rows = grid_lookup()
    query_map = queries(parent_centres)
    if args.capture:
        capture(query_map)
    make_outputs(parent_centres, child_rows, query_map)
