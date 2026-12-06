"""Compare narrow changes to both directions of the November H404 published schedule."""

import csv
import json
import math
import sys
from bisect import bisect_left
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time
from itertools import pairwise
from pathlib import Path
from statistics import mean, median


HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'h404_trip_check_20261125'))
from build import CONNECTIONS, H404, POSTED, load_runs, minutes, read_csv, sha256, timestamp
from five_vehicle import solve


TRAIN = date(2026, 11, 14)
HOLDOUT = date(2026, 11, 21)
DAYS = (TRAIN, HOLDOUT)
DIRECTIONS = {'to_suwon': (1, 28, 61), 'to_bio': (61, 95, 124)}
PRIORITY_STOPS = {'to_suwon': (1, 8, 61), 'to_bio': (61, 113, 124)}
PRIORITY_WINDOWS = {'to_suwon': (1020, 1140), 'to_bio': (1080, 1200)}
TERMINAL_IDS = {'233000297': 'to_suwon', '201000592': 'to_bio'}
REST = {'to_suwon': 15, 'to_bio': 2}  # Minutes before the next leg may depart from this terminal.
BANDS = ((0, 600), (600, 960), (960, 1800))
WINDOWS = {'morning': (300, 720), 'midday': (720, 1080), 'evening': (1080, 1380)}
EDIT_WINDOW = (690, 1080)
SHIFTS = (-25, -20, -15, -10, -5, 5, 10, 15, 20, 25)
MIN_HEADWAY = 15
MAX_EDITS = 4
BEAM_WIDTH = 16


@dataclass(frozen=True)
class Trip:
    direction: str
    order: int
    minute: int
    ends_at_suwon: bool


def time_minute(clock):
    hours, mins = map(int, clock.split(':'))
    return hours * 60 + mins


def as_clock(value):
    return f'{value // 60:02d}:{value % 60:02d}'


def read_posted():
    trips = tuple(Trip(TERMINAL_IDS[row['terminal_stop_id']], int(row['source_table_row']),
                       time_minute(row['departure_time']), bool(row['note']))
                  for row in read_csv(POSTED) if row['saturday'] == '1')
    for direction, final in (('to_suwon', 1360), ('to_bio', 1390)):
        group = [trip for trip in trips if trip.direction == direction]
        assert len(group) == 22 and [trip.order for trip in group] == list(range(1, 23))
        assert group[0].minute == 300 and group[-1].minute == final
    assert [(trip.direction, trip.minute) for trip in trips if trip.ends_at_suwon] == [
        ('to_suwon', 1270), ('to_suwon', 1360)]
    return trips


def band(value):
    return next(index for index, (start, end) in enumerate(BANDS) if start <= value < end)


def sample_runs(runs, directions):
    samples = defaultdict(list)
    for (day, _, _), stops in runs.items():
        if day not in DAYS:
            continue
        for direction, (start, point, end) in directions.items():
            departure = stops.get(start, (None, None))[1]
            at_point = stops.get(point, (None, None))[1]
            arrival = stops.get(end, (None, None))[0]
            if departure and at_point and arrival and departure < at_point < arrival:
                start_minute = minutes(departure - datetime.combine(day, time()))
                samples[day, direction].append((start_minute, minutes(at_point - departure),
                                                minutes(arrival - departure)))
    assert set(samples) == {(day, direction) for day in DAYS for direction in DIRECTIONS}
    return samples


def percentile(values, proportion):
    ordered = sorted(values)
    return ordered[math.ceil(len(ordered) * proportion) - 1]


def build_profiles(samples, directions):
    profiles, evidence = {}, []
    for (day, direction), records in samples.items():
        for index in range(len(BANDS)):
            subset = [row for row in records if band(row[0]) == index]
            used = subset if len(subset) >= 4 else records
            point = [row[1] for row in used]
            terminal = [row[2] for row in used]
            for name, summary in (('median', median), ('p85', lambda values: percentile(values, .85))):
                profiles[day, name, direction, index] = float(summary(point)), float(summary(terminal))
            evidence.append(dict(day=day, direction=direction, stop_sequence=directions[direction][1],
                                 band=f'{as_clock(BANDS[index][0])}–{as_clock(BANDS[index][1])}',
                                 band_runs=len(subset), used_runs=len(used),
                                 point_median=median(point), terminal_median=median(terminal),
                                 point_p85=percentile(point, .85), terminal_p85=percentile(terminal, .85)))
    return profiles, evidence


