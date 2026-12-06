"""Summarize observed GBIS departure gaps and audit links to archived KTDB GTFS."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from itertools import pairwise
from pathlib import Path


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
SERVICE = DATA / 'followup' / 'service'
H404 = DATA / 'transit' / 'schedules'
SAMPLE_ARCHIVE = SERVICE / 'gbis_route_sample_20261121_22_24.jsonl'
H404_ARCHIVE = H404 / 'gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.jsonl'
GTFS_EVENTS = SERVICE / 'ktdb_manse_departures_202503_weekday.csv'
GTFS_STATIONS = SERVICE / 'ktdb_manse_gbis_stop_coverage.csv'
H404_ID = '233000378'
TIME_FIELDS = ('arrivalDate', 'depatureDate')
STATUS_FIELDS = ('queried_route_sample', 'queried_h404_all_sequences')
KEYS = ('route_id', 'route_name', 'station_id', 'station_name', 'stop_sequence')


def json_lines(path):
    with path.open(encoding='utf-8') as handle:
        yield from (json.loads(line) for line in handle)


def csv_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as handle:
        yield from csv.DictReader(handle)


def write_csv(name, rows):
    if not rows:
        raise ValueError(f'No records for {name}')
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


def source_records():
    records = {}
    full = 0
    duplicates = 0
    for row in json_lines(SAMPLE_ARCHIVE):
        key = row['service_date'], row['route_id'], row['station_id'], row['stop_sequence']
        assert key not in records
        records[key] = dict({field: row[field] for field in KEYS}, route_sample=True, all_h404=False,
                            https=row['http_status'], result=row['result_code'], error=row.get('error'),
                            events=row.get('events') or [])
    for row in json_lines(H404_ARCHIVE):
        full += 1
        key = row['service_date'], H404_ID, row['station_id'], row['stop_sequence']
        response = row['payload']['response']
        assert row['http_status'] == 200 and response['msgHeader']['resultCode'] == 0
        events = (response.get('msgBody') or {}).get('pastArrivalList') or []
        if isinstance(events, dict):
            events = [events]
        assert isinstance(events, list)
        for event in events:
            assert (str(event['routeId']), str(event['stationId']), int(event['staOrder'])) == key[1:]
        if key in records:
            duplicates += 1
            assert records[key]['route_sample'] and not records[key]['all_h404']
            fields = (*TIME_FIELDS, 'infotm', 'routeSeq', 'runSeq')
            original = Counter(tuple(event.get(field) for field in fields) for event in records[key]['events'])
            archive = Counter(tuple(event.get(field) for field in fields) for event in events)
            assert original == archive
        records[key] = dict(route_id=H404_ID, route_name='H404', station_id=row['station_id'],
                            station_name=row['station_name'], stop_sequence=row['stop_sequence'],
                            route_sample=key in records, all_h404=True, https=200, result=0, error=None,
                            events=events)
    return records, full, duplicates


def service_minute(timestamp, day):
    assert timestamp.second == 0 and timestamp.microsecond == 0
    minute = int((timestamp - datetime.fromisoformat(day)).total_seconds() // 60)
    assert 0 <= minute < 48 * 60
    return minute


def observed_times(record, day, field):
    timestamps = sorted(datetime.fromisoformat(value) for event in record['events'] if (value := event.get(field)))
    counts_by_hour = Counter(service_minute(timestamp, day) // 60 for timestamp in timestamps)
    return timestamps, counts_by_hour


def status(record, departures):
    if record['result'] == 4:
        return 'no_results_in_source'
    if record['https'] != 200 or record['result'] != 0 or record['error']:
        return 'query_unsuccessful'
    if not record['events']:
        return 'no_events_in_source'
    if record['route_id'] == H404_ID and record['stop_sequence'] == 63:
        return 'h404_pass_through_sequence'
    if not departures:
        return 'departure_time_missing'
    if len(departures) < 2:
        return 'one_departure_record'
    return 'departure_interval_available'


def clock(value):
    return value.isoformat(sep=' ', timespec='minutes')


def hourly_status(record_status, departures, hour, first, last):
    if record_status not in ('one_departure_record', 'departure_interval_available'):
        return record_status
    if departures:
        return 'departure_recorded'
    if (hour + 1) * 60 <= first:
        return 'before_first_departure_record'
    if hour * 60 > last:
        return 'after_last_departure_record'
    return 'hour_between_departure_records'


def gap_tables(records):
    summaries, intervals, hours = [], [], []
    events_by_day = []
    last_hour = 23
    for key, record in sorted(records.items()):
        day = key[0]
        assert all(str(event['infotm']) == day.replace('-', '') for event in record['events'])
        arrivals, arrivals_by_hour = observed_times(record, day, 'arrivalDate')
        departures, departures_by_hour = observed_times(record, day, 'depatureDate')
        last_hour = max([last_hour, *arrivals_by_hour, *departures_by_hour])
        record_status = status(record, departures)
        info = dict(service_date=day, **{field: record[field] for field in KEYS},
                    queried_route_sample=int(record['route_sample']), queried_h404_all_sequences=int(record['all_h404']))
        lengths = []
        if record_status == 'departure_interval_available':
            for start, end in pairwise(departures):
                gap_minutes = int((end - start).total_seconds() / 60)
                lengths.append(gap_minutes)
                intervals.append(dict(info, gap_start_kst=clock(start), gap_end_kst=clock(end),
                                      gap_start_service_hour=service_minute(start, day) // 60,
                                      gap_minutes=gap_minutes))
        events = bool(record['events'])
        summaries.append(dict(info, query_status=record_status, source_event_count=len(record['events']) if events else '',
                              first_departure_record_kst=clock(departures[0]) if departures else '',
                              last_departure_record_kst=clock(departures[-1]) if departures else '',
                              arrival_records=len(arrivals) if events else '',
                              departure_records=len(departures) if events else '',
                              intervals=len(lengths) if lengths else '',
                              intervals_ge_30=sum(value >= 30 for value in lengths) if lengths else '',
                              intervals_ge_60=sum(value >= 60 for value in lengths) if lengths else '',
                              longest_interval_minutes=max(lengths) if lengths else ''))
        first, last = (service_minute(departures[0], day), service_minute(departures[-1], day)) if departures else (0, 0)
        events_by_day.append((info, record_status, events, first, last, arrivals_by_hour, departures_by_hour))
    for info, status_name, events, first, last, arrivals, departures in events_by_day:
        for hour in range(last_hour + 1):
            hours.append(dict(info, service_hour=hour, hourly_status=hourly_status(status_name, departures[hour], hour, first, last),
                              arrival_records=arrivals[hour] if events else '',
                              departure_records=departures[hour] if events else ''))
    assert len(intervals) == sum(row['intervals'] or 0 for row in summaries)
    assert sum(row['arrival_records'] or 0 for row in hours) == sum(row['arrival_records'] or 0 for row in summaries)
    assert sum(row['departure_records'] or 0 for row in hours) == sum(row['departure_records'] or 0 for row in summaries)
    return summaries, intervals, hours


def audit_gtfs(records):
    station_links = {row['gbis_station_id']: row for row in csv_rows(GTFS_STATIONS)}
    gtfs_sequences = defaultdict(Counter)
    gtfs_station_prefix, gtfs_route_prefix = 'BS_TAGO_GGB', 'BR_TAGO_GGB'
    for row in csv_rows(GTFS_EVENTS):
        if row['gtfs_stop_id'].startswith(gtfs_station_prefix) and row['gtfs_route_id'].startswith(gtfs_route_prefix):
            stop = row['gtfs_stop_id'].removeprefix(gtfs_station_prefix)
            route = row['gtfs_route_id'].removeprefix(gtfs_route_prefix)
            gtfs_sequences[route, stop][int(row['stop_sequence'])] += 1
    station_pairs = {}
    for record in records.values():
        key = record['route_id'], record['station_id'], record['stop_sequence']
        if key not in station_pairs:
            station_pairs[key] = dict({field: record[field] for field in KEYS},
                                      queried_route_sample=0, queried_h404_all_sequences=0)
        station_pairs[key]['queried_route_sample'] |= int(record['route_sample'])
        station_pairs[key]['queried_h404_all_sequences'] |= int(record['all_h404'])
    rows = []
    for (route, stop, order), info in sorted(station_pairs.items()):
        station = station_links.get(stop, {})
        sequences = gtfs_sequences.get((route, stop), {})
        if not station:
            match = 'outside_district_station_register_scope'
        elif not station['gtfs_stop_id']:
            match = 'current_station_unmatched_to_2025_feed'
        elif not sequences:
            match = 'historical_station_matched_without_same_route'
        elif order not in sequences:
            match = 'historical_route_station_matched_sequence_differs'
        else:
            match = 'historical_route_station_sequence_matched'
        rows.append(dict(info, town_name=station.get('town_name', ''), historical_station_id=station.get('gtfs_stop_id', ''),
                         historical_route_station_sequences='|'.join(str(value) for value in sorted(sequences)),
                         historical_records_same_route_station=sum(sequences.values()) if sequences else '',
                         historical_records_same_sequence=sequences.get(order, ''), historical_join_status=match))
    return rows


def breakdown(summaries, intervals):
    stats = {}
    for field in STATUS_FIELDS:
        summary_rows = [row for row in summaries if row[field]]
        details = [row for row in intervals if row[field]]
        stats[field] = dict(stop_days=len(summary_rows), statuses=Counter(row['query_status'] for row in summary_rows),
                            days_with_gap_ge_60=sum(row['intervals_ge_60'] not in ('', 0) for row in summary_rows),
                            intervals=len(details), intervals_ge_30=sum(row['gap_minutes'] >= 30 for row in details),
                            intervals_ge_60=sum(row['gap_minutes'] >= 60 for row in details))
    return stats


def main():
    records, full, duplicates = source_records()
    summaries, intervals, hours = gap_tables(records)
    audit = audit_gtfs(records)
    assert len(records) == len(summaries) and len(hours) == len(records) * (1 + max(row['service_hour'] for row in hours))
    for name, rows in (('observed_stop_day.csv', summaries), ('observed_departure_intervals.csv', intervals),
                       ('observed_stop_hour.csv', hours), ('ktdb_gbis_join_audit.csv', audit)):
        write_csv(name, rows)
    manifest = dict(unique_stop_days=len(records), h404_requested_stop_days=full, crosschecked_duplicate_stop_days=duplicates,
                    hour_rows=len(hours), interval_rows=len(intervals), breakdown=breakdown(summaries, intervals),
                    historical_link_statuses={field: Counter(row['historical_join_status'] for row in audit if row[field])
                                              for field in STATUS_FIELDS}, inputs_sha256={})
    for path in (SAMPLE_ARCHIVE, H404_ARCHIVE, GTFS_EVENTS, GTFS_STATIONS):
        with path.open('rb') as handle:
            manifest['inputs_sha256'][str(path.relative_to(DATA)).replace('\\', '/')] = hashlib.file_digest(handle, 'sha256').hexdigest()
    (HERE / 'validation.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
