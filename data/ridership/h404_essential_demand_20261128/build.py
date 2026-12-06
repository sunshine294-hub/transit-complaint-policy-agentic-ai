"""Build H404 demand evidence with explicit novelty, date basis and unknowns."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from bs4 import BeautifulSoup

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
DATA = ROOT / 'data'
REGISTRY = DATA / 'followup/service/manse_route_registry_20261125/manse_route_stations.csv'
OPERATIONS = DATA / 'followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv'
BASELINES = [DATA / 'ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv',
             DATA / 'extra_transit/stcis_h404_stop_hourly_onboard_2026-10-23_to_25.csv',
             DATA / 'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_20261031_20261107.csv',
             DATA / 'followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_by_stop_hour_20261114_21.csv']
NO_DATA = '\uc870\ud68c\ub41c \uc870\uac74\uc5d0 \ub370\uc774\ud130\uac00 \uc5c6\uc2b5\ub2c8\ub2e4'


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def write(name, rows):
    assert rows
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def baseline_cells():
    values = {}
    for path in BASELINES:
        for row in read(path):
            hour = row.get('hour_start_kst', row.get('hour', ''))
            sequence = int(row['stcis_stop_sequence']) if 'stcis_stop_sequence' in row else int(row['gbis_stop_sequence']) - 1
            key = row['service_date'], sequence, hour
            value = int(row['onboard_reported_people'])
            assert key not in values or values[key] == value
            values[key] = value
    return values


def main():
    registry = {int(row['stationSeq']): row for row in read(REGISTRY) if row['route_id'] == '233000378'}
    assert set(registry) == set(range(1, 125))
    baseline = baseline_cells()
    coverage = [json.loads(line) for line in (OUT / 'verified_form_request_log.jsonl').open(encoding='utf-8')]
    control = json.loads((OUT / 'legacy_positive_control.json').read_text(encoding='utf-8'))
    coverage.append(control)
    days = {row['service_date_requested']: row for row in coverage}
    hours = [f'{hour:02d}' for hour in (*range(4, 24), *range(4))]
    rows, query_rows, sources = [], [], []
    for day, query in sorted(days.items()):
        source = OUT / query['source_file']
        assert sha(source) == query['sanitized_sha256']
        sources.append(source)
        soup = BeautifulSoup(source.read_bytes(), 'html.parser')
        if query['status'] == 'no_data_returned':
            assert NO_DATA in soup.get_text(' ', strip=True)
            assert not soup.select('#table_div tr#firstTr td')
            query_rows.append(dict(service_date_requested=day, status='no_data_returned', reported_cells=0,
                                   novelty='no_passenger_values_returned', date_basis='request_date_only', source=source.name))
            continue
        assert query['status'] == 'published'
        header = [node.get_text(strip=True) for node in soup.select('#divHeader .tableHeader')]
        assert header == hours
        metadata = [list(node.stripped_strings) for node in soup.select('#firstcol tr')]
        cells = [[node.get_text(strip=True).replace(',', '') for node in line.select('td')]
                 for line in soup.select('#table_div tr#firstTr')]
        assert len(metadata) == len(cells) == 124 and metadata[0][0] == 'H404'
        novelty_counts = Counter()
        for zero_seq, (names, numbers) in enumerate(zip(metadata, cells)):
            assert names[-2] == str(zero_seq) and len(numbers) == 24
            gbis_seq = zero_seq + 1
            catalog = registry[gbis_seq]
            name_status = 'exact' if names[-1] == catalog['stationName'] else 'nonboarding_suffix_difference' if gbis_seq == 63 and names[-1].split('(')[0] == catalog['stationName'].split('(')[0] else 'mismatch'
            assert name_status != 'mismatch'
            for hour, number in zip(hours, numbers):
                assert number.isdecimal()
                value = int(number)
                key = day, zero_seq, hour
                novelty = 'new_date_stop_hour_cell' if key not in baseline else 'existing_cell_revalidated'
                if key in baseline:
                    assert value == baseline[key], ('baseline_changed', key)
                novelty_counts[novelty] += 1
                rows.append(dict(service_date_requested=day, weekday=datetime.fromisoformat(day).strftime('%A'),
                                 date_basis='requested_date_not_repeated_in_result_header',
                                 stcis_route_id='41111014', gbis_route_id='233000378', route_name='H404',
                                 stcis_stop_sequence=zero_seq, gbis_stop_sequence=gbis_seq,
                                 gbis_station_id=catalog['stationId'], stcis_stop_name=names[-1],
                                 gbis_station_name=catalog['stationName'], name_match_status=name_status,
                                 catalog_nonboarding_flag=catalog['explicit_nonboarding_label'],
                                 provider_name_nonboarding_flag=int(any(term in names[-1] for term in ('\ubbf8\uc815\ucc28', '\uacbd\uc720'))),
                                 direction_derived='toward_suwon' if gbis_seq < 61 else 'turnaround_terminal' if gbis_seq == 61 else 'toward_bio_valley',
                                 direction_basis='GBIS_catalog_turn_sequence_61_not_provider_trip_key',
                                 hour_start_kst=hour, onboard_reported_people=value,
                                 metric_scope='route_stop_hour_aggregate_formula_unverified',
                                 boardings='', alightings='', vehicle_or_trip_id='', novelty=novelty,
                                 source_file=source.name, source_sha256=query['sanitized_sha256']))
        query_rows.append(dict(service_date_requested=day, status='published', reported_cells=2976,
                               novelty='new_date' if novelty_counts['new_date_stop_hour_cell'] else 'existing_date_revalidated',
                               date_basis='request_date_only', source=source.name))
    write('query_coverage.csv', query_rows)
    write('h404_stop_hour_onboard_20261114_to_17.csv', rows)
    new = [row for row in rows if row['novelty'] == 'new_date_stop_hour_cell']
    write('new_h404_stop_hour_onboard_20261115_to_17.csv', new)
    # Compare matching requested day/point/hour only. Do not infer boardings from adjacent loads.
    observations = defaultdict(list)
    for event in read(OPERATIONS):
        observations[(event['service_date'], int(event['staOrder']))].append(event)
    comparisons = []
    for row in rows:
        day, seq, hour = row['service_date_requested'], row['gbis_stop_sequence'], int(row['hour_start_kst'])
        events = observations.get((day, seq), [])
        aligned = hour >= 4
        times = [(event.get('arrivalDate') or event.get('depatureDate') or event.get('RArrivalDate') or '') for event in events]
        eligible = [time for time in times if time and time[:10] == day and int(time[11:13]) == hour]
        comparisons.append(dict(service_date_requested=day, gbis_stop_sequence=seq, gbis_station_id=row['gbis_station_id'],
                                hour_start_kst=row['hour_start_kst'], direction_derived=row['direction_derived'],
                                onboard_reported_people=row['onboard_reported_people'],
                                gbis_event_rows_same_clock_hour=len(eligible) if events and aligned else '',
                                gbis_point_day_event_rows=len(events) if events else '',
                                comparison_status='same_requested_date_and_point_descriptive_only' if events and aligned else '00_03_service_day_alignment_unverified' if not aligned else 'no_GBIS_point_day_events_available',
                                actual_trip_passengers='', actual_boardings='', actual_alightings='',
                                demand_source=row['source_file'], operations_source=OPERATIONS.relative_to(ROOT).as_posix()))
    write('same_date_demand_service_context.csv', comparisons)
    # HTTP200 error pages are kept as failed request evidence and never accepted as no-data.
    invalid = []
    for path in sorted(OUT.glob('stcis_IC*.source.*')):
        if 'metadata' not in path.name and '_H404_' not in path.name:
            continue
        text = path.read_text(encoding='utf-8')
        if len(path.read_bytes()) == 1313:
            invalid.append(dict(source_file=path.name, http_status=200, status='invalid_error_page_not_no_data',
                                bytes=path.stat().st_size, accepted_passenger_cells=0))
    if invalid:
        write('excluded_error_responses.csv', invalid)
    inputs = BASELINES + [REGISTRY, OPERATIONS] + sources + [OUT / 'stcis_IC0303_metadata.source.json']
    manifest = [dict(path=path.relative_to(ROOT).as_posix(), bytes=path.stat().st_size, sha256=sha(path)) for path in inputs]
    (OUT / 'source_manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    summary = dict(status='PASS', new_stop_hour_values=len(new), new_dates=sorted({row['service_date_requested'] for row in new}),
                   revalidated_existing_values=len(rows)-len(new), total_exported_values=len(rows),
                   stops_per_date=124, hours_per_date=24, no_data_dates=[q['service_date_requested'] for q in query_rows if q['status']=='no_data_returned'],
                   invalid_error_pages_excluded=len(invalid), source_name_suffix_discrepancy_sequence=63,
                   same_date_service_context_rows=sum(row['comparison_status']=='same_requested_date_and_point_descriptive_only' for row in comparisons),
                   exact_formula_verified=False, trip_level_boardings_acquired=0, route_specific_stop_boardings_acquired=0,
                   independence_note='onboard aggregate is not individual trips, boardings, alightings, queue or unique passengers')
    (OUT / 'verification.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
