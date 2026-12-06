"""Validate public-response identities and derive aggregate-only CSVs."""
import argparse
import csv
import hashlib
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_csv(name, rows, fields):
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main():
    global HERE
    parser = argparse.ArgumentParser()
    parser.add_argument('--run-dir', default='.', help='relative folder produced by probe.py')
    args = parser.parse_args()
    base = HERE
    HERE = (base / args.run_dir).resolve()
    if not HERE.is_relative_to(base):
        raise ValueError('run-dir must remain within the owned STCIS folder')
    requests = [json.loads(line) for line in (HERE / 'requests.jsonl').read_text(encoding='utf-8').splitlines()]
    for record in requests:
        if record.get('file'):
            assert sha(HERE / record['file']) == record['sha256'], record['file']
    route_rows, route_checks = [], []
    for source in sorted(HERE.glob('route_usage_*.source.json')):
        day = re.search(r'\d{4}-\d{2}-\d{2}', source.name)[0]
        data = json.loads(source.read_text(encoding='utf-8'))
        records = data.get('list', [])
        for row in records:
            assert row['routeId'] == '41111014' and row['routeNo'] == 'H404'
            assert row['opratDate'].startswith(day), row
            route_rows.append(dict(service_date=day, date_basis='explicit_opratDate_in_response',
                                   route_name=row['routeNo'], stcis_route_id=row['routeId'],
                                   hour_start_kst=row['tzon'], official_indicator='\ub178\uc120\ubcc4 \uc774\uc6a9\ub7c9',
                                   reported_usage=int(row['ginStf']), source_column='ginStf',
                                   source_file=source.name, row_unit='route_date_hour_aggregate',
                                   individual_passenger_record=False))
        route_checks.append(dict(service_date=day, response_rows=len(records),
                                 status='aggregate_values_returned' if records else 'no_rows_returned',
                                 reported_usage_sum=sum(int(r['ginStf']) for r in records) if records else None,
                                 date_and_route_identity_verified_in_response=bool(records)))
    assert len({(r['service_date'], r['hour_start_kst']) for r in route_rows}) == len(route_rows)
    write_csv('h404_route_hour_usage_20261114_16.csv', route_rows, list(route_rows[0]))
    od_rows = []
    od_requests = [r for r in requests if r.get('file', '').startswith('emd_OD_')]
    expected_origins = {'4159125600': ('\ub0a8\uc591\uc74d', 'namyang'), '4159131000': ('\ub9c8\ub3c4\uba74', 'mado')}
    for record in od_requests:
        original_file = HERE / record['file']
        origin_key = record['parameters']['searchStgptZoneEmd'].split('_')[0]
        expected, slug = expected_origins[origin_key]
        short_name = f'od_{slug}_to_seodun_20261114.source.html'
        (HERE / short_name).write_bytes(original_file.read_bytes())
        soup = BeautifulSoup(original_file.read_bytes(), 'html.parser')
        data_rows = [[c.get_text(' ', strip=True) for c in tr.select('td')]
                     for tr in soup.select('tr')]
        data_rows = [r for r in data_rows if r and r[0].startswith('2026-11-14')]
        assert len(data_rows) == 1
        row = data_rows[0]
        assert len(row) == 10 and row[3] == expected and row[6] == '\uc11c\ub454\ub3d9'
        assert not record['parameters'].get('routeId')
        od_rows.append(dict(service_date='2026-11-14', date_basis='explicit_date_in_response',
                            origin_name=row[3], origin_provider_key=record['parameters']['searchStgptZoneEmd'],
                            destination_name=row[6], destination_provider_key='4111313100',
                            reported_trips=int(row[7].replace(',', '')),
                            reported_travel_time_minutes=float(row[8].replace(',', '')),
                            reported_travel_distance_m=int(row[9].replace(',', '')),
                            transport_scope='public_general_bus_and_urban_rail_indicator_all_routes',
                            unit='town_to_town_date_aggregate', h404_specific=False,
                            raw_tag_or_inferred_alight='not_disclosed_in_response',
                            time_distance_aggregation_formula='not_verified', source_file=short_name,
                            source_sha256=sha(HERE / short_name)))
    assert len(od_rows) == 2
    write_csv('town_OD_to_seodun_20261114.csv', od_rows, list(od_rows[0]))
    exports = []
    for source in sorted(HERE.glob('stop_*.export.bin')):
        rows = list(csv.reader(io.StringIO(source.read_bytes().decode('cp949'))))
        data_rows = rows[1:]
        requested_date = re.search(r'\d{4}-\d{2}-\d{2}', source.name)[0]
        matches = [r for r in data_rows if r and '\uc218\uc6d0\uc5ed' in r[0] and r[2].startswith(requested_date)]
        assert not matches
        exports.append(dict(source_file=source.name, encoding='CP949', actual_format='CSV',
                            data_rows=len(data_rows), actual_station_names=sorted({r[0] for r in data_rows}),
                            actual_dates=[r[2] for r in data_rows], requested_station_ARS='02985',
                            requested_date=requested_date, matching_requested_rows=0,
                            verdict='excluded_filter_mismatch_response', source_sha256=sha(source)))
    station_reports = []
    for source in sorted(HERE.glob('stop_*.source.html')):
        text = BeautifulSoup(source.read_bytes(), 'html.parser').get_text(' ', strip=True)
        assert '\uc774\uc804\uc73c\ub85c \ub3cc\uc544\uac00\uae30' in text
        station_reports.append(dict(source_file=source.name, status='generic_error_page_not_data',
                                    body_text=text, sha256=sha(source)))
    meta = {tab: json.loads((HERE / f'meta_{tab}.source.json').read_text(encoding='utf-8'))['listIndiInfo']
            for tab in ('IC0307', 'IC0308', 'IC0306', 'IC0401', 'IC0402')}
    hw = json.loads((HERE / 'hwaseong_group_emd_picker.source.json').read_text(encoding='utf-8'))['listZoneEmd']
    report = dict(
        built_utc=datetime.now(timezone.utc).isoformat(), method='public_UI_and_its_normal_endpoints_no_application_no_login',
        actual_public_functions_tested=['route_hour_usage_pivot', 'station_picker', 'station_usage_report',
                                        'station_usage_export', 'district_OD_report', 'town_OD_report',
                                        'dated_region_and_town_pickers'],
        request_count=len(requests), request_log='requests.jsonl', source_hashes_verified=True,
        official_indicator_metadata=meta, route_checks=route_checks,
        town_OD_rows=od_rows, station_usage_queries=station_reports, station_export_checks=exports,
        old_hwaseong_city_only_emd_picker_rows=0, grouped_hwaseong_emd_picker_rows=len(hw),
        provider_town_classification_examples=[r for r in hw if r['zoneNm'] in ('\ub0a8\uc591\uc74d', '\ub9c8\ub3c4\uba74', '\ube44\ubd09\uba74')],
        administrative_scope_note='retain provider codes; do not equate city-only historical key with current grouped key',
        route_stop_cross_indicator_public_UI_found=False,
        stop_pair_OD_public_UI_found=False, individual_card_records_acquired=0,
        raw_alight_vs_inferred_definition_verified=False,
        conclusion='new_route_hour_usage_and_town_OD_aggregates_acquired_not_individual_boarding_reconstruction',
        outputs={name: sha(HERE / name) for name in ('h404_route_hour_usage_20261114_16.csv', 'town_OD_to_seodun_20261114.csv')},
    )
    (HERE / 'evidence.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'route_checks': route_checks, 'town_OD_rows': len(od_rows),
                      'request_count': len(requests), 'export_filter_mismatch_excluded': len(exports),
                      'individual_card_records_acquired': 0}, ensure_ascii=True))


if __name__ == '__main__':
    main()