def evaluate_trips(trips, departures, profiles, day, profile):
    for trip, departure in zip(trips, departures, strict=True):
        point, end = profiles[day, profile, trip.direction, band(departure)]
        yield trip, departure, departure + point, departure + end


def fleet(legs, rest=REST):
    """Count initial vehicles needed per terminal; verify chains by assigning available arrivals."""
    ready = {direction: [] for direction in DIRECTIONS}
    chains, initial = [], Counter()
    for trip, departure, _, arrival in sorted(legs, key=lambda row: (row[1], row[0].direction)):
        origin = trip.direction
        available = [item for item in ready[origin] if item[0] <= departure]
        if available:
            item = min(available)
            ready[origin].remove(item)
            vehicle = item[1]
        else:
            vehicle = len(chains)
            chains.append([])
            initial[origin] += 1
        chains[vehicle].append((trip, departure, arrival))
        if not trip.ends_at_suwon:
            destination = 'to_bio' if origin == 'to_suwon' else 'to_suwon'
            ready[destination].append((arrival + rest[destination], vehicle))
    assert sum(len(chain) for chain in chains) == len(legs)
    for chain in chains:
        for (prior, _, arrival), (next_trip, departure, _) in pairwise(chain):
            assert not prior.ends_at_suwon and next_trip.direction != prior.direction
            assert departure >= arrival + rest[next_trip.direction]
    return initial, chains


def stop_times(legs):
    times = defaultdict(list)
    for trip, departure, point, _ in legs:
        times[trip.direction, 'terminal'].append(departure)
        times[trip.direction, 'yangnori'].append(point)
    return {key: sorted(values) for key, values in times.items()}


def waits(times, window):
    return [times[index] - instant
            for instant in range(*window, 5) if instant >= times[0]
            for index in (bisect_left(times, instant),) if index < len(times)]


def headway(times):
    return max(b - a for a, b in pairwise(times))


def feeder_departures():
    feeders = defaultdict(list)
    allowed = {'200000008': ('400', '38'), '233000377': ('400A', '33')}
    for row in read_csv(CONNECTIONS):
        day = date.fromisoformat(row['service_date'])
        identifier = row['routeId']
        if day in DAYS and row['stationId'] == '201000592' and identifier in allowed and row['depatureDate']:
            name, sequence = allowed[identifier]
            assert row['staOrder'] == sequence
            feeders[day, name].append(minutes(timestamp(row['depatureDate']) - datetime.combine(day, time())))
    assert set(feeders) == {(day, name) for day in DAYS for name in ('400', '400A')}
    return {key: sorted(set(times)) for key, times in feeders.items()}


def connections(legs, feeders, day, margin):
    arrivals = [arrival for trip, _, _, arrival in legs if trip.direction == 'to_suwon']
    eligible = 0
    for arrival in arrivals:
        for name in ('400', '400A'):
            times = feeders[day, name]
            index = bisect_left(times, arrival + margin)
            eligible += index < len(times) and times[index] <= arrival + 30
    return eligible


def adjacent_bounds(trips, baseline):
    by_direction = [[index for index, trip in enumerate(trips) if trip.direction == direction]
                    for direction in DIRECTIONS]
    limits = [headway([baseline[index] for index in group]) for group in by_direction]
    pairs = [(left, right, limit) for group, limit in zip(by_direction, limits, strict=True)
             for left, right in pairwise(group)]
    return pairs


