"""Re-evaluate 44 published or evening-protected legs with the existing fleet allocator."""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path


HERE = Path(__file__).resolve().parent
MODEL = HERE.parents[1] / 'service/h404_saturday_comparison'
sys.path.insert(0, str(MODEL))
from compare import Trip, as_clock, fleet, read_csv, sha256


def verify_initial_inventory(trips, initial, rest):
    for origin in rest:
        departures = [departure for trip, departure, _, _ in trips if trip.direction == origin]
        returns = [arrival + rest[origin] for trip, _, _, arrival in trips
                   if trip.direction != origin and not trip.ends_at_suwon]
        required = max(sum(slot <= departure for slot in departures)
                       - sum(ready <= departure for ready in returns) for departure in departures)
        assert initial[origin] == required


def main():
    existing = MODEL / 'vehicle_blocks.csv'
    legs = defaultdict(list)
    original_assignments = defaultdict(set)
    for row in read_csv(existing):
        if row['scenario'] not in ('published', 'protect_evening'):
            continue
        key = row['scenario'], row['service_date'], row['profile']
        minute = int(row['departure_minute'])
        trip = Trip(row['direction'], int(row['order']), minute, row['ends_at_suwon'] == 'True')
        legs[key].append((trip, minute, None, float(row['arrival_minute'])))
        original_assignments[key].add(row['vehicle'])

    results = []
    for (scenario, day, profile), trips in sorted(legs.items()):
        assert len(trips) == 44
        for bio in (0, 5, 10, 15, 20):
            for suwon in (0, 1, 2, 3, 5):
                rest = {'to_suwon': bio, 'to_bio': suwon}
                initial, chains = fleet(trips, rest)
                verify_initial_inventory(trips, initial, rest)
                if (bio, suwon) == (15, 2):
                    assert len(chains) == len(original_assignments[scenario, day, profile]) == 6
                first_sixth = chains[5][0] if len(chains) >= 6 else None
                results.append(dict(scenario=scenario, service_date=day, profile=profile,
                                    bio_gap_min=bio, suwon_gap_min=suwon, fleet=len(chains),
                                    initial_bio=initial['to_suwon'], initial_suwon=initial['to_bio'],
                                    earliest_sixth_vehicle_departure=as_clock(first_sixth[1]) if first_sixth else '',
                                    sixth_vehicle_first_direction=first_sixth[0].direction if first_sixth else ''))

    assert len(legs) == 8 and len(results) == 200
    path = HERE / 'fleet_terminal_margin_sensitivity.csv'
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
    report = {'input_sha256': sha256(existing), 'output_sha256': sha256(path),
              'conditions': len(results), 'five_vehicle_conditions': sum(r['fleet'] == 5 for r in results)}
    (HERE / 'fleet_sensitivity_verification.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
