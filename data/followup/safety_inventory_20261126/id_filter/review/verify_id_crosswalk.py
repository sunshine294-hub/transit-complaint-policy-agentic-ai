"""Independent administrative-ID audit; do not modify upstream sources."""
import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from bs4 import BeautifulSoup
from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
DATA = ROOT / 'data'
BASE = DATA / 'followup/safety_inventory_20261126'
XLSX = DATA / 'geography/mois_hwaseong_administrative_code_changes_2026-02-01.xlsx'


def csv_rows(path, encoding='utf-8-sig'):
    with path.open(encoding=encoding, newline='') as handle:
        return list(csv.DictReader(handle))


def write_csv(name, rows):
    with (HERE / name).open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    workbook = load_workbook(XLSX, read_only=True, data_only=True)
    towns = []
    legal_lookup = {}
    is_manse = False
    current_town = ''
    for row_number, row in enumerate(workbook.active.iter_rows(values_only=True), 1):
        if row[4]:
            is_manse = '(41591)' in str(row[4])
        if not is_manse:
            continue
        if row[1] and row[6]:
            old = re.fullmatch(r'(.+?)\s*\((\d{5})\)', str(row[1]))
            new = re.fullmatch(r'(.+?)\s*\((\d{5})\)', str(row[6]))
            if old and new:
                current_town = new.group(1).strip()
                old_adm = '41590' + old.group(2)
                new_adm = '41591' + new.group(2)
                towns.append({
                    'town_name': current_town,
                    'old_administrative_code_10': old_adm,
                    'old_administrative_code_8': old_adm[:8],
                    'new_administrative_code_10': new_adm,
                    'new_administrative_code_8': new_adm[:8],
                    'old_legal_town_code_10': f'41590{int(row[3]):05d}',
                    'new_legal_town_code_10': f'41591{int(row[9]):05d}',
                    'code_change_effective_on': '2026-02-01',
                    'official_workbook_excel_row': row_number,
                })
        if isinstance(row[3], int) and isinstance(row[9], int):
            old_legal = f'41590{row[3]:05d}'
            current_legal = f'41591{row[9]:05d}'
            legal_lookup[old_legal] = {'town': current_town, 'current_legal': current_legal}
    workbook.close()
    if len(towns) != 10:
        raise ValueError(f'Expected 10 towns; got {len(towns)}')
    known_towns = {row['town_name']: row['boundary_adm_cd2'] for row in csv_rows(DATA / 'geography/manse_gu_town_registered_population_2026-10.csv')}
    if {row['town_name']: row['new_administrative_code_10'] for row in towns} != known_towns:
        raise ValueError('Town crosswalk does not agree with current 10-town source')
    # The 2026 change workbook has the 2025 Sagot-ri code (33).
    # The August 2023 GIS can still use pre-renaming code 28: preserve both aliases.
    if legal_lookup.get('4159035033', {}).get('current_legal') != '4159133032':
        raise ValueError('Unexpected Sagot-ri code change')
    legal_lookup['4159035028'] = dict(legal_lookup['4159035033'])
    write_csv('manse_town_administrative_id_crosswalk.csv', towns)

    source = csv_rows(BASE / 'cctv/hwaseong_gis_cctv_20230814.source.csv', 'cp949')
    selected = [row for row in source if row['법정읍면동리'] in legal_lookup]
    published = csv_rows(BASE / 'id_filter/cctv/manse_gu_gis_cctv_20230814_by_legal_area_id.csv')
    selected_ids = {row['관리번호'] for row in selected}
    published_ids = {row['관리번호'] for row in published}
    difference = {
        'independent_only': sorted(selected_ids - published_ids),
        'cctv_output_only': sorted(published_ids - selected_ids),
    }
    if any(difference.values()):
        raise ValueError(f'CCTV ID selection differs: {difference}')
    code_only = sorted(set(row['법정읍면동리'] for row in selected))
    write_csv('cctv_selected_legal_ids_independent.csv', [
        {'source_legal_area_id': code, 'current_legal_area_id': legal_lookup[code]['current_legal'],
         'town_name': legal_lookup[code]['town'],
         'selected_source_records': sum(row['법정읍면동리'] == code for row in selected)}
        for code in code_only
    ])
    summary = {
        'official_workbook_sha256': hashlib.sha256(XLSX.read_bytes()).hexdigest(),
        'town_mapping_count': len(towns),
        'current_town_mapping_matches_existing_boundary_codes': True,
        'independent_legal_lookup_codes_including_town_bases_and_sagot_alias': len(legal_lookup),
        'cctv_source_rows': len(source),
        'cctv_independently_selected_by_official_legal_id': len(selected),
        'cctv_unique_management_ids': len(selected_ids),
        'cctv_published_output_id_difference': difference,
        'cctv_source_codes_matching_current_41591_prefix': sum(row['법정읍면동리'].startswith('41591') for row in source),
        'cctv_source_codes_matching_old_41590_prefix': sum(row['법정읍면동리'].startswith('41590') for row in source),
        'selected_sagot_pre2025_code_4159035028_rows': sum(row['법정읍면동리'] == '4159035028' for row in selected),
        'selected_sagot_post2025_code_4159035033_rows': sum(row['법정읍면동리'] == '4159035033' for row in selected),
        'selected_towns': dict(sorted(Counter(legal_lookup[row['법정읍면동리']]['town'] for row in selected).items())),
    }
    soup = BeautifulSoup((HERE / 'national_standard_institution_id.source.html').read_bytes(), 'html.parser')
    tables = soup.find_all('table')
    summary['national_signal_preview_instt_code_5530000_rows'] = len(tables[1].find_all('tr')) - 1
    summary['national_signal_api_new_institution_id_query_http_status'] = 403
    summary['national_signal_api_new_institution_id_query_response'] = json.loads((HERE / 'national_api_hwaseong_id.source.json').read_bytes())
    probes = []
    for path in HERE.glob('national_signal_ids_page_*.source.json'):
        records = json.loads(path.read_bytes())
        probes.append({
            'file': path.name, 'records': len(records),
            'instt_code_5530000_rows': sum(str(row.get('INSTT_CODE', '')) == '5530000' for row in records),
            'note': 'Partial scan, stopped on orchestrator instruction. Not a complete national inventory.',
        })
    summary['partial_id_downloads'] = probes
    summary['id_semantics'] = {
        '41590': 'Historical Hwaseong geographic-code prefix, includes districts outside present Manse-gu.',
        '41591': 'Current Manse-gu geographic-code prefix, absent from pre-2026 source records.',
        '5530000': 'Hwaseong providing institution code, does not identify Manse-gu facilities.',
        'administrative_vs_legal': 'Different code systems. Saesol-dong administrative and legal town codes differ; do not interchange.',
        'facility_ids': 'Management IDs identify rows/facilities; arbitrary prefixes do not establish district without a geographic crosswalk.',
    }
    (HERE / 'id_review.validation.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: summary[key] for key in ['town_mapping_count', 'cctv_independently_selected_by_official_legal_id', 'cctv_unique_management_ids', 'cctv_source_codes_matching_current_41591_prefix', 'cctv_source_codes_matching_old_41590_prefix', 'national_signal_preview_instt_code_5530000_rows']}, ensure_ascii=True))


if __name__ == '__main__':
    main()
