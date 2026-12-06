"""Crosswalk 2024-10 MOIS legal-area counts to the current Manse-gu codes."""

import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook


HERE = Path(__file__).resolve().parent
OLD = HERE / 'mois_hwaseong_legal_area_population_age_202410.source.csv'
OLD_TOWNS = HERE / 'mois_hwaseong_admin_town_population_age_202410.source.csv'
CURRENT = HERE / 'mois_manse_gu_legal_area_population_age_202610.csv'
CROSSWALK = HERE / 'mois_hwaseong_administrative_code_changes_2026-02-01.xlsx'
AREA_OUTPUT = HERE / 'manse_gu_mois_legal_area_age65_202410.csv'
TOWN_OUTPUT = HERE / 'manse_gu_mois_town_age65_202410.csv'


def read_population(path, month, area_column='법정구역'):
    prefix = f'{month}_계_'
    age_columns = [f'{prefix}{age}세' for age in range(101)]
    age_columns[-1] = f'{prefix}100세 이상'
    records = {}
    with path.open(encoding='cp949', newline='') as stream:
        for row in csv.DictReader(stream):
            district, code = re.fullmatch(r'(.*?)\s*\(([0-9]{10})\)', row[area_column]).groups()
            total = int(row[f'{prefix}총인구수'].replace(',', ''))
            ages = [int(row[column].replace(',', '')) for column in age_columns]
            if total != sum(ages) or code in records:
                raise ValueError(f'Invalid population record in {path.name}: {code}')
            records[code] = {'district': district, 'total': total, 'age65': sum(ages[65:])}
    return records


def manse_code_mapping():
    mapping = {}
    workbook = load_workbook(CROSSWALK, read_only=True, data_only=True)
    manse = False
    try:
        for row in workbook.active.iter_rows(min_row=4, values_only=True):
            if row[4]:
                manse = '(41591)' in row[4]
            if manse and isinstance(row[3], int) and isinstance(row[9], int):
                current_code = f'41591{row[9]:05d}'
                if current_code in mapping:
                    raise ValueError(f'Duplicate new legal-area code: {current_code}')
                mapping[current_code] = f'41590{row[3]:05d}'
    finally:
        workbook.close()
    # MOIS renamed 사곳리 to 사곶리 on 2025-05-13, before the 2026 split.
    if mapping.get('4159133032') != '4159035033':
        raise ValueError('Unexpected pre-split code for 사곶리')
    mapping['4159133032'] = '4159035028'
    return mapping


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main():
    historical = read_population(OLD, '2024년10월')
    current = read_population(CURRENT, '2026년10월')
    mapping = manse_code_mapping()
    city_total = historical.pop('4159000000')
    current.pop('4159100000')
    if (len(historical) != 194 or len(current) != 120
            or not set(current) <= set(mapping)
            or not {mapping[code] for code in current} <= set(historical)
            or len({mapping[code] for code in current}) != len(current)):
        raise ValueError('Unexpected 2024–2026 legal-area crosswalk coverage')
    city_legal_area_sums = {key: sum(row[key] for row in historical.values())
                            for key in ('total', 'age65')}

    areas, towns = [], defaultdict(list)
    for new_code, current_row in sorted(current.items()):
        old_code = mapping[new_code]
        old_row = historical[old_code]
        town = current_row['district'].split('만세구 ', 1)[1].split()[0]
        total, older = old_row['total'], old_row['age65']
        row = {
            'reference_month': '2024-10',
            'manse_gu_town': town,
            'legal_area_code_2024': old_code,
            'legal_area_name_2024': old_row['district'],
            'legal_area_code_2026': new_code,
            'legal_area_name_2026': current_row['district'],
            'resident_population': total,
            'resident_age65_plus': older,
            'resident_age65_plus_share_pct': round(100 * older / total, 6) if total else '',
        }
        areas.append(row)
        towns[town].append(row)

    source_towns = read_population(OLD_TOWNS, '2024년10월', '행정구역')
    town_city = source_towns['4159000000']
    if any(town_city[key] != city_total[key] for key in ('total', 'age65')):
        raise ValueError('Two MOIS source files disagree on the Hwaseong city total')
    source_towns = {record['district'].split()[-1]: record for record in source_towns.values()}
    if len(towns) != 10 or not towns.keys() <= source_towns.keys():
        raise ValueError('Unexpected Manse-gu town coverage')

    town_rows = []
    for town, rows in sorted(towns.items()):
        legal_total = sum(row['resident_population'] for row in rows)
        legal_older = sum(row['resident_age65_plus'] for row in rows)
        total, older = source_towns[town]['total'], source_towns[town]['age65']
        if older != legal_older:
            raise ValueError(f'MOIS legal-area 65+ counts differ from the published town: {town}')
        town_rows.append({
            'reference_month': '2024-10',
            'manse_gu_town': town,
            'legal_area_count': len(rows),
            'resident_population': total,
            'resident_age65_plus': older,
            'resident_age65_plus_share_pct': round(100 * older / total, 6) if total else '',
            'legal_area_resident_sum': legal_total,
            'legal_area_age65_plus_sum': legal_older,
            'town_minus_legal_area_resident_sum': total - legal_total,
        })
    write_csv(AREA_OUTPUT, areas)
    write_csv(TOWN_OUTPUT, town_rows)
    print(json.dumps({
        'source_sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in (OLD, OLD_TOWNS, CROSSWALK, CURRENT)},
        'hwaseong_source_legal_areas': len(historical),
        'hwaseong_source_city_total': city_total,
        'hwaseong_source_legal_area_sums': city_legal_area_sums,
        'manse_corresponding_legal_areas': len(areas),
        'manse_corresponding_towns': len(towns),
        'manse_corresponding_town_total': sum(row['resident_population'] for row in town_rows),
        'manse_corresponding_legal_area_total': sum(row['resident_population'] for row in areas),
        'manse_corresponding_age65_plus': sum(row['resident_age65_plus'] for row in town_rows),
        'output_sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in (AREA_OUTPUT, TOWN_OUTPUT)},
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