def choose(trips, baseline, profiles, edit_window):
    pairs = adjacent_bounds(trips, baseline)
    profile_names = ('median', 'p85')
    baseline_fleet = {name: fleet(list(evaluate_trips(trips, baseline, profiles, TRAIN, name)))[0]
                      for name in profile_names}
    eligible = [index for index, trip in enumerate(trips)
                if not trip.ends_at_suwon and edit_window[0] <= trip.minute <= edit_window[1]]

    def score(departures):
        if any(not MIN_HEADWAY <= departures[b] - departures[a] <= limit for a, b, limit in pairs):
            return None
        values = []
        for name in profile_names:
            legs = list(evaluate_trips(trips, departures, profiles, TRAIN, name))
            needed, _ = fleet(legs)
            if any(needed[direction] > baseline_fleet[name][direction] for direction in DIRECTIONS):
                return None
            values.extend(wait for times in stop_times(legs).values() for wait in waits(times, WINDOWS['midday']))
        return (percentile(values, .90), mean(values), max(values),
                sum(abs(a - b) for a, b in zip(departures, baseline, strict=True)))

    base_score = score(baseline)
    assert base_score is not None
    beam = [baseline]
    trials = {baseline: base_score}
    best_per_edit = []
    for _ in range(MAX_EDITS):
        accepted = []
        for current in beam:
            for index in eligible:
                if current[index] != baseline[index]:
                    continue
                for shift in SHIFTS:
                    moved = current[index] + shift
                    if not edit_window[0] <= moved <= edit_window[1]:
                        continue
                    candidate = current[:index] + (moved,) + current[index + 1:]
                    if candidate in trials:
                        continue
                    result = score(candidate)
                    trials[candidate] = result
                    if result is not None:
                        accepted.append((result, candidate))
        if not accepted:
            break
        ranked = sorted(accepted)
        best_per_edit.append(ranked[0])
        beam = [candidate for _, candidate in ranked[:BEAM_WIDTH]]
    assert best_per_edit
    best_small = best_per_edit[0][1]
    best = min(best_per_edit)[1]
    return {'published': baseline, 'one_edit': best_small, 'up_to_four_edits': best}, len(trials) - 1, sum(
        result is not None for result in trials.values()) - 1


def write_csv(name, rows):
    path = HERE / name
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return path


