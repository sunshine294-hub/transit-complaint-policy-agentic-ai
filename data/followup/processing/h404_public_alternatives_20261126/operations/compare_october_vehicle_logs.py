"""Summarize October H404 Saturday location polls without exporting vehicle identifiers."""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from statistics import median


HERE = Path(__file__).resolve().parent
DAY_SUFFIXES = ('20261003', '20261010', '20261017', '20261024')
SOURCES = {'gbis': 'vehId', 'tago': 'vehicle'}


def load_rows(path, encoding):
    with path.open(encoding=encoding, newline='') as stream:
        return list(csv.DictReader(stream))


def save_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def summarize_source(rows, source, key, labels):
    source_rows = [row for row in rows if row['source'] == source]
    poll_times = sorted({row['ts'] for row in source_rows})
    active = defaultdict(set)
    sightings = defaultdict(list)
    for row in source_rows:
        reported = active[row['ts']]
        vehicle = row[key]
        if vehicle in ('', '(none)', '(error)'):
            continue
        reported.add(vehicle)
        sightings[labels[vehicle]].append(row)
    peak = max(map(len, active.values()))
    latest = [stamp for stamp in poll_times if len(active[stamp]) == peak]
    spacings = [(datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds()
                for a, b in zip(poll_times, poll_times[1:])]
    result = dict(service_date=poll_times[0][:10], source=source, rows=len(source_rows),
                  poll_count=len(poll_times), start_kst=poll_times[0], end_kst=poll_times[-1],
                  median_poll_gap_seconds=median(spacings), max_poll_gap_seconds=max(spacings),
                  polls_without_vehicle_identifiers=sum(not vehicles for vehicles in active.values()),
                  error_polls=sum(row['vehicle'] == '(error)' for row in source_rows),
                  observed_vehicle_count=len(sightings),
                  max_vehicle_count_one_poll=peak, polls_at_max_vehicle_count=len(latest),
                  first_max_count_poll_kst=latest[0])
    activity = []
    for token, records in sorted(sightings.items()):
        records.sort(key=lambda row: row['ts'])
        first, last = records[0], records[-1]
        assert all(int(row['seq']) >= 1 for row in records if row['seq'])
        activity.append(dict(service_date=result['service_date'], source=source, vehicle_code=token,
                             observations=len(records), first_kst=first['ts'], first_stop_sequence=first['seq'],
                             last_kst=last['ts'], last_stop_sequence=last['seq']))
    return result, activity, active


def summarize_day(rows):
    gbis_rows = [row for row in rows if row['source'] == 'gbis' and row['vehId']]
    ids_by_sign = defaultdict(set)
    signs_by_id = defaultdict(set)
    first_seen = {}
    for row in gbis_rows:
        ids_by_sign[row['vehicle']].add(row['vehId'])
        signs_by_id[row['vehId']].add(row['vehicle'])
        first_seen.setdefault(row['vehId'], row['ts'])
    assert set(map(len, ids_by_sign.values())) == set(map(len, signs_by_id.values())) == {1}
    labels_by_gbis = {vehicle: f'V{ordinal:02}' for ordinal, vehicle in
                      enumerate(sorted(first_seen, key=first_seen.__getitem__), start=1)}
    labels_by_tago = {sign: labels_by_gbis[next(iter(vehicles))] for sign, vehicles in ids_by_sign.items()}
    assert {row['vehicle'] for row in rows if row['source'] == 'tago'
            and row['vehicle'] not in ('', '(none)', '(error)')} == set(labels_by_tago)
    summaries, activity, seen = [], [], {}
    for source, labels in (('gbis', labels_by_gbis), ('tago', labels_by_tago)):
        summary, source_activity, active = summarize_source(rows, source, SOURCES[source], labels)
        summaries.append(summary)
        activity.extend(source_activity)
        seen[source] = {stamp: {labels[vehicle] for vehicle in vehicles}
                        for stamp, vehicles in active.items()}
    assert set(seen['tago']) == set(seen['gbis'])
    overlapping_polls = sum(seen['tago'][stamp] == seen['gbis'][stamp] for stamp in seen['gbis'])
    for summary in summaries:
        summary['same_vehicle_set_polls_both_sources'] = overlapping_polls
    return summaries, activity


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('log_directory', type=Path, help='Capstone H404 location archive directory')
    parser.add_argument('license_csv', type=Path, help='Public Hwaseong 2026-02-01 license CSV')
    args = parser.parse_args()
    summaries, activity, source_hashes = [], [], {}
    for day_suffix in DAY_SUFFIXES:
        (source,) = args.log_directory.glob(f'H404_*{day_suffix}.csv')
        rows = load_rows(source, 'utf-8-sig')
        assert {row['ts'][:10].replace('-', '') for row in rows} == {day_suffix}
        assert {row['source'] for row in rows} == set(SOURCES)
        daily, identifiers = summarize_day(rows)
        summaries.extend(daily)
        activity.extend(identifiers)
        source_hashes[source.name] = sha256(source)

    license_rows = load_rows(args.license_csv, 'cp949')
    (h404,) = [row for row in license_rows if row['노선번호'].strip().removesuffix('번') == 'H404']
    assert h404['운행업체'] == '화성도시공사' and h404['인가대수'] == '5'
    assert h404['기점'] == '바이오단지종점' and '수원역환승센터' in h404['종점']
    output_license = {'source_basis_date': '2026-02-01', 'source_url': 'https://www.data.go.kr/data/15041828/fileData.do', **h404}
    source_hashes[args.license_csv.name] = sha256(args.license_csv)
    outputs = {'october_saturday_vehicles.csv': summaries, 'october_vehicle_first_last.csv': activity,
               'hwaseong_h404_license_20260201.csv': [output_license]}
    assert len(license_rows) == 169
    assert [row['observed_vehicle_count'] for row in summaries] == [5, 5, 5, 5, 6, 6, 5, 5]
    assert all(row['max_vehicle_count_one_poll'] == 5 for row in summaries)
    for filename, output in outputs.items():
        save_csv(HERE / filename, output)
    evidence = {'sources_sha256': source_hashes, 'public_license_rows': len(license_rows),
                'h404_licensed_20260201': int(h404['인가대수']), 'source_summaries': summaries,
                'output_sha256': {filename: sha256(HERE / filename) for filename in outputs}}
    (HERE / 'verification.json').write_text(json.dumps(evidence, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
