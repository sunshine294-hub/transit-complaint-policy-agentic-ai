"""Extend the existing Manse-gu representative-stop sample to the GBIS capture period."""

import argparse
from datetime import date, timedelta

from collect_gbis import DATA, HERE, KEYS, capture, key_of, records

BASE_SAMPLE = DATA / 'followup/service/gbis_route_sample_20261121_22_24.jsonl'
DATES = tuple((date(2026, 11, 8) + timedelta(days=i)).isoformat() for i in range(17))
EXISTING = (
    HERE / 'gbis_h404_2026-11-08_to_2026-11-24.jsonl',
    HERE / 'gbis_connections_2026-11-08_to_2026-11-24.jsonl',
)


def sample_and_archive():
    selected = {}
    archive = {}
    for saved in records(BASE_SAMPLE):
        stop = (saved['route_id'], saved['station_id'], str(saved['stop_sequence']))
        key = (*stop, saved['service_date'])
        selected[stop] = saved['station_name']
        # The earlier Manse capture saved a subset of fields. Preserve that
        # representation and identify this derived response explicitly.
        events = [dict(event, routeId=stop[0], stationId=stop[1], staOrder=stop[2])
                  for event in saved['events']]
        payload = {'response': {
            'msgHeader': {'resultCode': saved['result_code'], 'resultMessage': saved.get('result_message'),
                          'queryTime': saved.get('api_query_time_kst')},
            'msgBody': {'pastArrivalList': events},
        }}
        archive[key] = dict(
            zip(KEYS, key), station_name=saved['station_name'], url=saved['source_url'], payload=payload,
            fetched_at_kst=saved.get('requested_at_kst'), http_status=saved.get('http_status'),
            source_archive=BASE_SAMPLE.relative_to(DATA).as_posix(),
            source_format='selected_fields',
            source_record=saved,
        )
    assert len(selected) == 155 and len({stop[0] for stop in selected}) == 155
    for path in EXISTING:
        for row in records(path):
            key = key_of(row)
            if key[:3] in selected and not row.get('error'):
                archive[key] = dict(row, source_archive=row.get('source_archive') or path.relative_to(DATA).as_posix(),
                                    station_name=selected[key[:3]])
    return selected, archive


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inventory-only', action='store_true')
    args = parser.parse_args()
    selected, archive = sample_and_archive()
    tasks = {(*stop, day): selected[stop] for day in DATES for stop in sorted(selected)}
    print(f'{len(selected)} stops, {len(DATES)} days, {len(tasks)} queries, {len(set(tasks) & archive.keys())} reusable',
          flush=True)
    if not args.inventory_only:
        capture(HERE / f'gbis_manse_samples_{DATES[0]}_to_{DATES[-1]}.jsonl', tasks, archive)


if __name__ == '__main__':
    main()