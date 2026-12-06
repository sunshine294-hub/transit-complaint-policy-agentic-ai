"""Compare public vehicle and rail status timestamps at the H404 termini."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from statistics import median


HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parents[2] / 'service' / 'new_public_20261125'
SUFFIX = '_2026-11-08_to_2026-11-24.csv'
DATES = ('2026-11-14', '2026-11-21')
BUFFERS = (2, 5, 10)
H404 = '233000378'
LOCAL = (('241244011', '20-3', '42'), ('241244012', '20-4', '62'))


def write_csv(name, rows):
    path = HERE / name
    with path.open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.DictWriter(file, list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return path


def load_rail():
    path = HERE / 'rail_suwon_area_snapshots.source.jsonl'
    requests_by_window = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        row = json.loads(line)
        requests_by_window[row['day'], row['start_minute']] = row
    expected = {(day, start) for day in DATES for start in range(495, 585, 15)}
    if not expected.issubset(requests_by_window) or any(
        not requests_by_window[key]['archive_rows'] for key in expected
    ):
        raise ValueError('Run collect_suwon_rail.py to complete the public archive windows')
    events = {}
    for result in requests_by_window.values():
        for row in result['rows']:
            if row['statnNm'] != '수원' or row['trainSttus'] != '1':
                continue
            stamp = datetime.fromisoformat(row['recptnDt'])
            observed = datetime.fromisoformat(row['collected_at'])
            if not timedelta() <= observed - stamp <= timedelta(minutes=10):
                continue
            direction = {'0': 'up', '1': 'down'}[row['updnLine']]
            key = (result['day'], row['subwayNm'], direction, row['trainNo'], stamp)
            if key not in events or row['collected_at'] < events[key]['first_snapshot_kst']:
                events[key] = dict(
                    service_date=result['day'], line=row['subwayNm'], direction=direction,
                    train_number=row['trainNo'], station_id=row['statnId'], destination=row['statnTnm'],
                    terminates_at_suwon=int(row['statnId'] == row['statnTid']),
                    arrival_status_received_kst=row['recptnDt'], first_snapshot_kst=row['collected_at'],
                    sample_lag_seconds=int((observed - stamp).total_seconds()),
                )
    return sorted(events.values(), key=lambda row: (row['service_date'], row['arrival_status_received_kst'], row['line'])), requests_by_window


def load_buses(path):
    events = defaultdict(set)
    with path.open(encoding='utf-8-sig', newline='') as file:
        for row in csv.DictReader(file):
            if row['service_date'] not in DATES:
                continue
            for kind, column in (('arrival', 'arrivalDate'), ('departure', 'depatureDate')):
                if row[column]:
                    key = (row['service_date'], row['routeId'], row['staOrder'], kind)
                    events[key].add(datetime.fromisoformat(row[column]))
    return {key: sorted(stamps) for key, stamps in events.items()}


def comparisons(day, place, origin, destination, starts, ends, minute_range):
    min_minute, max_minute = minute_range
    for arrival in starts:
        if arrival.date().isoformat() != day or not min_minute <= arrival.hour * 60 + arrival.minute < max_minute:
            continue
        for buffer in BUFFERS:
            ready = arrival + timedelta(minutes=buffer)
            stop = arrival + timedelta(minutes=30)
            later = next((event for event in ends if ready <= event <= stop), None)
            yield dict(
                service_date=day, place=place, arrival_series=origin, departure_or_status_series=destination,
                arrival_reference_kst=arrival.isoformat(sep=' '), assumed_minimum_transfer_minutes=buffer,
                next_eligible_record_kst=later.isoformat(sep=' ') if later else '',
                gap_minutes=round((later - arrival).total_seconds() / 60, 2) if later else '',
                status='candidate_found' if later else 'no_eligible_record_within_30min',
            )


def main():
    rail, coverage = load_rail()
    train_events = defaultdict(list)
    for row in rail:
        key = (row['service_date'], row['line'], row['direction'])
        train_events[key].append((datetime.fromisoformat(row['arrival_status_received_kst']), row['terminates_at_suwon']))
    h404_path = ARCHIVE / f'gbis_h404{SUFFIX}'
    local_path = ARCHIVE / f'gbis_connections{SUFFIX}'
    h404, local = load_buses(h404_path), load_buses(local_path)
    rows = []
    for day in DATES:
        suwon_in = h404[day, H404, '61', 'arrival']
        suwon_out = h404[day, H404, '61', 'departure']
        for key, samples in train_events.items():
            if key[0] != day:
                continue
            name = f'{key[1]} {key[2]} arrival_status'
            arrivals = sorted({stamp for stamp, _ in samples})
            onwards = sorted({stamp for stamp, terminates in samples if not terminates})
            rows.extend(comparisons(day, 'suwon', 'H404 arrival 61', name, suwon_in, onwards, (500, 555)))
            rows.extend(comparisons(day, 'suwon', name, 'H404 departure 61', arrivals, suwon_out, (500, 555)))
        bio_in = h404[day, H404, '124', 'arrival']
        bio_out = h404[day, H404, '1', 'departure']
        for route_id, name, seq in LOCAL:
            arrivals = local[day, route_id, seq, 'arrival']
            departures = local[day, route_id, seq, 'departure']
            rows.extend(comparisons(day, 'bio_valley', 'H404 arrival 124', f'{name} departure {seq}',
                                    bio_in, departures, (505, 705)))
            rows.extend(comparisons(day, 'bio_valley', f'{name} arrival {seq}', 'H404 departure 1',
                                    arrivals, bio_out, (505, 705)))
    groups = defaultdict(list)
    for row in rows:
        key = tuple(row[k] for k in ('service_date', 'place', 'arrival_series', 'departure_or_status_series',
                                     'assumed_minimum_transfer_minutes'))
        if row['gap_minutes'] != '' and not key[-1] <= row['gap_minutes'] <= 30:
            raise ValueError('Connection outside its stated interval')
        groups[key].append(row['gap_minutes'])
    summary = []
    for key, gaps in sorted(groups.items()):
        observed = [gap for gap in gaps if gap != '']
        summary.append(dict(zip(('service_date', 'place', 'arrival_series', 'departure_or_status_series',
                                 'assumed_minimum_transfer_minutes'), key), anchors=len(gaps),
                            candidates=len(observed), median_record_gap_minutes=median(observed) if observed else ''))
    outputs = [write_csv('suwon_rail_arrival_status.csv', rail), write_csv('terminal_connection_windows.csv', rows),
               write_csv('terminal_connection_summary.csv', summary)]
    stats = dict(rail_request_windows=len(coverage), rail_area_snapshot_rows=sum(len(r['rows']) for r in coverage.values()),
                 rail_arrival_status_events=len(rail), rail_events_by_day_line=[dict(service_date=day, line=line, events=n)
                    for (day, line), n in sorted(Counter((r['service_date'], r['line']) for r in rail).items())],
                 cases=len(rows), case_results=Counter(row['status'] for row in rows),
                 source_sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in
                                (HERE / 'rail_suwon_area_snapshots.source.jsonl', h404_path, local_path)},
                 output_sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in outputs})
    (HERE / 'verification.json').write_text(json.dumps(stats, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in stats.items() if not k.endswith('sha256')}, ensure_ascii=False))


if __name__ == '__main__':
    main()
