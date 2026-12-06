"""Independently compare exported H404 values against every saved source-table cell."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

from bs4 import BeautifulSoup

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]


def read(name):
    with (OUT / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


for item in json.loads((OUT / 'source_manifest.json').read_text(encoding='utf-8')):
    assert hashlib.sha256((ROOT / item['path']).read_bytes()).hexdigest() == item['sha256']
rows = read('h404_stop_hour_onboard_20261114_to_17.csv')
new = read('new_h404_stop_hour_onboard_20261115_to_17.csv')
assert len(rows) == 11904 and len(new) == 8928
assert {r['service_date_requested'] for r in new} == {'2026-11-15', '2026-11-16', '2026-11-17'}
assert len({(r['service_date_requested'], r['stcis_stop_sequence'], r['hour_start_kst']) for r in rows}) == len(rows)
lookup = {(r['source_file'], int(r['stcis_stop_sequence']), r['hour_start_kst']): r for r in rows}
for filename in {r['source_file'] for r in rows}:
    soup = BeautifulSoup((OUT / filename).read_bytes(), 'html.parser')
    hours = [cell.get_text(strip=True) for cell in soup.select('#divHeader .tableHeader')]
    metadata = [list(node.stripped_strings) for node in soup.select('#firstcol tr')]
    values = soup.select('#table_div tr#firstTr')
    assert len(values) == 124 and len(hours) == 24
    for seq, line in enumerate(values):
        cells = line.select('td')
        assert len(cells) == 24 and int(metadata[seq][-2]) == seq
        for hour, cell in zip(hours, cells):
            output = lookup[(filename, seq, hour)]
            assert int(output['onboard_reported_people']) == int(cell.get_text(strip=True).replace(',', ''))
            assert output['stcis_stop_name'] == metadata[seq][-1]
            assert int(output['gbis_stop_sequence']) == seq + 1
            assert not output['boardings'] and not output['alightings'] and not output['vehicle_or_trip_id']
control = ROOT / 'data/followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_by_stop_hour_20261114_21.csv'
with control.open(encoding='utf-8-sig') as stream:
    old = {(r['service_date'], r['stcis_stop_sequence'], r['hour_start_kst']): int(r['onboard_reported_people']) for r in csv.DictReader(stream)}
for row in rows:
    key = row['service_date_requested'], row['stcis_stop_sequence'], row['hour_start_kst']
    if row['novelty'] == 'existing_cell_revalidated':
        assert key in old and old[key] == int(row['onboard_reported_people'])
    else:
        assert key not in old
coverage = read('query_coverage.csv')
no_data = {r['service_date_requested'] for r in coverage if r['status'] == 'no_data_returned'}
assert not no_data.intersection({r['service_date_requested'] for r in rows})
for row in rows:
    if row['name_match_status'] != 'exact':
        assert row['gbis_stop_sequence'] == '63' and row['provider_name_nonboarding_flag'] == '1'
context = read('same_date_demand_service_context.csv')
assert len(context) == len(rows)
for row in context:
    assert not row['actual_trip_passengers'] and not row['actual_boardings'] and not row['actual_alightings']
    if int(row['hour_start_kst']) < 4:
        assert row['gbis_event_rows_same_clock_hour'] == ''
matrix_hashes = {}
for day in sorted({r['service_date_requested'] for r in rows}):
    matrix = [int(r['onboard_reported_people']) for r in rows if r['service_date_requested'] == day]
    assert len(matrix) == 2976
    matrix_hashes[day] = hashlib.sha256(json.dumps(matrix, separators=(',', ':')).encode()).hexdigest()
assert len(set(matrix_hashes.values())) == 4
summary = dict(status='PASS', value_matrix_sha256_by_requested_date=matrix_hashes, requested_date_visible_in_result_header=False, distinct_value_matrices=True, source_table_cells_verified=len(rows), novel_source_cells=len(new),
               existing_positive_control_cells_reproduced=sum(r['novelty']=='existing_cell_revalidated' for r in rows),
               dates=sorted({r['service_date_requested'] for r in rows}), no_data_dates=sorted(no_data),
               baseline_date_value_counts=dict(Counter(r['service_date_requested'] for r in rows)),
               raw_zeros_preserved=sum(r['onboard_reported_people']=='0' for r in rows),
               route_stop_hour_boarding_records_acquired=0, trip_level_passenger_records_acquired=0,
               exact_aggregation_formula_verified=False, after_change_passenger_effect_validation_possible=False)
(OUT / 'independent_verification.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
print(json.dumps(summary, indent=2))
