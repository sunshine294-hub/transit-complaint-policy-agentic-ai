"""Read-only audit of the supplied metro alternative summary; stdlib only."""
from pathlib import Path
from decimal import Decimal
import csv
import hashlib
import json
from collections import Counter, defaultdict

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / 'teams/광역버스 대체노선 및 수용가능여부.csv'
BASE = ROOT / 'teams/MANSE_20261205_팀원공유/02_분석결과/MANSE_12노선_정류장별_좌석공급부담_분석.csv'
REGISTRY = ROOT / 'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'
D = Decimal


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.reader(f)
        return next(reader), list(reader)


def audit():
    cols, rows = read(SOURCE)
    base_cols, base = read(BASE)
    failures = defaultdict(list)
    checked = Counter()
    rounding = Counter()

    def compare(name, key, actual, expected, tolerance=D('0.000002')):
        checked[name] += 1
        delta = abs(D(actual) - D(expected))
        if delta > tolerance:
            failures[name].append({'condition_id': key, 'actual': str(actual), 'expected': str(expected), 'difference': str(delta)})
        elif delta:
            rounding[name] += 1

    def boolean(name, key, actual, expected):
        checked[name] += 1
        if actual != expected:
            failures[name].append({'condition_id': key, 'actual': actual, 'expected': expected})

    with REGISTRY.open(encoding='utf-8-sig', newline='') as f:
        registry_rows = list(csv.DictReader(f))
    registry = defaultdict(list)
    for row in registry_rows:
        if row['mobileNo'].strip():
            registry[row['mobileNo'].strip().zfill(5)].append(row)
    registry_missing, registry_ambiguous, coord_mismatch = [], [], []
    matched_rows = existing_coords_matched = recoverable_coords = 0
    input_numbers = {r[1].zfill(5) for r in rows}
    for r in rows:
        hits = registry.get(r[1].zfill(5), [])
        identity = {'condition_id': r[0], 'stop_id': r[1], 'route': r[2], 'direction': r[3], 'day_type': r[4], 'hour': r[5]}
        if not hits:
            registry_missing.append(identity)
            continue
        candidates = {(h['stationId'], D(h['x']), D(h['y'])) for h in hits}
        if len(candidates) != 1:
            registry_ambiguous.append({**identity, 'distinct_station_coordinates': len(candidates)})
            continue
        matched_rows += 1
        station_id, x, y = next(iter(candidates))
        if r[6] and r[7]:
            existing_coords_matched += 1
            if abs(D(r[6]) - x) > D('.0000001') or abs(D(r[7]) - y) > D('.0000001'):
                coord_mismatch.append(identity)
        else:
            recoverable_coords += 1
    boolean('registry_coordinate_conflicts', 'all', len(coord_mismatch), 0)
    boolean('registry_identity_ambiguities', 'all', len(registry_ambiguous), 0)

    keys = [tuple(r[i] for i in [1, 2, 3, 4, 5]) for r in rows]
    boolean('unique_condition_keys', 'all', len(set(keys)), len(rows))
    boolean('unique_condition_ids', 'all', len({r[0] for r in rows}), len(rows))
    base_index = {tuple(r[i] for i in [5, 0, 1, 2, 3]): r for r in base}
    boolean('unique_base_keys', 'all', len(base_index), len(base))
    selected = [r for r in base if r[22] == 'True' and D(r[19]) >= 80 and D(r[8]) >= 1 and r[0] != '8471']
    selected_keys = {tuple(r[i] for i in [5, 0, 1, 2, 3]) for r in selected}
    boolean('source_selection_exact_match', 'all', set(keys) == selected_keys, True)

    for r in rows:
        key = r[0]
        n = lambda i: D(r[i])
        for a, b in [(0, 12), (1, 15), (2, 13), (3, 14), (4, 17), (5, 18)]:
            boolean('duplicate_identity_columns', key, r[a], r[b])
        compare('verified_od_is_capacity_checked_destination_share', key, n(11), n(35) / n(19) * 100, D('0.000051'))
        compare('structural_destination_count_share', key, n(26), n(20) / n(19) * 100, D('0.000051'))
        compare('direct_destination_count_share', key, n(27), n(21) / n(19) * 100, D('0.000051'))
        compare('representative_weight_duplicate', key, n(22), n(34), D('0.000051'))
        boolean('alternative_exists_mapping', key, r[9] == '1', n(20) > 0)
        expected_alt = '분석망 내 후보 미확인' if n(20) == 0 else ('전체 목적지 후보' if n(20) == n(19) else '일부 목적지 후보')
        boolean('alternative_status_mapping', key, r[10], expected_alt)
        for i in [11, 22, 23, 24, 26, 27, 28, 34, 38, 42, 46, 50, 54, 58, 65, 71]:
            boolean('percentage_bounds', key + ':' + str(i), 0 <= n(i) <= 100, True)
        for start, fraction in [(36, D('.25')), (40, D('.5')), (44, D(1)), (48, D('.25')), (52, D('.5')), (56, D(1))]:
            demand, allocated, rate = n(start), n(start + 1), n(start + 2)
            compare('scenario_demand', key + ':' + str(start), demand, n(33) * n(34) / 100 * fraction)
            # A rate uses six-decimal rounded numerator and denominator. Propagate
            # their half-unit error, rather than imposing an arbitrary flat limit.
            rate_tol = D('0.00000051') + 100 * D('0.0000005') / demand + 100 * allocated * D('0.0000005') / (demand * demand)
            compare('scenario_rate', key + ':' + str(start), rate, allocated / demand * 100, rate_tol)
            boolean('scenario_allocation_bounds', key + ':' + str(start), D(0) <= allocated <= demand + D('.000001'), True)
            boolean('scenario_full_flag', key + ':' + str(start), r[start + 3] == 'True', demand > 0 and allocated >= demand - D('.000001'))
        for start, scenario in [(61, 44), (67, 56)]:
            for a, b in [(start + 2, scenario + 1), (start + 3, scenario), (start + 4, scenario + 2)]:
                compare('english_scenario_duplicate', key + ':' + str(a), n(a), n(b))
            compare('unallocated_demand', key + ':' + str(start), n(start + 5), max(D(0), n(start + 3) - n(start + 2)))
            expected_positive = '' if n(35) == 0 else ('1' if n(start + 2) > 0 else '0')
            boolean('positive_flag_mapping', key + ':' + str(start), r[start + 1], expected_positive)
            expected_status = ('후보 미확인' if n(20) == 0 else '직결 자료 미검증') if n(35) == 0 else ('전량 수용' if r[scenario + 3] == 'True' else ('일부 수용' if n(start + 2) > 0 else '검증 직결 여력 0'))
            boolean('capacity_status_mapping', key + ':' + str(start), r[start], expected_status)
        for a, b in [(49, 37), (53, 41), (57, 45)]:
            boolean('capacity_threshold_monotonic', key + ':' + str(a), n(a) >= n(b) - D('.000001'), True)
        for a, b in [(37, 41), (41, 45), (49, 53), (53, 57)]:
            boolean('conversion_allocation_monotonic', key + ':' + str(a), n(a) <= n(b) + D('.000001'), True)
        original = base_index.get(tuple(r[i] for i in [1, 2, 3, 4, 5]))
        boolean('source_row_exists', key, original is not None, True)
        if original:
            compare('source_boarding_count', key, n(33), D(original[8]), D('.000051'))

    for r in base:
        supply, headway, seats = D(r[18]), D(r[16]), D(r[17])
        compare('base_assumed_supply', ':'.join(r[:4] + [r[5]]), supply, 60 / headway * seats, D('.000051'))
        # Base ratios are rounded to two decimals; source flows/supply to four.
        # Allow 0.005 percentage point plus propagated displayed-input rounding.
        for a, b in [(19, 11), (20, 12)]:
            flow = max(D(0), D(r[b]))
            tol = D('.00501') + 100 * D('.00005') / supply + 100 * flow * D('.00005') / (supply * supply)
            compare('base_burden_ratio', ':'.join(r[:4] + [r[5], str(a)]), D(r[a]), flow / supply * 100, tol)

    counts = lambda i: dict(Counter(r[i] for r in rows))
    return {
        'input': {'path': str(SOURCE.relative_to(ROOT)), 'sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(), 'rows': len(rows), 'columns': len(cols)},
        'crosscheck_source': {'path': str(BASE.relative_to(ROOT)), 'sha256': hashlib.sha256(BASE.read_bytes()).hexdigest(), 'rows': len(base), 'selected_rows': len(selected)},
        'registry_crosscheck': {'path': str(REGISTRY.relative_to(ROOT)), 'sha256': hashlib.sha256(REGISTRY.read_bytes()).hexdigest(), 'registry_rows': len(registry_rows), 'join': 'zero-padded five-digit stop_id = mobileNo; deduplicate stationId/x/y across route occurrences', 'input_unique_mobile_numbers': len(input_numbers), 'matched_unique_mobile_numbers': sum(bool(registry.get(n)) for n in input_numbers), 'matched_condition_rows': matched_rows, 'ambiguous_rows': registry_ambiguous, 'existing_coordinate_rows_compared': existing_coords_matched, 'coordinate_tolerance_degrees': '0.0000001', 'coordinate_mismatches': coord_mismatch, 'missing_coordinate_rows_recoverable': recoverable_coords, 'unmatched_condition_rows': registry_missing, 'unmatched_unique_mobile_numbers': len({r['stop_id'] for r in registry_missing}), 'direction_validation': 'not established by mobileNo coordinate join; route order and direction require separate validation'},
        'tolerances': {'six_decimal_arithmetic': '0.000002', 'four_decimal_percentages': '0.000051', 'scenario_rates': 'propagated half-unit rounding of six-decimal displayed values', 'base_rates': '0.00501 plus propagated four-decimal input rounding; negatives floored to zero'},
        'checks_executed': dict(checked), 'rounding_only_differences': dict(rounding), 'failures': dict(failures),
        'passed': not failures,
        'summary': {'routes': counts(2), 'alternative_status': counts(10), 'capacity_90_status': counts(61), 'capacity_100_status': counts(67), 'coordinate_status': counts(8), 'capacity_checked_conditions': sum(D(r[35]) > 0 for r in rows), 'capacity_unchecked_conditions': sum(D(r[35]) == 0 for r in rows), 'actual_journey_validation_count_total': sum(int(r[30]) for r in rows), 'actual_journey_probability_blank': sum(not r[29] for r in rows), 'positive_allocated_90': sum(D(r[45]) > 0 for r in rows), 'positive_allocated_100': sum(D(r[57]) > 0 for r in rows), 'positive_linear_scaling_conditions_90': sum(D(r[45]) > 0 and abs(D(r[37])-D(r[45])*D('.25')) <= D('.000001') and abs(D(r[41])-D(r[45])*D('.5')) <= D('.000001') for r in rows), 'positive_linear_scaling_conditions_100': sum(D(r[57]) > 0 and abs(D(r[49])-D(r[57])*D('.25')) <= D('.000001') and abs(D(r[53])-D(r[57])*D('.5')) <= D('.000001') for r in rows)},
        'interpretation_limits': [
            'verified_od_pct equals capacity-checked representative destinations / representative destinations; it is not verified actual OD.',
            '200 unchecked conditions contain zero allocation scenarios; retain unchecked status and null positive flags, rather than interpreting zero as proven impossibility.',
            'Destination weights, actual route paths, segment capacity allocation and travel feasibility cannot be independently reconstructed from the summary; detailed candidate/segment allocation inputs and generator are absent.',
            'Allocation linearity across conversion scenarios is a diagnostic only. Without segment ledgers and the generator, residual-capacity reuse, optimal allocation and separate reoptimization for every scenario cannot be certified.',
            'Each condition is independent. Do not sum allocated demand across conditions as network capacity or unique passengers; shared route/segment resources may overlap.',
            '25/50/100 conversion and 90/100 supply thresholds are scenarios; do not add them together.',
            '2025-12 ridership plus 2026 published headway and 45 assumed seats is not observed current vehicle occupancy, boarding denial or boarding probability.',
        ],
    }


if __name__ == '__main__':
    result = audit()
    output = Path(__file__).with_name('audit.json')
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'passed': result['passed'], 'rows': result['input']['rows'], 'checks': sum(result['checks_executed'].values()), 'failure_counts': {k: len(v) for k, v in result['failures'].items()}, 'output': str(output)}, ensure_ascii=True))
    raise SystemExit(0 if result['passed'] else 1)
