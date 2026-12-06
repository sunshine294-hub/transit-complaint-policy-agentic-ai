"""Extract Manse-gu bus departure times and hourly gaps from a local KTDB feed."""

import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

from shapely.geometry import Point, shape
from shapely.strtree import STRtree


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1]
FEED = DATA / '원본_대중교통GTFS' / '대중교통GTFS(2025년 기준)_261027.zip'
TOWNS = DATA / 'geography' / 'manse_gu_towns_2026-10-01.geojson'
REGISTRY = DATA.parent / 'vulnerability_map' / 'output' / 'stops.geojson'
PREFIX = '202503_GTFS_DataSet/'
GTFS_CODE = 'BS_TAGO_GGB'
H404_INPUT = DATA / 'transit' / 'schedules' / 'ktdb_h404_trip_stop_times_202503_weekday.csv'


def read_dict(handle):
    return csv.DictReader(io.TextIOWrapper(handle, encoding='utf-8-sig', newline=''))


def read_features(path):
    return json.loads(path.read_text(encoding='utf-8'))['features']


def towns_lookup():
    towns = read_features(TOWNS)
    index = STRtree([shape(item['geometry']) for item in towns])
    return towns, index


def town_at(towns, index, point):
    matches = index.query(point, predicate='covered_by')
    if not matches.size:
        return None
    properties = towns[min(matches)]['properties']
    return properties['adm_cd2'], properties['adm_nm'].split()[-1]


def local_stops(archive, towns, index):
    xmin, ymin, xmax, ymax = (
        min(geom.bounds[0] for geom in index.geometries), min(geom.bounds[1] for geom in index.geometries),
        max(geom.bounds[2] for geom in index.geometries), max(geom.bounds[3] for geom in index.geometries),
    )
    stops = {}
    for row in read_dict(archive.open(PREFIX + 'stops.txt')):
        stop_id = row['stop_id']
        if not stop_id.startswith('BS_'):
            continue
        lon, lat = float(row['stop_lon']), float(row['stop_lat'])
        if not (xmin <= lon <= xmax and ymin <= lat <= ymax):
            continue
        town = town_at(towns, index, Point(lon, lat))
        if town:
            if stop_id in stops:
                raise ValueError(f'Duplicate stop ID: {stop_id}')
            stops[stop_id] = dict(gtfs_stop_id=stop_id, stop_name=row['stop_name'],
                                  lon=lon, lat=lat, town_code=town[0], town_name=town[1],
                                  gbis_station_id=stop_id.removeprefix(GTFS_CODE) if stop_id.startswith(GTFS_CODE) else '')
    return stops


def h404_reference():
    with H404_INPUT.open(encoding='utf-8-sig', newline='') as handle:
        return {(row['trip_id'], row['stop_sequence'], row['stop_id'], row['departure_time'])
                for row in csv.DictReader(handle)}


def seconds(value):
    hour, minute, second = map(int, value.split(':'))
    assert 0 <= hour < 48 and 0 <= minute < 60 and 0 <= second < 60
    return hour * 3600 + minute * 60 + second


def departure_events(archive, stops, trips):
    stop_keys = {stop_id.encode(): stop_id for stop_id in stops}
    h404_source = h404_reference()
    observed_h404 = set()
    events = []
    excluded = Counter()
    with archive.open(PREFIX + 'stop_times.txt') as handle:
        assert handle.readline().decode('utf-8-sig').strip() == (
            'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type,timepoint'
        )
        for line in handle:
            trip_id, _arrival, departure, stop_id, sequence, pickup, _dropoff, _timepoint = line.split(b',')
            stop_id = stop_keys.get(stop_id)
            if stop_id is None:
                continue
            trip_id = trip_id.decode()
            route_id = trips[trip_id]
            sequence, departure = sequence.decode(), departure.decode()
            if route_id == 'BR_TAGO_GGB233000378':
                observed_h404.add((trip_id, sequence, stop_id, departure))
            if not route_id.startswith('BR_') or pickup != b'0' or not departure:
                excluded['not_regular_pickup_departure'] += 1
                continue
            if '미정차' in stops[stop_id]['stop_name'] or '미운행' in stops[stop_id]['stop_name']:
                excluded['stop_marked_no_service'] += 1
                continue
            events.append((stop_id, route_id, trip_id, int(sequence), departure, seconds(departure)))
    assert observed_h404
    assert observed_h404 == {row for row in h404_source if row[2] in stops}
    assert events and len({(row[2], row[3]) for row in events}) == len(events)
    return events, len(observed_h404), excluded


def write_rows(name, fields, rows):
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(fields)
        writer.writerows(rows)


