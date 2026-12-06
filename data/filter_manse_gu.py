"""Filter the supplied stop ridership CSV using archived GBIS coordinates."""
import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook
from shapely.geometry import Point, shape
from shapely.ops import unary_union

DATA = Path(__file__).resolve().parent
SOURCE = DATA / '화성시.csv'
STATIONS = DATA / 'followup/service/manse_route_registry_20261125/GGD_StationInfo_M.xlsx'
BOUNDARY = DATA / 'geography/manse_gu_boundary_2026-10-01.geojson'
TOWNS = DATA / 'geography/manse_gu_towns_2026-10-01.geojson'
OUTPUT = DATA / '화성시_만세구.csv'
AUDIT = DATA / '화성시_만세구_정류소판정.csv'
UNKNOWN = DATA / '화성시_만세구_위치미확인.csv'
BMS = DATA / '화성시_만세구_BMS보완근거.csv'
ADMIN = DATA / 'geography/mois_hwaseong_admin_town_population_age_202410.source.csv'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_csv(path, encoding):
    with path.open(encoding=encoding, newline='') as stream:
        reader = csv.DictReader(stream)
        return reader.fieldnames, list(reader)


def write_csv(path, fields, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main():
    source_hash = sha(SOURCE)
    fields, rows = read_csv(SOURCE, 'cp949')
    boundary = unary_union([shape(f['geometry']) for f in json.loads(BOUNDARY.read_text(encoding='utf-8'))['features']])
    towns = [(f['properties'], shape(f['geometry'])) for f in json.loads(TOWNS.read_text(encoding='utf-8'))['features']]
    assert boundary.is_valid and boundary.equals(unary_union([g for _, g in towns]))
    book = load_workbook(STATIONS, read_only=True, data_only=True)
    stops = {}
    for sheet in book:
        sheet.reset_dimensions()
        iterator = sheet.iter_rows(values_only=True)
        headers = next(iterator)
        for values in iterator:
            item = dict(zip(headers, values))
            if not item.get('STATION_ID'):
                continue
            sid = str(item['STATION_ID'])
            xy = float(item['X']), float(item['Y'])
            assert sid not in stops or stops[sid] == xy
            stops[sid] = xy
    book.close()
    _, historical_rows = read_csv(BMS, 'utf-8-sig')
    historical = {r['정류장아이디']: r for r in historical_rows}
    town_names = {r['manse_gu_town'] for r in read_csv(DATA / 'geography/manse_gu_mois_town_age65_202410.csv', 'utf-8-sig')[1]}
    admin_codes = {}
    for r in read_csv(ADMIN, 'cp949')[1]:
        match = re.search(r'경기도 화성시 (\S+)\s*\((\d{10})\)', r['행정구역'])
        if match and match[1] in town_names:
            admin_codes[match[2]] = match[1]
    assert len(admin_codes) == 10
    kept, unknown, audit = [], [], []
    for index, row in enumerate(rows, 2):
        if row['시군명'] != '화성시':
            continue
        sid = row['정류소아이디']
        xy = stops.get(sid)
        status, town, method = '위치미확인', '', '위치자료 ID 미매칭'
        if xy is None:
            old = historical.get(sid)
            if old and old['정류장명'] == row['정류소명'] and old['ARS아이디'] == row['정류소ARS'] and old['행정동코드'] in admin_codes:
                status, town, method = '만세구', admin_codes[old['행정동코드']], '과거 BMS 행정동코드'
                kept.append(row)
            else:
                unknown.append(row)
        else:
            method = 'GBIS 경위도와 만세구 경계'
            point = Point(*xy)
            inside = boundary.covers(point)
            status = '만세구' if inside else '만세구외'
            if inside:
                kept.append(row)
                town = ','.join(p['adm_nm'] for p, g in towns if g.covers(point))
                assert town
        audit.append(dict(원본행번호=index, 정류소아이디=sid, 정류소ARS=row['정류소ARS'],
                          정류소명=row['정류소명'], 경도=xy[0] if xy else '',
                          위도=xy[1] if xy else '', 판정=status, 읍면동=town, 판정근거=method))
    write_csv(OUTPUT, fields, kept)
    write_csv(UNKNOWN, fields, unknown)
    write_csv(AUDIT, list(audit[0]), audit)
    saved_fields, saved = read_csv(OUTPUT, 'utf-8-sig')
    assert saved_fields == fields and saved == kept
    assert sha(SOURCE) == source_hash
    assert len(kept) + len(unknown) + sum(a['판정'] == '만세구외' for a in audit) == len(audit)
    report = dict(source=str(SOURCE.relative_to(DATA)), source_sha256=source_hash,
                  source_encoding='cp949', output_encoding='utf-8-sig', source_rows=len(rows),
                  source_dates=sorted({r['일자'] for r in rows}), hwaseong_rows=len(audit),
                  classifications=dict(Counter(a['판정'] for a in audit)),
                  output_rows=len(kept), output_unique_stops=len({r['정류소아이디'] for r in kept}),
                  boundary=str(BOUNDARY.relative_to(DATA)), boundary_sha256=sha(BOUNDARY),
                  station_source=str(STATIONS.relative_to(DATA)), station_sha256=sha(STATIONS),
                  historical_supplement_rows=sum(a['판정근거'] == '과거 BMS 행정동코드' for a in audit),
                  historical_evidence_sha256=sha(BMS), administrative_codes_sha256=sha(ADMIN),
                  rule='시군명=화성시; 정류소아이디=STATION_ID; EPSG:4326 X/Y; boundary.covers(point). 위치 미매칭은 BMS ID/명칭/ARS 일치 및 만세구 소속 과거 행정동코드로 보완.',
                  note='2025-06-01 승하차 자료에 2026-10-01 만세구 경계와 2026-11-25 위치 자료를 적용. 과거 BMS 코드로 2행 보완. 위치미확인은 별도 보관. 노선 열 없음.',
                  preserved_columns=True, preserved_row_order_and_values=True, original_unchanged=True)
    (DATA / '화성시_만세구_처리결과.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
