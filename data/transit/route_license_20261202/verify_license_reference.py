"""Reconcile supplied references to their original bytes; never rewrite sources."""
import csv
import datetime as dt
import hashlib
import io
import json
import re
import sqlite3
from collections import Counter
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
GBIS = ROOT / 'data/capstone/07_공유자료/공유자료_화성시_버스노선_20261106/01_노선목록_운행정보/hwasung_routes.csv'
FILES = {'화성시 시내버스노선현황': 'hs_city_routes_20260201.source.csv', '화성시 마을버스노선현황': 'hs_village_routes_20260201.source.csv', '수원시 시내버스노선현황': 'suwon_city_routes_20260915.source.csv', '안산시 시내버스노선 정보(운행대수)': 'ansan_city_routes_20260205.source.csv'}


def read(path):
    data = path.read_bytes()
    for encoding in ['utf-8-sig', 'cp949']:
        try:
            return list(csv.DictReader(io.StringIO(data.decode(encoding))))
        except UnicodeDecodeError:
            pass
    raise ValueError('Cannot decode ' + path.name)


def norm(value):
    return re.sub(r'[\s.·()（）\-]', '', value or '')


def company(value):
    return re.sub(r'^화성-|\(주\)|㈜|\s', '', value or '')


def route_name(value):
    return re.sub(r'\s', '', value or '').replace('번(', '(').rstrip('번')


def integer(value):
    if value is None or str(value).strip() == '':
        return None
    number = float(str(value).replace(',', ''))
    if number < 0 or not number.is_integer():
        raise ValueError('Vehicle reference must be a nonnegative integer')
    return int(number)


