"""Reconstruct observed H404 legs and terminal gaps for November 14 and 21."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path
from statistics import median


HERE = Path(__file__).resolve().parent
FOLLOWUP = HERE.parents[2]
ARCHIVE = FOLLOWUP / 'service/new_public_20261125'
EVENTS = ARCHIVE / 'gbis_h404_2026-11-08_to_2026-11-24.csv'
COVERAGE = ARCHIVE / 'gbis_h404_2026-11-08_to_2026-11-24_coverage.csv'
MATCHES = FOLLOWUP / 'processing/service/h404_trip_check_20261125/terminal_departure_match.csv'
RECHECK = HERE / 'gbis_terminal_recheck.jsonl'
DAYS = ('2026-11-14', '2026-11-21')
DIRECTIONS = {'outbound': (1, 60, 61), 'inbound': (61, 123, 124)}
MODEL_GAP = {'suwon': 2, 'bio': 15}
EVENT_FIELDS = ('infotm', 'routeId', 'vehId', 'routeSeq', 'runSeq', 'staOrder',
                'stationId', 'arrivalDate', 'depatureDate', 'RArrivalDate', 'density')


def read_rows(path):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        yield from csv.DictReader(stream)


def write_rows(name, rows):
    path = HERE / name
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return path


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def minutes(start, end):
    return int((datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds() / 60)


def load_events():
    coverage = {}
    for row in read_rows(COVERAGE):
        if row['service_date'] in DAYS:
            key = row['service_date'], int(row['stop_sequence'])
            assert key not in coverage and row['route_id'] == '233000378'
            assert row['status'] == 'events_returned' and row['result_code'] == '0'
            coverage[key] = int(row['event_count'])
    assert set(coverage) == {(day, order) for day in DAYS for order in range(1, 125)}

    stops_by_run = defaultdict(dict)
    source_counts = Counter()
    for row in read_rows(EVENTS):
        day = row['service_date']
        if day not in DAYS:
            continue
        assert row['infotm'] == day.replace('-', '') and row['routeId'] == '233000378'
        key = day, row['vehId'], int(row['routeSeq'])
        order = int(row['staOrder'])
        assert order not in stops_by_run[key] and row['vehId']
        for stamp in (row['arrivalDate'], row['depatureDate']):
            if stamp:
                assert (datetime.fromisoformat(stamp).date() - date.fromisoformat(day)).days in (0, 1)
        stops_by_run[key][order] = row
        source_counts[day, order] += 1
    assert source_counts == coverage
    for key, stops in stops_by_run.items():
        times = [stops[order][field] for order in sorted(stops)
                 for field in ('arrivalDate', 'depatureDate') if stops[order][field]]
        assert times == sorted(times), key
    return stops_by_run, source_counts


def check_terminal_requery(stops_by_run):
    def event_values(row):
        return tuple(str(row[field]) if row.get(field) is not None else '' for field in EVENT_FIELDS)

    results = []
    for line in RECHECK.read_text(encoding='utf-8').splitlines():
        query = json.loads(line)
        response = query['response']['response']
        day, order = query['day'], query['sequence']
        assert query['status'] == 200 and response['msgHeader']['resultCode'] == 0
        observed = Counter(event_values(row) for row in response['msgBody']['pastArrivalList'])
        archived = Counter(event_values(stops[order]) for key, stops in stops_by_run.items()
                           if key[0] == day and order in stops)
        assert observed == archived, (day, order)
        results.append(dict(day=day, sequence=order, identical_rows=observed.total(),
                            query_time_kst=response['msgHeader']['queryTime']))
    assert len(results) == 6
    assert {(r['day'], r['sequence']) for r in results} == {(day, seq) for day in DAYS for seq in (1, 61, 124)}
    return results


def compare_publish(stops_by_run):
    rows = []
    linked = {}
    for source in read_rows(MATCHES):
        day = source['service_date']
        if day not in DAYS:
            continue
        direction = source['direction']
        route_seq = int(source['route_sequence']) if source['route_sequence'] else None
        veh = source['vehicle_id']
        origin = int(source['terminal_sequence'])
        next_stop = stops_by_run[day, veh, route_seq].get(origin + 1, {}) if veh else {}
        recorded = source['observed_departure_kst'][:16]
        if recorded:
            assert stops_by_run[day, veh, route_seq][origin]['depatureDate'] == recorded
        row = dict(service_date=day, direction=direction, terminal_sequence=origin,
                   posted_departure_kst=source['posted_departure_kst'][:16],
                   posted_note=source['posted_note'], vehicle_id=veh, route_sequence=route_seq,
                   gbis_terminal_departure_kst=recorded,
                   next_stop_sequence=origin + 1, next_stop_arrival_kst=next_stop.get('arrivalDate', ''),
                   match_status=source['status'], operation_status='unconfirmed')
        rows.append(row)
        if source['status'] == 'linked_departure':
            linked[day, veh, route_seq, direction] = row

    # A published minute between two adjacent GBIS records can identify a candidate.
    # Preserve both original records and require a one-to-one match among unmatched rows.
    unmatched_plans = [row for row in rows if row['match_status'] == 'no_anchor_in_window']
    unmatched_logs = [row for row in rows if row['match_status'] == 'unlinked_departure']
    candidates = []
    for plan in unmatched_plans:
        for log in unmatched_logs:
            same_direction = (plan['service_date'], plan['direction']) == (log['service_date'], log['direction'])
            if same_direction and log['gbis_terminal_departure_kst'] <= plan['posted_departure_kst'] <= log['next_stop_arrival_kst']:
                candidates.append((plan, log))

    counts = Counter(id(row) for pair in candidates for row in pair)
    used = set()
    for plan, log in candidates:
        if counts[id(plan)] == counts[id(log)] == 1:
            for field in ('vehicle_id', 'route_sequence', 'gbis_terminal_departure_kst', 'next_stop_arrival_kst'):
                plan[field] = log[field]
            plan['match_status'] = 'between_adjacent_records_candidate'
            linked[plan['service_date'], plan['vehicle_id'], plan['route_sequence'], plan['direction']] = plan
            used.add(id(log))
    return [row for row in rows if id(row) not in used], linked


def build_legs(stops_by_run, published):
    legs = []
    for (day, vehicle, route_seq), stops in sorted(stops_by_run.items()):
        for direction, (origin, prior_terminal, destination) in DIRECTIONS.items():
            departure = stops.get(origin, {}).get('depatureDate', '')
            indices = [order for order in stops if (origin < order <= destination)]
            if not departure and not (direction == 'inbound' and any(order > 61 for order in indices)):
                continue
            record = published.get((day, vehicle, route_seq, direction), {})
            arrival = stops.get(destination, {}).get('arrivalDate', '')
            legs.append(dict(service_date=day, vehicle_id=vehicle, route_sequence=route_seq,
                             direction=direction, posted_departure_kst=record.get('posted_departure_kst', ''),
                             published_match_status=record.get('match_status', ''),
                             published_note=record.get('posted_note', ''),
                             origin_sequence=origin, gbis_departure_kst=departure,
                             next_stop_arrival_kst=stops.get(origin + 1, {}).get('arrivalDate', ''),
                             destination_sequence=destination, gbis_arrival_kst=arrival,
                             prior_stop_sequence=prior_terminal,
                             prior_stop_departure_kst=stops.get(prior_terminal, {}).get('depatureDate', ''),
                             missing_sequences=' '.join(str(order) for order in range(origin, destination + 1)
                                                        if order not in stops),
                             evidence_status='terminal_timestamps_available' if departure and arrival
                             else 'terminal_record_incomplete'))
    return sorted(legs, key=lambda leg: (leg['service_date'], leg['vehicle_id'],
                                        leg['route_sequence'], leg['origin_sequence']))


def build_gaps(legs):
    by_vehicle = defaultdict(list)
    for leg in legs:
        by_vehicle[leg['service_date'], leg['vehicle_id']].append(leg)
    gaps = []
    for (day, vehicle), ordered_legs in by_vehicle.items():
        for current, following in zip(ordered_legs, ordered_legs[1:] + [None], strict=True):
            inbound = current['direction'] == 'inbound'
            terminal = 'bio' if inbound else 'suwon'
            expected_run = current['route_sequence'] + int(inbound)
            arrival = current['gbis_arrival_kst']
            departure, gap, arrival_previous_stop_gap, next_stop_delay = '', None, None, None
            if current['published_note']:
                status = 'published_end_at_suwon'
            elif following is None:
                status = 'no_following_leg_observed'
            elif following['direction'] == current['direction'] or following['route_sequence'] != expected_run:
                status = 'connection_unresolved'
            else:
                departure = following['gbis_departure_kst']
                status = 'terminal_record_incomplete'
                if arrival and departure:
                    gap = minutes(arrival, departure)
                    assert gap >= 0
                    status = 'gbis_gap_available'
                if current['prior_stop_departure_kst'] and departure:
                    arrival_previous_stop_gap = minutes(current['prior_stop_departure_kst'], departure)
                if departure and following['next_stop_arrival_kst']:
                    next_stop_delay = minutes(departure, following['next_stop_arrival_kst'])
            gaps.append(dict(service_date=day, vehicle_id=vehicle, terminal=terminal,
                             from_route_sequence=current['route_sequence'], from_direction=current['direction'],
                             to_route_sequence=following['route_sequence'] if following else None,
                             to_direction=following['direction'] if following else '',
                             gbis_arrival_kst=arrival, gbis_next_departure_kst=departure,
                             gbis_gap_minutes=gap, prior_stop_departure_to_next_departure_minutes=arrival_previous_stop_gap,
                             next_departure_to_next_stop_arrival_minutes=next_stop_delay,
                             current_model_gap_minutes=MODEL_GAP[terminal], status=status))
    return gaps


def summarize(source_counts, plans, legs, gaps):
    for day in DAYS:
        day_legs = [leg for leg in legs if leg['service_date'] == day]
        day_plans = [plan for plan in plans if plan['service_date'] == day]
        first_leg = {}
        for leg in day_legs:
            first_leg.setdefault(leg['vehicle_id'], leg['direction'])
        profile = dict(service_date=day, rows=sum(count for (date, _), count in source_counts.items() if date == day),
                       queries=124, vehicles=len(first_leg), first_observed_leg_direction=dict(Counter(first_leg.values())),
                       leg_counts=dict(Counter(leg['direction'] for leg in day_legs)),
                       published_match_counts={direction: dict(Counter(plan['match_status'] for plan in day_plans
                                                                     if plan['direction'] == direction))
                                               for direction in DIRECTIONS},
                       gbis_gap_by_terminal={})
        for terminal, threshold in MODEL_GAP.items():
            terminal_rows = [r for r in gaps if (r['service_date'], r['terminal']) == (day, terminal)]
            sample = [r['gbis_gap_minutes'] for r in terminal_rows if r['gbis_gap_minutes'] is not None]
            profile['gbis_gap_by_terminal'][terminal] = dict(count=len(sample), min=min(sample), median=median(sample),
                                                             max=max(sample), below_model_gap=sum(v < threshold for v in sample),
                                                             equal_to_model_gap=sample.count(threshold),
                                                             above_model_gap=sum(v > threshold for v in sample),
                                                             status_counts=dict(Counter(r['status'] for r in terminal_rows)))
        yield profile


def main():
    stops_by_run, source_counts = load_events()
    recheck = check_terminal_requery(stops_by_run)
    plans, published = compare_publish(stops_by_run)
    legs = build_legs(stops_by_run, published)
    gaps = build_gaps(legs)
    assert len(legs) == len(gaps) == 84
    assert sum(bool(row['posted_departure_kst']) for row in plans) == 88
    assert sum(row['match_status'] == 'between_adjacent_records_candidate' for row in plans) == 6
    outputs = [write_rows('gbis_vehicle_legs.csv', legs), write_rows('gbis_terminal_gaps.csv', gaps),
               write_rows('published_vs_gbis_departures.csv', plans)]
    report = {'inputs': {p.name: fingerprint(p) for p in (EVENTS, COVERAGE, MATCHES, RECHECK)},
              'outputs': {p.name: fingerprint(p) for p in outputs},
              'terminal_requeries': recheck,
              'days': list(summarize(source_counts, plans, legs, gaps))}
    (HERE / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
