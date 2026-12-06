"""Verify equal GBIS query scope across the Saturday, Sunday and Tuesday captures."""

import csv
import json
from collections import Counter

from collect_slices import HERE, MOBILE_STOPS, candidates


DATES = ('2026-11-21', '2026-11-22', '2026-11-24')
SCOPES = ('district', 'mobile_delta')


def coverage_by_date():
    by_date = {day: {} for day in DATES}
    expected_all = set()
    for scope in SCOPES:
        expected = {key for key, _ in candidates(scope)}
        assert not expected_all & expected, scope
        expected_all.update(expected)
        for label, days in ((f'{DATES[0]}_to_{DATES[1]}', DATES[:2]), (DATES[2], DATES[2:])):
            path = HERE / f'gbis_{scope}_{label}_coverage.csv'
            seen = {day: set() for day in days}
            with path.open(encoding='utf-8-sig', newline='') as stream:
                for row in csv.DictReader(stream):
                    day = row['service_date']
                    key = row['route_id'], row['station_id'], row['stop_sequence']
                    assert key not in by_date[day], (path, day, key)
                    by_date[day][key] = row
                    seen[day].add(key)
            for day in days:
                assert seen[day] == expected, (path, day, len(seen[day]), len(expected))
    with MOBILE_STOPS.open(encoding='utf-8-sig', newline='') as stream:
        mobile_scope = {(row['route_id'], row['stationId'], row['stationSeq'])
                        for row in csv.DictReader(stream) if row['mansegu_candidate_stop'] == '1'}
    assert expected_all == mobile_scope, (len(expected_all), len(mobile_scope))
    return by_date, expected_all


def main():
    by_date, scope = coverage_by_date()
    routes = {key[0] for key in scope}
    stations = {key[1] for key in scope}
    common = set(scope)
    report = {'scope': {'route_station_sequences': len(scope), 'route_ids': len(routes),
                        'station_ids_including_pass_through': len(stations)}, 'dates': {}}
    for day, rows in by_date.items():
        returned = {key for key, row in rows.items() if row['status'] == 'events_returned'}
        returned_routes = {key[0] for key in returned}
        status = Counter(row['status'] for row in rows.values())
        common.intersection_update(returned)
        report['dates'][day] = {
            'query_status': dict(status),
            'routes_with_returned_events': len(returned_routes),
            'routes_without_returned_events': sorted(routes - returned_routes),
            'record_counts': {field: sum(int(row[field]) for row in rows.values())
                              for field in ('event_count', 'arrival_count', 'departure_count')},
        }
    report['sequences_returning_events_on_all_dates'] = len(common)
    report['event_rows_on_those_sequences'] = {
        day: sum(int(rows[key]['event_count']) for key in common) for day, rows in by_date.items()
    }
    output = HERE / 'gbis_comparable_service_dates_20261121_22_24.json'
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(output.read_text(encoding='utf-8'), end='')


if __name__ == '__main__':
    main()
