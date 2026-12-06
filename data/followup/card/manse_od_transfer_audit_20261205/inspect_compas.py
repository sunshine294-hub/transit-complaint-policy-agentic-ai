"""Inspect historical public Hwaseong TripChain privately; emit aggregates only."""
from pathlib import Path
from collections import Counter, defaultdict
from datetime import datetime
import csv, hashlib, io, json, secrets, zipfile
import pandas as pd
from shapely.geometry import shape, Point
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parents[2]
PRIVATE = DATA / 'private' / 'manse_od_transfer_audit_20261205'
ARCHIVE = PRIVATE / 'COMPAS_SBJ_1910_001_original.zip'

def clean(value):
    return value.strip(" '\"|\t\r\n")

def present(value):
    return bool(value) and set(value) != {'0'}

def read_ref(archive, name):
    with io.TextIOWrapper(archive.open(name), encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))

def normalize_id(value):
    value = value.strip()
    return value[:-2] if value.endswith('.0') and value[:-2].isdigit() else value

def main():
    secret_path = PRIVATE / 'cohort_key.bin'
    if not secret_path.exists():
        secret_path.write_bytes(secrets.token_bytes(32))
    secret = secret_path.read_bytes()
    geo = json.loads((DATA / 'geography' / 'manse_gu_boundary_2026-10-01.geojson').read_text(encoding='utf-8'))
    polygon = unary_union([shape(f['geometry']) for f in geo['features']])
    counts, date_counts, time_errors, complete_codes, multi = Counter(), Counter(), Counter(), Counter(), Counter()
    matches = {key: Counter() for key in ['표준정류장ID', '이비카드정류장ID', '정류소번호', '모바일정류장ID']}
    card_days = defaultdict(set)
    parsed = []
    with zipfile.ZipFile(ARCHIVE) as archive:
        crc = archive.testzip()
        if crc is not None:
            raise RuntimeError('Archive CRC failed')
        stations = read_ref(archive, 'stations_table.csv')
        routes = read_ref(archive, 'routestationmapping.csv')
        mapping = {key: defaultdict(list) for key in matches}
        spatial_ids = set()
        for index, station in enumerate(stations):
            try:
                station['_lon'], station['_lat'] = float(station['WGS84경도']), float(station['WGS84위도'])
                station['_manse'] = polygon.covers(Point(station['_lon'], station['_lat']))
            except (ValueError, TypeError):
                station['_manse'] = False
            if station['_manse']:
                spatial_ids.add(index)
            for key in matches:
                value = normalize_id(station[key])
                if present(value):
                    mapping[key][value].append(index)
        with io.TextIOWrapper(archive.open('TripChain.csv'), encoding='utf-8-sig', newline='') as stream:
            reader = csv.reader(stream)
            raw_header = next(reader)
            header = [clean(value) for value in raw_header]
            header_map = {name: i for i, name in enumerate(header)}
            fields = ['암호화카드번호', '교통카드발행사ID', '총이용객수', '환승횟수', '최초승차일시',
                      '최종하차일시', '최초승차역ID', '최종하차역ID', '트립체인완료코드']
            for values in reader:
                counts['rows'] += 1
                if len(values) != len(header):
                    counts['wrong_field_count'] += 1
                    continue
                values = [clean(value) for value in values]
                row = dict(zip(header, values))
                complete_codes[row['트립체인완료코드'].rstrip(';')] += 1
                multi['one' if row['총이용객수'] == '1' else 'other_or_missing'] += 1
                origin_value = row['최초승차역ID'] if present(row['최초승차역ID']) else row['승차역ID1']
                counts['origin_taken_from_first_leg_due_to_missing_summary_origin'] += not present(row['최초승차역ID'])
                for field in ['최초승차역ID', '하차역ID1', '하차역ID2', '하차역ID3', '최종하차역ID']:
                    counts['nonmissing_' + field] += present(row[field])
                for key in mapping:
                    matches[key]['origin'] += normalize_id(origin_value) in mapping[key]
                    matches[key]['destination'] += normalize_id(row['최종하차역ID']) in mapping[key]
                try:
                    start = datetime.strptime(row['최초승차일시'], '%Y%m%d%H%M%S')
                    end = datetime.strptime(row['최종하차일시'], '%Y%m%d%H%M%S')
                except ValueError:
                    time_errors['unparseable'] += 1
                    continue
                day = start.strftime('%Y%m%d')
                date_counts[day] += 1
                if not present(row['암호화카드번호']) or not present(row['교통카드발행사ID']):
                    counts['missing_card_or_issuer'] += 1
                    continue
                namespace = row['교통카드발행사ID'] + ':' + row['암호화카드번호']
                token = hashlib.blake2b(namespace.encode(), key=secret, digest_size=16).hexdigest()
                card_days[token].add(day)
                if not 0 <= (end - start).total_seconds() <= 86400:
                    time_errors['inverted_or_over_24h'] += 1
                    continue
                if row['총이용객수'] != '1':
                    continue
                try:
                    observed_legs = [leg for leg in range(1,6) if present(row[f'승차일시{leg}'])]
                    leg_count = int(row['환승횟수'])
                    if not 1 <= leg_count <= 5 or observed_legs != list(range(1,leg_count+1)):
                        raise ValueError()
                    previous = None
                    for leg in range(1, leg_count + 1):
                        board = datetime.strptime(row[f'승차일시{leg}'], '%Y%m%d%H%M%S')
                        alight = datetime.strptime(row[f'하차일시{leg}'], '%Y%m%d%H%M%S')
                        if alight < board or (previous and board < previous):
                            raise ValueError()
                        if not present(row[f'승차역ID{leg}']):
                            raise ValueError()
                        previous = alight
                    if row['최초승차일시'] != row['승차일시1'] or origin_value != row['승차역ID1']:
                        raise ValueError()
                    if row['최종하차일시'] != row[f'하차일시{leg_count}'] or not present(row['최종하차역ID']):
                        raise ValueError()
                    if present(row[f'하차역ID{leg_count}']) and row['최종하차역ID'] != row[f'하차역ID{leg_count}']:
                        raise ValueError()
                except (ValueError, KeyError):
                    counts['invalid_chain_fields'] += 1
                    continue
                parsed.append(dict(card_token=token, service_day=day, start_time=start, end_time=end,
                                   raw_origin=normalize_id(origin_value), raw_destination=normalize_id(row['최종하차역ID']),
                                   transfer_count=leg_count-1, source_transfer_field=leg_count, collection_count=row['수집건수'],
                                   completion_code=row['트립체인완료코드'].rstrip(';')))
        pd.DataFrame(parsed).to_parquet(PRIVATE / 'logical_checked_unlinked_journeys.parquet', index=False, compression='zstd')
        # Pick the reference namespace with the strongest observed endpoint coverage.
        selected_key = max(matches, key=lambda key: matches[key]['origin'] + matches[key]['destination'])
        linked = []
        ambiguous = 0
        for row in parsed:
            ids = []
            for field in ['raw_origin', 'raw_destination']:
                candidates = mapping[selected_key].get(row[field], [])
                canonical = {normalize_id(stations[i]['표준정류장ID']) for i in candidates}
                if len(canonical) != 1:
                    ids = []
                    if len(canonical) > 1:
                        ambiguous += 1
                    break
                ids.append(candidates[0])
            if not ids:
                continue
            origin, destination = [stations[i] for i in ids]
            row.update(origin_key='legacy_bus:' + normalize_id(origin['표준정류장ID']),
                       destination_key='legacy_bus:' + normalize_id(destination['표준정류장ID']),
                       origin_inside_current_manse=origin['_manse'], destination_inside_current_manse=destination['_manse'])
            linked.append(row)
        pd.DataFrame(linked).to_parquet(PRIVATE / 'historical_linked_journeys.parquet', index=False, compression='zstd')
    frame = pd.DataFrame(linked)
    manse = frame[frame.origin_inside_current_manse]
    active = manse.groupby('card_token').service_day.nunique()
    summary = dict(status='historical_dataset_acquired_and_inspected', source_archive_bytes=ARCHIVE.stat().st_size,
                   zip_crc='PASS', raw_columns=len(header), column_names=header,
                   raw_header_note='SQL concatenation markers in header, trailing spaces in values; trimmed in private derivative, original ZIP unchanged.',
                   counts=dict(counts), observed_service_dates=dict(sorted(date_counts.items())),
                   time_errors=dict(time_errors), passenger_count_groups=dict(multi), completion_code_counts=dict(complete_codes),
                   unique_card_issuer_tokens=len(card_days), cards_seen_multiple_days=sum(len(days) >= 2 for days in card_days.values()),
                   endpoint_reference_id_match_counts={k: dict(v) for k, v in matches.items()},
                   selected_station_id_namespace=selected_key,
                   station_reference_rows=len(stations), station_rows_inside_current_manse=len(spatial_ids),
                   one_passenger_time_and_partial_chain_checked_rows=len(parsed), unambiguous_reference_linked_rows=len(linked),
                   ambiguous_endpoint_reference_checks=ambiguous,
                   current_manse_origin_journeys=len(manse), current_manse_origin_cards=int(manse.card_token.nunique()),
                   current_manse_origin_active_days_histogram={str(k): int(v) for k,v in active.value_counts().sort_index().items()},
                   current_manse_origin_daily_rows={str(k):int(v) for k,v in manse.service_day.value_counts().sort_index().items()},
                   h404_route_alias_reference_matches={needle:sum(needle in ' '.join(r.values()) for r in routes)
                                                      for needle in ['H404','400-4','233000378','41111014']},
                   limitations=['2018 July four days, not current 2026 service or demand.',
                                'Current Manse boundary spatially applied to historical stop coordinates.',
                                'Card+issuer token is not verified individual identity.',
                                'Fields and chain consistency do not independently prove raw-tag provenance.',
                                'Summary origin is empty: first boarding-stop ID used as the origin.',
                                'Source transfer-count field interpreted by observed sequential boarding legs, not its label alone.',
                                'Missing per-leg alighting IDs prevent full transfer-edge verification; final destination uses source summary field.',
                                'Four days cannot satisfy original eight-training-active-days criterion.'])
    (ROOT / 'compas_quality.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k:v for k,v in summary.items() if k != 'column_names'}, ensure_ascii=False))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        import traceback
        print('COMPAS_INSPECT_FAILED', type(exc).__name__, 'line', traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