def main():
    trips = read_posted()
    baseline = tuple(trip.minute for trip in trips)
    runs = load_runs()
    profiles, evidence = build_profiles(sample_runs(runs, DIRECTIONS), DIRECTIONS)
    priority_profiles, priority_evidence = build_profiles(sample_runs(runs, PRIORITY_STOPS), PRIORITY_STOPS)
    feeders = feeder_departures()
    schedules, checked, accepted = choose(trips, baseline, profiles, EDIT_WINDOW)
    protected, protected_checked, protected_accepted = choose(trips, baseline, profiles, (EDIT_WINDOW[0], 960))
    schedules['protect_evening'] = protected['up_to_four_edits']
    pairs = adjacent_bounds(trips, baseline)
    five, search = solve(trips, pairs, profiles, DAYS, band, REST, MIN_HEADWAY, step=5)
    if five is None and any(row['solver_status'] != 2 for row in search):
        print('Five-vehicle search was inconclusive on the five-minute grid.', file=sys.stderr)
    if five is None or five[2] != (3, 2):
        alternate, finer = solve(trips, pairs, profiles, DAYS, band, REST, MIN_HEADWAY, step=1)
        search.extend(finer)
        if alternate is not None:
            five = alternate
    five_name = 'five_vehicle_test'
    five_profiles = ('median', 'p85')
    if five is None:
        five_name = 'five_vehicle_median'
        five_profiles = ('median',)
        five, typical = solve(trips, pairs, profiles, DAYS, band, REST, MIN_HEADWAY, step=5,
                              profile_names=five_profiles)
        search.extend(typical)
    if five is not None:
        _, five_plan, five_placement = five
        schedules[five_name] = five_plan
    metrics, departures_rows, fleet_rows, block_rows = [], [], [], []
    for name, departures in schedules.items():
        assert len(departures) == 44
        for trip, departure in zip(trips, departures, strict=True):
            if trip.order in (1, 22) or trip.ends_at_suwon:
                assert departure == trip.minute
            departures_rows.append(dict(scenario=name, direction=trip.direction, order=trip.order,
                                        departure=as_clock(departure), published=as_clock(trip.minute),
                                        shift_minutes=departure - trip.minute, ends_at_suwon=trip.ends_at_suwon))
        for day in DAYS:
            for profile in ('median', 'p85'):
                legs = list(evaluate_trips(trips, departures, profiles, day, profile))
                initial, chains = fleet(legs)
                if name == five_name and profile in five_profiles:
                    assert (initial['to_suwon'] <= five_placement[0] and initial['to_bio'] <= five_placement[1])
                _, longer_turns = fleet(legs, {direction: value + 3 for direction, value in REST.items()})
                fleet_rows.append(dict(scenario=name, service_date=day, profile=profile, fleet=len(chains),
                                       initial_bio=initial['to_suwon'], initial_suwon=initial['to_bio'],
                                       fleet_with_extra_3min=len(longer_turns),
                                       non_ending_outbound_without_return=sum(
                                           chain[-1][0].direction == 'to_suwon' and not chain[-1][0].ends_at_suwon
                                           for chain in chains),
                                       connection_2min=connections(legs, feeders, day, 2),
                                       connection_5min=connections(legs, feeders, day, 5),
                                       connection_10min=connections(legs, feeders, day, 10), connection_pairs=44))
                for vehicle, chain in enumerate(chains, 1):
                    for trip, departure, arrival in chain:
                        block_rows.append(dict(scenario=name, service_date=day, profile=profile, vehicle=vehicle,
                                               direction=trip.direction, order=trip.order,
                                               departure_minute=departure, arrival_minute=arrival,
                                               ends_at_suwon=trip.ends_at_suwon))
                for (direction, stop), times in stop_times(legs).items():
                    for period, window in WINDOWS.items():
                        sample = waits(times, window)
                        metrics.append(dict(scenario=name, service_date=day, profile=profile, direction=direction,
                                            stop=stop, period=period, grid_instants=len(sample),
                                            mean_wait=round(mean(sample), 3), p90_wait=percentile(sample, .90),
                                            max_wait=max(sample), maximum_daily_headway=headway(times)))
                priority_times = stop_times(evaluate_trips(trips, departures, priority_profiles, day, profile))
                for direction, (_, sequence, _) in PRIORITY_STOPS.items():
                    times = priority_times[direction, 'yangnori']
                    sample = waits(times, PRIORITY_WINDOWS[direction])
                    metrics.append(dict(scenario=name, service_date=day, profile=profile, direction=direction,
                                        stop=f'sequence_{sequence}', period='busy_window', grid_instants=len(sample),
                                        mean_wait=round(mean(sample), 3), p90_wait=percentile(sample, .90),
                                        max_wait=max(sample), maximum_daily_headway=headway(times)))
    paths = [write_csv(file, rows) for file, rows in (
        ('departure_plans.csv', departures_rows), ('wait_comparison.csv', metrics), ('fleet_and_connections.csv', fleet_rows),
        ('vehicle_blocks.csv', block_rows), ('runtime_inputs.csv', evidence + priority_evidence))]
    observed_vehicles = {day.isoformat(): len({key[1] for key in runs if key[0] == day}) for day in DAYS}
    report = dict(selection_date=TRAIN.isoformat(), evaluation_date=HOLDOUT.isoformat(), rest_minutes=REST,
                  examined_candidates=checked, passed_selection_constraints=accepted,
                  evening_protection_examined=protected_checked, evening_protection_passed=protected_accepted,
                  five_vehicle_search=search,
                  observed_gbis_vehicle_ids=observed_vehicles,
                  source_sha256={path.name: sha256(path) for path in (POSTED, H404, CONNECTIONS)},
                  output_sha256={path.name: sha256(path) for path in paths})
    (HERE / 'verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
