"""Compare posted terminal times and observed H404 runs without inferring cancellations."""

import csv
import hashlib
import json
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import mean, median, quantiles


HERE = Path(__file__).resolve().parent
SERVICE = HERE.parents[2] / 'service'
ARCHIVE = SERVICE / 'new_public_20261125'
H404 = ARCHIVE / 'gbis_h404_2026-11-08_to_2026-11-24.csv'
CONNECTIONS = ARCHIVE / 'gbis_connections_2026-11-08_to_2026-11-24.csv'
POSTED = SERVICE / 'manse_public_schedules_20261125' / 'h404_published_terminal_departures_20261101.csv'
LEGS = {'outbound': (1, 28, 60), 'inbound': (61, 95, 124)}
HOLDOUT = {date(2026, 11, 21), date(2026, 11, 22)}
MATCH_MINUTES = 15


def read_csv(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def write_csv(name, rows):
    path = HERE / f'{name}.csv'
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return sha256(path)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def timestamp(value):
    return datetime.fromisoformat(value) if value else None


def minutes(delta):
    return delta.total_seconds() / 60


def load_runs():
    runs = defaultdict(dict)
    row_count, station_by_order = 0, {}
    for row in read_csv(H404):
        row_count += 1
        day = date.fromisoformat(row['service_date'])
        assert row['infotm'] == day.strftime('%Y%m%d') and row['routeId'] == '233000378'
        assert row['vehId'] and row['routeSeq']
        key = day, row['vehId'], row['routeSeq']
        order = int(row['staOrder'])
        station = row['stationId']
        assert station_by_order.setdefault(order, station) == station
        observed = (timestamp(row['arrivalDate']), timestamp(row['depatureDate']))
        assert all((t.date() - day).days in (0, 1) for t in observed if t), key
        assert runs[key].setdefault(order, observed) == observed, (key, order)
    assert set(station_by_order) == set(range(1, 125))
    assert station_by_order[1] == '233000297' and station_by_order[61] == '201000592'
    assert station_by_order[28] == '233000614' and station_by_order[95] == '233000615'
    assert (row_count, len(runs), len({key[0] for key in runs})) == (45560, 403, 17)
    for key, stops in runs.items():
        times = [time for _, observed in sorted(stops.items()) for time in observed if time]
        assert times == sorted(times), key
    return runs


def nearest(left, right):
    candidates = sorted((abs(minutes(left - right_time)), index)
                        for index, right_time in enumerate(right)
                        if abs(minutes(left - right_time)) <= MATCH_MINUTES)
    if not candidates:
        return None, 'no_anchor_in_window'
    if len(candidates) > 1 and candidates[0][0] == candidates[1][0]:
        return None, 'competing_anchor'
    return candidates[0][1], 'candidate'


def terminal_matches(runs):
    posted = defaultdict(list)
    for row in read_csv(POSTED):
        order = {'233000297': 1, '201000592': 61}[row['terminal_stop_id']]
        assert row['valid_from'] == '2026-11-01' and row['route_id'] == '233000378'
        assert all(row[day] == '1' for day in ('weekday', 'saturday', 'sunday', 'holiday'))
        posted[order].append((row['departure_time'], row['note']))
    assert [len(posted[order]) for order in (1, 61)] == [22, 22]
    assert [(slot, note) for slot, note in posted[1] if note] == [
        ('21:10', '수원역 도착후 운행종료'), ('22:40', '수원역 도착후 운행종료')]
    rows, links = [], {}
    for day in sorted({key[0] for key in runs}):
        for direction, (order, _, _) in LEGS.items():
            observed = sorted((stops[order][1], key) for key, stops in runs.items()
                              if key[0] == day and order in stops and stops[order][1])
            observed_times = [time for time, _ in observed]
            planned_times = [datetime.fromisoformat(f'{day} {slot}') for slot, _ in posted[order]]
            inverse = [nearest(time, planned_times)[0] for time in observed_times]
            assigned = set()
            for index, planned in enumerate(planned_times):
                j, status = nearest(planned, observed_times)
                actual = None
                key = None
                if j is not None and inverse[j] == index:
                    actual, key = observed[j]
                    links[key, direction] = planned
                    assigned.add(j)
                    status = 'linked_departure'
                elif j is not None:
                    status = 'competing_anchor'
                note = posted[order][index][1]
                rows.append(match_row(day, direction, order, planned, actual, key, status,
                                      note, runs[key] if key and note else None))
            for index, (actual, key) in enumerate(observed):
                if index not in assigned:
                    rows.append(match_row(day, direction, order, None, actual, key, 'unlinked_departure', ''))
    assert sum(row['posted_departure_kst'] is not None for row in rows) == 748
    assert sum(row['posted_note'] != '' for row in rows) == 34
    assert len(links) == sum(row['status'] == 'linked_departure' for row in rows)
    return rows, links


def match_row(day, direction, order, planned, actual, key, status, note, exception_stops=None):
    return dict(service_date=day, direction=direction, terminal_sequence=order,
                posted_departure_kst=planned, observed_departure_kst=actual,
                observed_minus_posted_min=minutes(actual - planned) if actual and planned else None,
                vehicle_id=key[1] if key else None, route_sequence=key[2] if key else None,
                status=status, posted_note=note,
                exception_suwon_arrival_kst=exception_stops.get(61, (None, None))[0]
                if exception_stops is not None else None,
                exception_recorded_past_suwon=any(order > 61 and (arrival or departure)
                                                  for order, (arrival, departure) in exception_stops.items())
                if exception_stops is not None else None)


def critical_stops(runs):
    rows = []
    for key, stops in sorted(runs.items()):
        for direction, (start, target, end) in LEGS.items():
            timed = {order: departure or arrival for order, (arrival, departure) in stops.items()
                     if (start <= order <= end and (arrival or departure)
                         and (order != start or departure))}
            if not timed:
                continue
            arrival, departure = stops.get(target, (None, None))
            before = max((order for order in timed if order < target), default=None)
            after = min((order for order in timed if order > target), default=None)
            if arrival or departure:
                status = 'target_observed'
            elif before and after and timed[before] <= timed[after]:
                status = 'both_sides_observed'
            else:
                status = 'unconfirmed_at_target'
            rows.append(dict(service_date=key[0], vehicle_id=key[1], route_sequence=key[2],
                             direction=direction, target_sequence=target, status=status,
                             target_arrival_kst=arrival, target_departure_kst=departure,
                             before_sequence=before, before_record_kst=timed.get(before),
                             after_sequence=after, after_record_kst=timed.get(after)))
    return rows


def time_band(day, time):
    service_hour = 24 * (time.date() - day).days + time.hour
    return 'morning' if service_hour < 11 else 'midday' if service_hour < 17 else 'evening'


def select_training(training, direction, day, anchor):
    day_type = day.weekday()
    band = time_band(day, anchor)
    samples = training[direction, day_type, band]
    if len(samples) < 5:
        band = 'all'
        samples = training[direction, day_type, band]
    assert len(samples) >= 5, (day, direction, band)
    return band, samples


def yangnori_holdout(runs, links):
    observed, training = {}, defaultdict(list)
    for key, stops in sorted(runs.items()):
        for direction, (start, target, _) in LEGS.items():
            departure = stops.get(start, (None, None))[1]
            arrival = stops.get(target, (None, None))[0]
            if not (departure and arrival and arrival > departure):
                continue
            duration = minutes(arrival - departure)
            observed[key, direction] = departure, arrival
            day_type = key[0].weekday()
            if key[0] < min(HOLDOUT) and day_type >= 5:
                training[direction, day_type, time_band(key[0], departure)].append(duration)
                training[direction, day_type, 'all'].append(duration)

    rows = []
    for (key, direction), (departure, arrival) in observed.items():
        if key[0] not in HOLDOUT:
            continue
        band, samples = select_training(training, direction, key[0], departure)
        low, *_, high = quantiles(samples, n=10, method='inclusive')
        typical = median(samples)
        estimate = departure + timedelta(minutes=typical)
        planned = links.get((key, direction))
        posted_band, posted_samples = select_training(training, direction, key[0], planned) if planned else ('', [])
        schedule_estimate = planned + timedelta(minutes=median(posted_samples)) if planned else None
        rows.append(dict(service_date=key[0], direction=direction, vehicle_id=key[1], route_sequence=key[2],
                         training_band=band, training_n=len(samples), observed_terminal_kst=departure,
                         observed_yangnori_arrival_kst=arrival, estimated_from_observed_terminal_kst=estimate,
                         lower_kst=departure + timedelta(minutes=low), upper_kst=departure + timedelta(minutes=high),
                         abs_error_min=abs(minutes(estimate - arrival)),
                         within_empirical_range=low <= minutes(arrival - departure) <= high,
                         linked_posted_terminal_kst=planned, posted_training_band=posted_band,
                         posted_training_n=len(posted_samples) if planned else None,
                         estimated_from_posted_terminal_kst=schedule_estimate,
                         posted_terminal_abs_error_min=abs(minutes(schedule_estimate - arrival))
                         if schedule_estimate else None))
    return rows


def suwon_departures(runs):
    connection_routes = {'200000008': ('400', '38'), '233000377': ('400A', '33')}
    departures = defaultdict(set)
    for row in read_csv(CONNECTIONS):
        if row['stationId'] != '201000592' or row['routeId'] not in connection_routes:
            continue
        name, order = connection_routes[row['routeId']]
        assert row['staOrder'] == order
        if row['depatureDate']:
            departures[row['service_date'], name].add(timestamp(row['depatureDate']))
    departures = {key: sorted(times) for key, times in departures.items()}
    rows = []
    for key, stops in sorted(runs.items()):
        arrival, _ = stops.get(61, (None, None))
        if not arrival:
            continue
        for name, _ in connection_routes.values():
            times = departures.get((str(key[0]), name), [])
            before, after = bisect_left(times, arrival), bisect_right(times, arrival)
            next_departure = times[after] if after < len(times) else None
            rows.append(dict(service_date=key[0], station_id='201000592', h404_vehicle_id=key[1],
                             h404_route_sequence=key[2], h404_recorded_arrival_kst=arrival,
                             connection_route=name, simultaneous_record=before < after,
                             next_recorded_departure_kst=next_departure,
                             recorded_minutes_between=minutes(next_departure - arrival) if next_departure else None))
    return rows


def holdout_report(rows):
    report = {}
    for day in sorted(HOLDOUT):
        report[str(day)] = {}
        for direction in LEGS:
            subset = [row for row in rows if row['service_date'] == day and row['direction'] == direction]
            errors = [row['posted_terminal_abs_error_min'] for row in subset
                      if row['posted_terminal_abs_error_min'] is not None]
            report[str(day)][direction] = dict(n=len(subset), mae_min=round(mean(
                row['abs_error_min'] for row in subset), 3), empirical_range_hits=sum(
                row['within_empirical_range'] for row in subset), linked_posted_n=len(errors),
                linked_posted_mae_min=round(mean(errors), 3) if errors else None)
    return report


def main():
    runs = load_runs()
    matches, links = terminal_matches(runs)
    evidence = critical_stops(runs)
    holdout = yangnori_holdout(runs, links)
    connections = suwon_departures(runs)
    outputs = {'terminal_departure_match': matches, 'yangnori_run_evidence': evidence,
               'yangnori_holdout_estimates': holdout, 'suwon_connection_candidates': connections}
    report = dict(input_sha256={p.name: sha256(p) for p in (H404, CONNECTIONS, POSTED)},
                  output_sha256={name + '.csv': write_csv(name, rows) for name, rows in outputs.items()},
                  output_rows={name: len(rows) for name, rows in outputs.items()},
                  terminal_matching_tolerance_min=MATCH_MINUTES,
                  terminal_status=Counter(row['status'] for row in matches),
                  published_outbound_end_at_suwon=dict(
                      posted=sum(bool(row['posted_note']) for row in matches),
                      linked=sum(bool(row['posted_note']) and row['status'] == 'linked_departure'
                                 for row in matches),
                      with_suwon_arrival=sum(bool(row['exception_suwon_arrival_kst']) for row in matches),
                      with_subsequent_stop_record=sum(row['exception_recorded_past_suwon'] is True
                                                      for row in matches)),
                  yangnori_status=Counter(row['status'] for row in evidence),
                  suwon_status=dict(next_departure=sum(row['next_recorded_departure_kst'] is not None
                                                      for row in connections),
                                    same_minute=sum(row['simultaneous_record'] for row in connections)),
                  yangnori_holdout=holdout_report(holdout))
    (HERE / 'analysis.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
