"""Recheck the saved official GIS archive and signal-source evidence.

This validates source schemas and missing tables; it does not fabricate a
Hwaseong or Manse-gu signal inventory when no facility rows were acquired.
"""

import csv
import hashlib
import io
import json
import zipfile
from pathlib import Path

import pandas as pd
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
SIGNAL_TABLES = {
    'RDL_TRSN_PS': '신호등',
    'RDL_TRSS_PS': '교통신호기',
    'RDT_TRSN_ET': '신호등대장',
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save_json(name, value):
    (HERE / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    archive = HERE / 'hwaseong_gis_20230810.source.zip'
    with zipfile.ZipFile(archive) as bundle:
        if bundle.testzip() is not None:
            raise ValueError('ZIP CRC check failed')
        members = bundle.namelist()
        definition_member = next(n for n in members if n.endswith('시스템정의서_도로.xls'))
        raw = bundle.read(definition_member)
        (HERE / 'hwaseong_gis_road_schema.source.xls').write_bytes(raw)
        workbook = pd.ExcelFile(io.BytesIO(raw))
        table_list = pd.read_excel(workbook, sheet_name=workbook.sheet_names[2], header=None).fillna('')
        table_labels = {}
        for values in table_list.itertuples(index=False, name=None):
            if len(values) > 3 and str(values[3]).startswith(('RDL_', 'RDT_')):
                table_labels[str(values[3])] = str(values[2])
        for table, label in SIGNAL_TABLES.items():
            if table_labels.get(table) != label:
                raise ValueError(f'Unexpected official table name for {table}')
        if table_labels.get('RDL_TFSN_PS') != '교통표지판':
            raise ValueError('Traffic-sign table classification changed')

        definition = pd.read_excel(workbook, sheet_name=workbook.sheet_names[3], header=None).fillna('')
        schema = []
        active = None
        for values in definition.itertuples(index=False, name=None):
            if str(values[0]) == '테이블ID':
                active = str(values[1])
            if active in SIGNAL_TABLES and str(values[1]).replace('_', '').isalnum():
                try:
                    ordinal = int(values[0])
                except (TypeError, ValueError):
                    continue
                schema.append({
                    'table_id': active, 'table_name': SIGNAL_TABLES[active],
                    'ordinal': ordinal, 'column_id': values[1], 'column_name': values[2],
                    'data_type': values[3], 'length': values[4], 'key': values[5],
                    'nullable_source': values[6], 'reference': values[7],
                    'note': values[8],
                })
        if not schema:
            raise ValueError('Signal schema rows not found')
        with (HERE / 'hwaseong_signal_table_schema.csv').open('w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.DictWriter(handle, fieldnames=list(schema[0]))
            writer.writeheader()
            writer.writerows(schema)
        schema_counts = {table: sum(r['table_id'] == table for r in schema) for table in SIGNAL_TABLES}
        if schema_counts != {'RDL_TRSN_PS': 12, 'RDL_TRSS_PS': 53, 'RDT_TRSN_ET': 10}:
            raise ValueError(f'Schema field count changed: {schema_counts}')
        present_signal_tables = [table for table in SIGNAL_TABLES if any(table in n for n in members)]

    searches = {}
    for name in ['hwaseong_standard_search.source.html', 'standard_hwaseong_institution.source.html', 'standard_positive_control.source.html']:
        soup = BeautifulSoup((HERE / name).read_bytes(), 'html.parser')
        tables = soup.find_all('table')
        if len(tables) < 2:
            raise ValueError(f'Missing standard preview table: {name}')
        searches[name] = max(0, len(tables[1].find_all('tr')) - 1)
    if searches['standard_positive_control.source.html'] <= 0:
        raise ValueError('Positive search control failed')

    old_oas = json.loads((HERE / 'old_oas.source.json').read_bytes())
    model = next(value for key, value in old_oas['definitions'].items() if key.endswith('_model'))
    old_properties = model['properties']
    with (HERE / 'historical_hwaseong_signal_api_schema.csv').open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(['column_name', 'source_type'])
        writer.writerows((key, value['type']) for key, value in old_properties.items())
    api_errors = {}
    for name in ['hwaseong_old_api_page_01.source.json', 'hwaseong_old_api_query.source.json']:
        response = json.loads((HERE / name).read_bytes())
        api_errors[name] = response
        if 'data' in response:
            raise ValueError('API returned records: update this evidence report before concluding unavailable')

    metadata = json.loads((HERE / 'gis_download_metadata.source.json').read_bytes())
    road_source = HERE / 'gyeonggi_road_ledger_signals.source.csv'
    parsed_road = list(csv.reader(io.StringIO(road_source.read_bytes().decode('cp949'))))
    road_header = parsed_road[0]
    road_rows = [row for row in parsed_road[1:] if any(value.strip() for value in row)]
    if not road_rows or any(len(row) != len(road_header) for row in road_rows):
        raise ValueError('Invalid road-ledger signal CSV')
    with (HERE / 'gyeonggi_road_ledger_signals.utf8.csv').open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(road_header)
        writer.writerows(road_rows)
    save_json('validation.json', {
        'checked_on': '2026-11-26',
        'actual_hwaseong_signal_facility_records_acquired': False,
        'actual_manse_gu_signal_facility_records_acquired': False,
        'gyeonggi_road_ledger_signals': {
            'source_catalog': 'https://www.data.go.kr/data/15123293/fileData.do',
            'source_download': 'https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do?infId=9P9YYAC2I8R1ALT2TVY433947349&infSeq=1&downloadType=C',
            'source_file': road_source.name,
            'source_bytes': road_source.stat().st_size,
            'source_sha256': digest(road_source),
            'source_encoding': 'cp949',
            'source_columns_preserved': road_header,
            'nonblank_rows': len(road_rows),
            'blank_rows_omitted_from_utf8_conversion': len(parsed_road) - 1 - len(road_rows),
            'exact_duplicate_rows_preserved': len(road_rows) - len({tuple(row) for row in road_rows}),
            'contains_coordinates_or_city_column': False,
            'hwaseong_subset_confirmed': False,
            'manse_gu_subset_confirmed': False,
            'note': 'Routes/segments and relative positions do not establish facility coordinates without a verified road baseline. Duplicate attributes are not proof of duplicate physical facilities.',
        },
        'status': 'partial_schema_and_access_evidence_only',
        'official_gis_catalog': 'https://www.data.go.kr/data/15118266/fileData.do',
        'official_gis_download': 'https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003144492&fileDetailSn=1',
        'gis_catalog_reference_date': metadata['dataSetFileDetailInfo']['stdrDe'],
        'gis_catalog_modified_on': '2026-09-08',
        'archive_bytes': archive.stat().st_size,
        'archive_sha256': digest(archive),
        'archive_crc_all_members_passed': True,
        'archive_members': members,
        'official_signal_table_labels': SIGNAL_TABLES,
        'actual_signal_tables_present_in_archive': present_signal_tables,
        'schema_field_counts': schema_counts,
        'RDL_TFSN_PS_is': table_labels['RDL_TFSN_PS'],
        'standard_search_preview_data_rows': searches,
        'standard_search_limitation': 'Filtered preview only; zero matching rows is not a count of real-world signal facilities. Download interface states a 50000-row limit.',
        'historical_api_schema_fields': len(old_properties),
        'historical_api_source_title': old_oas['info']['title'],
        'historical_api_source_summary': next(iter(old_oas['paths'].values()))['get']['summary'],
        'historical_api_access_http_status': 401,
        'historical_api_responses': api_errors,
        'historical_api_access_note': 'URL-decoded project key tested with Infuser header and serviceKey query. Both returned code -4. No key or credentialed URL was saved.',
        'generated_files_sha256': {name: digest(HERE / name) for name in ['hwaseong_signal_table_schema.csv', 'historical_hwaseong_signal_api_schema.csv', 'hwaseong_gis_road_schema.source.xls']},
    })
    print(json.dumps({'signal_rows_acquired': False, 'schema_fields': schema_counts, 'signal_tables_in_bundle': present_signal_tables, 'search_preview_rows': searches}, ensure_ascii=True))


if __name__ == '__main__':
    main()