def main():
    receipts = json.loads((HERE / 'acquisition.json').read_text(encoding='utf-8-sig'))
    proofs = {Path(r['file']).name: r for r in receipts}
    raw, discrepancies, source_proofs = {}, [], []
    for label, filename in FILES.items():
        file = HERE / 'raw' / filename
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        receipt = proofs.get(filename, {})
        verified = digest == receipt.get('sha256') and str(receipt.get('http', '')).startswith('200 ')
        source_proofs.append({'path': file.relative_to(ROOT).as_posix(), 'sha256': digest, 'verified': verified})
        if not verified:
            discrepancies.append({'source': filename, 'issue': 'source_hash_or_receipt'})
        raw[label] = read(file)
    supplied_path = HERE / 'manse_route_license_counts.csv'
    supplied, catalog = read(supplied_path), {r['routeId']: r for r in read(GBIS)}
    db = sqlite3.connect((ROOT / 'dashboard/service/transit.sqlite').resolve().as_uri() + '?mode=ro', uri=True)
    try:
        names = dict(db.execute('SELECT route_id,name FROM routes'))
        data_version = db.execute("SELECT value FROM metadata WHERE key='version'").fetchone()[0]
        vehicles = defaultdict(set)
        for rid, vehicle in db.execute("SELECT DISTINCT route_id,vehicle_id FROM observations WHERE vehicle_id<>''"):
            vehicles[rid].add(vehicle)
    finally:
        db.close()
    observed_profile = json.loads((ROOT / 'data/transit/route_vehicle_counts_20261202/profile.json').read_text(encoding='utf-8'))
    if not observed_profile.get('verified') or observed_profile.get('dataVersion') != data_version:
        raise ValueError('Verified observed-vehicle profile is missing or outdated')
    records = {}
    for row in supplied:
        rid, label = row['route_id'], row['인가자료']
        if rid in records or names.get(rid) != row['노선']:
            discrepancies.append({'routeId': rid, 'issue': 'duplicate_or_route_name_mismatch'})
        gb = catalog.get(rid, {})
        record = {'routeId': rid, 'routeName': row['노선'], 'count': integer(row['인가대수']), 'registeredCount': integer(row['등록대수']), 'countKind': None, 'countLabel': '미확보', 'sourceDate': row['인가자료기준일'] or None, 'sourceTitle': label or None, 'sourcePath': None, 'sourceSha256': None, 'sourceUrl': None, 'matchMethod': row['매칭방법'] or None, 'matchStatus': 'missing', 'matchVerified': False, 'referenceOnly': True, 'allocationKnown': False, 'reportedZeroUnexplained': False, 'note': row['비고'] or '', 'warnings': []}
        if label:
            if label not in FILES:
                discrepancies.append({'routeId': rid, 'issue': 'unknown_source'})
                continue
            is_suwon = label.startswith('수원')
            is_ansan = label.startswith('안산')
            count_key = '운행대수' if is_ansan else '인가대수'
            candidates = []
            requested_name = {'22-3(화성의과대)': '22-3(신경대)'}.get(row['노선'], row['노선'])
            for index, original in enumerate(raw[label], 2):
                source_company = original.get('운행업체') or original.get('업체명')
                start = original.get('기점정류소') if is_suwon else original.get('기점')
                end = original.get('종점정류소') if is_suwon else original.get('종점')
                same = integer(original.get(count_key)) == record['count'] and source_company == row['인가업체'] and start == row['인가기점'] and end == row['인가종점']
                if not is_suwon:
                    same = same and route_name(original.get('노선번호')) == route_name(requested_name)
                if is_suwon:
                    same = same and str(original.get('노선아이디')) == rid and integer(original.get('등록대수')) == record['registeredCount']
                if same:
                    candidates.append((index, original))
            if len(candidates) != 1:
                discrepancies.append({'routeId': rid, 'issue': 'source_row_not_unique', 'candidates': len(candidates)})
            else:
                index, original = candidates[0]
                filename = FILES[label]
                a, b = norm(row['인가기점']), norm(row['인가종점'])
                x, y = norm(gb.get('startStationName')), norm(gb.get('endStationName'))
                both = bool(x and y and ((a == x and b == y) or (a == y and b == x)))
                same_company = bool(gb.get('companyName') and company(gb['companyName']) == company(row['인가업체']))
                status = 'exact_id' if is_suwon else 'exact_route_company_endpoints' if both and same_company else 'candidate_company_mismatch' if both else 'candidate_partial_endpoint' if same_company and (a in (x, y) or b in (x, y)) else 'candidate_endpoint_mismatch' if same_company else 'candidate_unconfirmed'
                record.update(countKind='reported_operating_count' if is_ansan else 'licensed_count', countLabel='공개 운행대수' if is_ansan else '인가대수', sourcePath=(HERE / 'raw' / filename).relative_to(ROOT).as_posix(), sourceSha256=proofs[filename]['sha256'], sourceUrl=proofs[filename].get('page'), rawCsvRow=index, matchStatus=status, matchVerified=status in ['exact_id', 'exact_route_company_endpoints'], reportedZeroUnexplained=record['count'] == 0)
                if not record['matchVerified']:
                    record['warnings'].append('노선 연결 후보입니다. 기종점 또는 업체 불일치가 있어 확정 매칭으로 사용하지 않습니다.')
                if record['reportedZeroUnexplained']:
                    record['warnings'].append('원자료 표기 0의 사유는 미확인입니다. 차량 없음·미운행으로 해석할 수 없습니다.')
                if is_ansan:
                    record['warnings'].append('이 값은 안산시가 공개한 운행대수이며 인가대수가 아닙니다.')
                record['warnings'].append('자료 기준일의 노선현황 참고값입니다. 선택 관측일의 실제 배정·동시 운행 대수를 뜻하지 않습니다.')
        else:
            record['warnings'].append('제공된 공개 자료에서 이 노선의 대수를 확인하지 못했습니다. 0대가 아닙니다.')
        observation = observed_profile['routes'].get(rid)
        for csv_key, value in [('관측평일일수', observation['weekday']['days'] if observation else 0), ('관측평일중앙', observation['weekday']['median'] if observation else None), ('관측평일최대', observation['weekday']['max'] if observation else None), ('관측주말중앙', observation['weekend']['median'] if observation else None)]:
            supplied_value = float(row[csv_key]) if row.get(csv_key, '') != '' else None
            if supplied_value != value:
                discrepancies.append({'routeId': rid, 'issue': 'observed_summary_mismatch', 'field': csv_key})
        expected_grade = 'B' if label.startswith('안산') else 'A' if label else 'C' if observation and observation['weekday']['days'] else 'D'
        expected_final = record['count'] if label else observation['weekday']['median'] if expected_grade == 'C' else None
        actual_final = float(row['대수_최종']) if row.get('대수_최종', '') != '' else None
        if actual_final != expected_final or row.get('근거등급', '')[:1] != expected_grade:
            discrepancies.append({'routeId': rid, 'issue': 'final_count_or_grade_mismatch'})
        own_vehicles = vehicles.get(rid, set())
        sharing = sorted(((len(own_vehicles & other), other_id) for other_id, other in vehicles.items() if other_id != rid and own_vehicles & other), reverse=True)[:4]
        expected_sharing = '; '.join(f'{names.get(other_id, other_id)}({count}/{len(own_vehicles)})' for count, other_id in sharing)
        if integer(row.get('기간고유차량')) != len(own_vehicles) or row.get('차량공유노선', '') != expected_sharing:
            discrepancies.append({'routeId': rid, 'issue': 'period_vehicles_or_sharing_mismatch'})
        record.update(finalCount=actual_final, evidenceGrade=expected_grade, evidenceLabel=row.get('근거등급'), finalCountKind='licensed_count' if expected_grade == 'A' else 'reported_operating_count' if expected_grade == 'B' else 'observed_weekday_median' if expected_grade == 'C' else 'missing', periodUniqueVehicles=len(own_vehicles), sharedRoutes=row.get('차량공유노선', ''), observedPeriodFrom=observation['periodFrom'] if observation else None, observedPeriodTo=observation['periodTo'] if observation else None)
        if record['sharedRoutes']:
            record['warnings'].append('관측 기간에 다른 노선과 같은 차량 ID가 확인됩니다. 노선별 대수를 합산해 보유 차량으로 해석할 수 없습니다.')
        if expected_grade == 'C':
            record['warnings'].append('최종 참고값은 평일의 일별 관측 고유 차량 ID 수 중앙값이며 공식 인가·배정 대수가 아닙니다.')
        records[rid] = record
    if set(records) != set(names):
        discrepancies.append({'issue': 'route_set_mismatch', 'rows': len(records), 'databaseRoutes': len(names)})
    counts = dict(Counter(r['matchStatus'] for r in records.values()))
    grade_counts = dict(Counter(r['evidenceGrade'] for r in records.values()))
    coverage = {'totalRoutes': len(records), 'referenceRows': sum(r['countKind'] is not None for r in records.values()), 'missingRows': sum(r['countKind'] is None for r in records.values()), 'verifiedMatches': sum(r['matchVerified'] for r in records.values()), 'candidateMatches': sum(r['countKind'] is not None and not r['matchVerified'] for r in records.values()), 'evidenceGradeCounts': grade_counts}
    profile = {'kind': 'dated_route_vehicle_reference', 'verified': not discrepancies, 'dataVersion': data_version, 'sourcePath': supplied_path.relative_to(ROOT).as_posix(), 'sourceSha256': hashlib.sha256(supplied_path.read_bytes()).hexdigest(), 'routeCatalogPath': GBIS.relative_to(ROOT).as_posix(), 'routeCatalogSha256': hashlib.sha256(GBIS.read_bytes()).hexdigest(), 'rawSources': source_proofs, 'sourceRows': len(supplied), 'matchStatusCounts': counts, 'reportedZeroRows': sum(r['reportedZeroUnexplained'] for r in records.values()), 'catalogCoverage': coverage, 'routes': records if not discrepancies else {}}
    (HERE / 'verified_profile.json').write_text(json.dumps(profile, ensure_ascii=False, indent=2), encoding='utf-8')
    (HERE / 'verification.json').write_text(json.dumps({k: v for k, v in profile.items() if k != 'routes'} | {'discrepancies': discrepancies}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'verified': profile['verified'], 'rows': len(supplied), 'matchStatusCounts': counts, 'zeroRows': profile['reportedZeroRows'], 'discrepancies': discrepancies, 'H404': records.get('233000378')}, ensure_ascii=False))
    if discrepancies:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