def hourly_rows(stops, stop_events):
    service_hours = range(max(23, max((event // 3600 for times in stop_events.values() for event in times), default=0)) + 1)
    for stop_id, meta in sorted(stops.items()):
        events = stop_events[stop_id]
        per_hour = Counter(value // 3600 for value in events)
        for hour in service_hours:
            count = per_hour[hour] if events else ''
            if not events:
                status = 'no_regular_departure_in_feed'
            elif count:
                status = 'departures_in_feed'
            elif (hour + 1) * 3600 <= events[0]:
                status = 'before_feed_first_departure'
            elif hour * 3600 > events[-1]:
                status = 'after_feed_last_departure'
            else:
                status = 'gap_between_feed_departures'
            yield (*meta.values(), hour, status, count)


def coverage_rows(towns, index, stops, stop_events):
    gtfs_to_gbis = defaultdict(list)
    for stop_id, meta in stops.items():
        if meta['gbis_station_id']:
            gtfs_to_gbis[meta['gbis_station_id']].append(stop_id)
    for feature in read_features(REGISTRY):
        stop_id = feature['properties']['stop_id']
        town = town_at(towns, index, shape(feature['geometry']))
        if town:
            historical = sorted(gtfs_to_gbis[stop_id])
            with_departures = [value for value in historical if stop_events[value]]
            if with_departures:
                status = 'same_gbis_id_with_regular_departures'
            elif historical:
                status = 'same_gbis_id_without_regular_departures'
            else:
                status = 'no_same_gbis_id_inside_district_in_2025_feed'
            yield (stop_id, feature['properties']['name'], *feature['geometry']['coordinates'], *town,
                   '|'.join(historical), status)


def main():
    towns, index = towns_lookup()
    with ZipFile(FEED) as archive:
        stops = local_stops(archive, towns, index)
        trips = {row['trip_id']: row['route_id'] for row in read_dict(archive.open(PREFIX + 'trips.txt'))}
        routes = {row['route_id']: row['route_short_name'] for row in read_dict(archive.open(PREFIX + 'routes.txt'))}
        events, h404_count, excluded = departure_events(archive, stops, trips)
    events.sort(key=lambda row: (row[0], row[-1], row[1], row[2], row[3]))
    times = defaultdict(list)
    for stop_id, _route_id, _trip_id, _order, _clock, second in events:
        times[stop_id].append(second)
    coverage = list(coverage_rows(towns, index, stops, times))
    hourly = list(hourly_rows(stops, times))
    depart_fields = ('gtfs_stop_id', 'gtfs_route_id', 'route_short_name', 'gtfs_trip_id', 'stop_sequence',
                     'departure_time', 'seconds_since_service_midnight')
    write_rows('ktdb_manse_departures_202503_weekday.csv', depart_fields,
               ((stop_id, route, routes[route], trip, order, clock, second)
                for stop_id, route, trip, order, clock, second in events))
    write_rows('ktdb_manse_stop_hour_202503_weekday.csv',
               (*next(iter(stops.values())).keys(), 'service_hour', 'feed_hour_status', 'feed_departure_count'), hourly)
    write_rows('ktdb_manse_gbis_stop_coverage.csv',
               ('gbis_station_id', 'stop_name', 'lon', 'lat', 'town_code', 'town_name', 'gtfs_stop_id', 'coverage_status'),
               coverage)
    town_hours = defaultdict(Counter)
    for *_, town_code, town_name, _gbis, hour, status, count in hourly:
        town_hours[town_code, town_name, hour].update({status: 1, 'feed_departures': count or 0})
    states = ('departures_in_feed', 'gap_between_feed_departures', 'before_feed_first_departure',
              'after_feed_last_departure', 'no_regular_departure_in_feed', 'feed_departures')
    write_rows('ktdb_manse_town_hour_202503_weekday.csv', ('town_code', 'town_name', 'service_hour', *states),
               ((*key, *(counts[state] for state in states)) for key, counts in sorted(town_hours.items())))
    assert sum(row[-1] or 0 for row in hourly) == len(events)
    assert sum(counts['feed_departures'] for counts in town_hours.values()) == len(events)
    assert len({row[0] for row in coverage}) == len(coverage)
    details = dict(gtfs_feed_month='2025-03', day_type='one_weekday', boundary_date='2026-10-01',
                   latest_station_registry_download_date='2026-11-24',
                   feed_stops=len(stops), feed_stops_with_departures=sum(bool(value) for value in times.values()),
                   feed_routes=len({row[1] for row in events}), feed_trips=len({row[2] for row in events}),
                   feed_departure_rows=len(events), feed_hour_rows=len(hourly), town_hour_rows=len(town_hours),
                   max_service_hour=max(row[-3] for row in hourly),
                   gbis_station_count=len(coverage), gbis_coverage=dict(Counter(row[-1] for row in coverage)),
                   h404_local_stop_time_rows_cross_checked=h404_count, excluded_rows=excluded)
    for path in (FEED, TOWNS, REGISTRY):
        with path.open('rb') as handle:
            details.setdefault('sha256', {})[path.name] = hashlib.file_digest(handle, 'sha256').hexdigest()
    (HERE / 'ktdb_validation.json').write_text(json.dumps(details, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(details, ensure_ascii=False))


if __name__ == '__main__':
    main()
