"""Validate the shipped stop candidate bundles and build a lazy browser index.

This copies independent path capacities. It never adds those capacities or
recalculates the saved joint allocation model. Input code is never executed.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import csv
import hashlib
import io
import json
import math
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
DAYS = ['weekday', 'saturday', 'sunday']
DAY_INDEX = {'평일': 0, '토요일': 1, '일요일': 2}
CONDITION_COLUMNS = ['candidate_status', 'structural_paths', 'assessed_paths',
    'unknown_paths', 'positive_paths', 'priority_paths', 'structural_destinations',
    'positive_destinations', 'priority_destinations', 'structural_routes',
    'positive_routes', 'priority_routes', 'original_risk_score', 'expanded_score',
    'score_basis', 'burden_valid', 'pre_burden_pct', 'grade']
ROUTE_COLUMNS = ['alternative_route', 'alternative_direction',
    'structural_destination_count', 'path_count', 'assessed_paths', 'unknown_paths',
    'positive_paths', 'priority_paths', 'positive_destination_count',
    'priority_destination_count', 'max_single_path_spare_80_ph',
    'max_single_path_spare_90_ph', 'max_single_path_spare_100_ph',
    'min_single_path_spare_90_ph', 'status']
PATH_COLUMNS = ['destination_key', 'destination_name', 'destination_station_id',
    'alternative_route', 'alternative_direction', 'path_id', 'spare_80_ph',
    'spare_90_ph', 'spare_100_ph', 'row_status', 'source_risk_score',
    'alternative_risk_score', 'alternative_max_segment_burden_pct',
    'actual_route_verified']
JOINT_COLUMNS = ['threshold_pct', 'scenario', 'condition_id', 'alternative_route',
    'alternative_direction', 'allocated_ph', 'demand_ph',
    'share_of_condition_target_pct', 'status']
CONDITION_COUNTS = ['structural_paths', 'assessed_paths', 'unknown_paths',
    'positive_paths', 'priority_paths', 'structural_destinations',
    'positive_destinations', 'priority_destinations', 'structural_routes',
    'positive_routes', 'priority_routes']


def require(ok, message):
    if not ok:
        raise ValueError(message)


def number(value):
    if value is None or str(value).strip() == '':
        return None
    result = float(value)
    require(math.isfinite(result), 'Non-finite number')
    return result


def integer(value):
    n = number(value)
    require(n is not None and n.is_integer() and n >= 0, 'Invalid count')
    return int(n)


def boolean(value):
    require(value in ('True', 'False'), 'Invalid boolean')
    return value == 'True'


def condition_key(origin, day, hour):
    parts = origin.split('|')
    require(len(parts) == 4 and all(parts), 'Invalid source_origin_key')
    require(parts[2].isdigit() and int(parts[2]) > 0 and parts[3].isdigit(),
            'Invalid stop occurrence or ARS')
    require(day in DAY_INDEX, 'Unknown day type')
    h = integer(hour)
    require(0 <= h <= 23, 'Candidate hour outside 0..23')
    return '|'.join([origin, str(DAY_INDEX[day]), str(h)])


def csv_rows(archive, name):
    with archive.open(name) as stream:
        yield from csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig', newline=''))


def aggregate():
    return {'paths': 0, 'assessed': 0, 'positive': 0, 'priority': 0,
            'dests': set(), 'positive_dests': set(), 'priority_dests': set(),
            'routes': set(), 'positive_routes': set(), 'priority_routes': set(),
            'maxima': [None, None, None], 'min90': None}


def add(agg, destination, route, spares, priority):
    agg['paths'] += 1
    agg['dests'].add(destination)
    agg['routes'].add(route)
    if spares[1] is not None:
        agg['assessed'] += 1
        for i, value in enumerate(spares):
            require(value is not None and value >= 0, 'Incomplete/negative path capacity')
            agg['maxima'][i] = value if agg['maxima'][i] is None else max(agg['maxima'][i], value)
        agg['min90'] = spares[1] if agg['min90'] is None else min(agg['min90'], spares[1])
    else:
        require(all(v is None for v in spares), 'Partial capacity thresholds')
    if spares[1] is not None and spares[1] > 0:
        agg['positive'] += 1
        agg['positive_dests'].add(destination)
        agg['positive_routes'].add(route)
    if priority:
        require(spares[1] is not None and spares[1] > 0, 'Priority path without positive capacity')
        agg['priority'] += 1
        agg['priority_dests'].add(destination)
        agg['priority_routes'].add(route)


def counts(agg):
    return dict(zip(CONDITION_COUNTS, [agg['paths'], agg['assessed'],
        agg['paths'] - agg['assessed'], agg['positive'], agg['priority'],
        len(agg['dests']), len(agg['positive_dests']), len(agg['priority_dests']),
        len(agg['routes']), len(agg['positive_routes']), len(agg['priority_routes'])]))


def same_number(left, right, label):
    require((left is None and right is None) or
            (left is not None and right is not None and abs(left - right) <= 0.000002),
            'Numeric summary mismatch: ' + label)


def path_identity(key, row):
    return (key, row[0], row[3], row[4], row[5])


def joint_import(data, conditions):
    files = set(data.namelist())
    if not {'06_existing_transfer_and_direct_candidates.csv',
            '07_existing_joint_allocation.csv'}.issubset(files):
        return {}, 0, 0
    condition_ids = {}
    for r in csv_rows(data, '06_existing_transfer_and_direct_candidates.csv'):
        source, day, hour = r['condition_key'].rsplit('|', 2)
        key = condition_key(source, day, hour)
        require(source == r['stop_key'], 'Conflicting joint source condition')
        require(key in conditions, 'Joint source condition is outside stop/hour index')
        cid = integer(r['condition_id'])
        require(cid not in condition_ids or condition_ids[cid] == key,
                'Ambiguous joint condition ID')
        condition_ids[cid] = key
    joint, seen = {}, set()
    for r in csv_rows(data, '07_existing_joint_allocation.csv'):
        cid, threshold = integer(r['condition_id']), integer(r['threshold_pct'])
        require(cid in condition_ids, 'Joint allocation has no exact condition ID')
        require(threshold in (80, 90, 100), 'Unexpected joint threshold')
        key = condition_ids[cid]
        identity = (key, threshold, r['scenario'], r['alternative_route'], r['alternative_direction'])
        require(identity not in seen, 'Duplicate joint allocation')
        seen.add(identity)
        allocated, demand = number(r['allocated_ph']), number(r['demand_ph'])
        share = number(r['share_of_condition_target_pct'])
        require(allocated is not None and demand is not None and share is not None and
                0 <= allocated <= demand + 0.000001001 and demand > 0 and share >= 0,
                'Invalid joint allocation bounds')
        tolerance = 0.00001 + 100 * 0.0000005 / demand + 100 * allocated * 0.0000005 / demand ** 2
        require(share <= 100 + tolerance, 'Joint share exceeds source rounding tolerance')
        require(abs(allocated / demand * 100 - share) <= tolerance,
                'Joint allocation share mismatch')
        value = {**r, 'threshold_pct': threshold, 'condition_id': cid,
            'allocated_ph': allocated, 'demand_ph': demand,
            'share_of_condition_target_pct': share}
        joint.setdefault(key, []).append([value[c] for c in JOINT_COLUMNS])
    return joint, len(seen), len(condition_ids)


def build(data_zip, agent_zip):
    conditions, routes, paths = {}, {}, {}
    by_condition, by_route, seen_paths = {}, {}, set()
    positive90, row_statuses = {}, Counter()
    stats = Counter()
    with ZipFile(data_zip) as data:
        for r in csv_rows(data, '01_stop_destination_candidates.csv'):
            key = condition_key(r['source_origin_key'], r['day_type'], r['hour'])
            origin = r['source_origin_key'].split('|')
            require(origin[:2] == [r['source_route'], r['source_direction']], 'Conflicting source identity')
            require(r['destination_station_id'].isdigit() and len(r['destination_station_id']) == 9,
                    'Destination station ID must have nine digits')
            alternative = (r['alternative_route'], r['alternative_direction'])
            require(all(alternative), 'Missing alternative route or direction')
            spares = [number(r[f'spare_{t}_ph']) for t in (80, 90, 100)]
            require(spares[0] is None or spares[0] <= spares[1] <= spares[2], 'Threshold capacities decrease')
            actual = boolean(r['actual_route_verified'])
            # The shipped bundle does not prove actual journeys even when capacity is modeled.
            require(not actual, 'Unexpected actual journey claim; review the source before importing')
            row = [r['source_destination_key'], r['destination_name'],
                r['destination_station_id'], *alternative, integer(r['path_id']),
                *spares, r['row_status'], number(r['source_risk_score']),
                number(r['alternative_risk_score']), number(r['alternative_max_segment_burden_pct']), actual]
            identity = path_identity(key, row)
            require(identity not in seen_paths, 'Duplicate path condition')
            seen_paths.add(identity)
            priority = r['row_status'] == '우선 검토'
            add(by_condition.setdefault(key, aggregate()), row[0], alternative[0], spares, priority)
            add(by_route.setdefault((key, *alternative), aggregate()), row[0], alternative[0], spares, priority)
            if spares[2] is not None and spares[2] > 0:
                paths.setdefault(key, []).append(row)
            if spares[1] is not None and spares[1] > 0:
                positive90[identity] = row
                stats['positivePaths90'] += 1
            stats['destinationRows'] += 1
            stats['assessedPaths'] += spares[1] is not None
            stats['positivePaths100'] += spares[2] is not None and spares[2] > 0
            row_statuses[r['row_status']] += 1

        seen_routes = set()
        for r in csv_rows(data, '02_stop_route_summary.csv'):
            key = condition_key(r['source_origin_key'], r['day_type'], r['hour'])
            route_key = (key, r['alternative_route'], r['alternative_direction'])
            require(route_key not in seen_routes, 'Duplicate route summary')
            seen_routes.add(route_key)
            require(route_key in by_route, 'Route summary has no candidate paths')
            agg = by_route[route_key]
            expected = {'structural_destination_count': len(agg['dests']),
                'path_count': agg['paths'], 'assessed_paths': agg['assessed'],
                'unknown_paths': agg['paths'] - agg['assessed'],
                'positive_paths': agg['positive'], 'priority_paths': agg['priority'],
                'positive_destination_count': len(agg['positive_dests']),
                'priority_destination_count': len(agg['priority_dests'])}
            for field, value in expected.items():
                require(integer(r[field]) == value, 'Route summary count mismatch: ' + field)
            same_number(number(r['max_single_path_spare_90_ph']), agg['maxima'][1], 'route max90')
            same_number(number(r['min_single_path_spare_90_ph']), agg['min90'], 'route min90')
            value = {**r, **expected, 'max_single_path_spare_80_ph': agg['maxima'][0],
                'max_single_path_spare_90_ph': agg['maxima'][1],
                'max_single_path_spare_100_ph': agg['maxima'][2],
                'min_single_path_spare_90_ph': agg['min90']}
            routes.setdefault(key, []).append([value[c] for c in ROUTE_COLUMNS])
            stats['routeSummaries'] += 1
        require(len(seen_routes) == len(by_route), 'Missing route summaries')

        statuses = Counter()
        for r in csv_rows(data, '03_all_stop_hour_summary.csv'):
            key = condition_key(r['source_origin_key'], r['day_type'], r['hour'])
            require(key not in conditions, 'Duplicate stop/hour summary')
            origin = r['source_origin_key'].split('|')
            require(origin == [r['route'], r['direction'], r['stop_seq'], r['stop_id']], 'Conflicting summary identity')
            expected = counts(by_condition.get(key, aggregate()))
            for field, value in expected.items():
                require(integer(r[field]) == value, 'Condition summary mismatch: ' + key + ' ' + field)
            value = {**r, **expected, 'original_risk_score': number(r['original_risk_score']),
                'expanded_score': number(r['expanded_score']), 'pre_burden_pct': number(r['pre_burden_pct']),
                'burden_valid': boolean(r['burden_valid'])}
            conditions[key] = [value[c] for c in CONDITION_COLUMNS]
            statuses[r['candidate_status']] += 1
            stats['conditions'] += 1
            stats['conditionsWithPositive90'] += expected['positive_paths'] > 0
        require(set(by_condition).issubset(conditions), 'Candidate paths without stop/hour summary')
        joint, joint_rows, joint_condition_ids = joint_import(data, conditions)
        stats['jointAllocationRows'] = joint_rows
        stats['jointSourceConditions'] = joint_condition_ids
        stats['jointAllocationConditions'] = len(joint)
        stats['jointSharesSlightlyOver100'] = sum(r[7] > 100 for rows in joint.values() for r in rows)

    with ZipFile(agent_zip) as agent:
        reference_positive = json.loads(agent.read('04_positive_candidates.json').decode('utf-8-sig'))
        seen_positive = set()
        for old_key, reference_rows in reference_positive.items():
            origin, day, hour = old_key.rsplit('|', 2)
            key = condition_key(origin, day, hour)
            for r in reference_rows:
                row = [r['destination_key'], r['destination_name'], str(r['destination_station_id']),
                    r['route'], r['direction'], r['path_id']]
                identity = path_identity(key, row)
                require(identity not in seen_positive, 'Duplicate positive JSON path')
                seen_positive.add(identity)
                require(identity in positive90, 'Positive JSON path not found in CSV')
                actual = positive90[identity]
                require(actual[1:3] == row[1:3] and actual[9] == r['status'] and
                        actual[13] == r['actual_route_verified'], 'Conflicting positive JSON identity/status')
                for index, field in [(6, 'spare_80_ph'), (7, 'spare_90_ph'), (8, 'spare_100_ph'),
                                     (10, 'source_risk'), (11, 'alternative_risk'), (12, 'max_burden_pct')]:
                    same_number(actual[index], r[field], 'positive JSON ' + field)
        require(seen_positive == set(positive90), 'Positive JSON is incomplete')
        reference_status = json.loads(agent.read('05_stop_hour_status.json').decode('utf-8-sig'))
        require(len(reference_status) == len(conditions), 'Status JSON count mismatch')
        for old_key, r in reference_status.items():
            origin, day, hour = old_key.rsplit('|', 2)
            key = condition_key(origin, day, hour)
            require(key in conditions, 'Unknown status JSON key')
            c = dict(zip(CONDITION_COLUMNS, conditions[key]))
            for field in ['structural_paths', 'assessed_paths', 'unknown_paths', 'positive_paths',
                          'priority_paths', 'positive_routes', 'priority_routes']:
                require(c[field] == r[field], 'Status JSON count mismatch: ' + field)
            require(c['candidate_status'] == r['status'] and c['score_basis'] == r['risk_basis'],
                    'Status JSON state/basis mismatch')
    stats['positiveJsonRowsVerified'] = len(seen_positive)
    stats['statusJsonConditionsVerified'] = len(reference_status)
    stats['duplicateConditions'] = 0
    stats['duplicatePaths'] = 0
    sources = [{'path': str(p.relative_to(ROOT)) if p.is_relative_to(ROOT) else str(p),
                'bytes': p.stat().st_size, 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
               for p in [data_zip, agent_zip]]
    return {'schemaVersion': 1, 'days': DAYS,
        'meta': {'builtAt': datetime.now(timezone.utc).isoformat(), 'sources': sources,
            'counts': dict(stats), 'conditionStatuses': dict(statuses), 'pathStatuses': dict(row_statuses),
            'kind': 'independent_path_capacity', 'actualRouteVerified': False,
            'notes': ['확장 참고 자료입니다. 기존 위험점수·정책 공동 배정 결과를 덮어쓰지 않습니다.',
                '여력은 목적지별 단일 경로의 추가 명/h입니다. 서로 다른 경로·목적지·조건의 여력을 합산하지 않습니다.',
                '같은 시간대 과거 승하차·공개 배차·차량당 45석 가정이며 실제 잔여석·탑승 성공률이 아닙니다.',
                'positivePaths에는 100% 기준 양수 경로도 포함합니다. 표시 기준의 spare 값을 확인하세요.',
                '실제 운행·소요시간·탑승 여부는 미검증입니다. 목적지 미지정 결과는 기관용 후보 탐색입니다.',
                'original_risk_score와 expanded_score를 구분합니다. 확장 점수는 기존 검증대상 점수가 아닙니다.',
                '빈 값은 미판정이며 0이 아닙니다. 후보 없음·전체 미판정·확인된 여력 0을 구분합니다.',
                'jointAllocations는 기존 저장 공동 모형의 조건별 노선 배정입니다. 개별 경로 여력과 더하지 않습니다.',
                'share_of_condition_target_pct는 해당 조건 목표수요 대비 노선별 배정비율이며 실제 달성률이나 전체 수용률이 아닙니다.',
                '공동 장부의 소수 6자리 배정량·수요 저장 오차로 배정비율이 100%를 극소량 넘는 원값은 보존하고 반올림 오차 범위를 검증합니다.']},
        'conditionColumns': CONDITION_COLUMNS, 'conditions': conditions,
        'routeColumns': ROUTE_COLUMNS, 'routes': routes,
        'pathColumns': PATH_COLUMNS, 'positivePaths': paths,
        'jointColumns': JOINT_COLUMNS, 'jointAllocations': joint}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-zip', type=Path, default=ROOT / 'teams/MANSE_Stop_Data.zip')
    parser.add_argument('--agent-zip', type=Path, default=ROOT / 'teams/MANSE_Stop_Agent.zip')
    parser.add_argument('--output', type=Path, default=ROOT / 'vulnerability_map/output/stop_alternatives.js')
    args = parser.parse_args()
    result = build(args.data_zip.resolve(), args.agent_zip.resolve())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text('// Generated by data/team_manse_20261205/build_stop_alternatives.py\n'
        'window.MANSE_STOP_ALTERNATIVES = ' + json.dumps(result, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + ';\n', encoding='utf-8')
    report = args.output.with_suffix('.validation.json')
    report.write_text(json.dumps(result['meta'], ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'output': str(args.output), 'bytes': args.output.stat().st_size,
                      **result['meta']['counts'], 'statuses': result['meta']['conditionStatuses']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
