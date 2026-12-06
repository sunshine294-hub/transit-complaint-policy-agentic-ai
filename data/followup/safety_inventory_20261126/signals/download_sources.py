"""Download public signal-source evidence; never log credentialed URLs.

Run from the project root. --probe-api additionally uses the existing project
DATA_GO_KR_SERVICE_KEY to check the historical facility API. It does not apply
for or activate API access.
"""

import argparse
import json
from pathlib import Path
from urllib.parse import unquote

import requests

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]


def save(session, filename, url, **kwargs):
    try:
        response = session.get(url, timeout=90, **kwargs)
    except requests.RequestException as error:
        # str(error) may contain a query serviceKey: print only the class.
        raise RuntimeError(f'{filename}: {type(error).__name__}') from None
    (HERE / filename).write_bytes(response.content)
    print(f'{filename}: HTTP {response.status_code}, {len(response.content)} bytes')
    return response


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--probe-api', action='store_true')
    args = parser.parse_args()
    session = requests.Session()
    save(session, 'hwaseong_gis_20230810.source.zip',
         'https://www.data.go.kr/cmm/cmm/fileDownload.do',
         params={'atchFileId': 'FILE_000000003144492', 'fileDetailSn': 1})
    save(session, 'old_oas.source.json',
         'https://infuser.odcloud.kr/oas/docs', params={'namespace': '15093530/v1'})
    save(session, 'gyeonggi_road_ledger_signals.source.csv',
         'https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do',
         params={'infId': '9P9YYAC2I8R1ALT2TVY433947349', 'infSeq': 1, 'downloadType': 'C'})
    search_url = 'https://www.data.go.kr/tcs/dss/selectStdDataDetailView.do'
    for filename, column, term in [
        ('hwaseong_standard_search.source.html', 'SIGNGU_NM', '화성'),
        ('standard_hwaseong_institution.source.html', 'INSTITUTION_NM', '화성'),
        ('standard_positive_control.source.html', 'SIGNGU_NM', '오산'),
    ]:
        save(session, filename, search_url,
             params={'publicDataPk': '15028198', 'colCondition': column, 'searchKeyword1': term})
    if not args.probe_api:
        return
    environment = {}
    for line in (ROOT / '.env').read_text(encoding='utf-8-sig').splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key, value = line.split('=', 1)
            environment[key.strip()] = value.strip().strip('\"\'')
    service_key = unquote(environment['DATA_GO_KR_SERVICE_KEY'])
    api_url = 'https://api.odcloud.kr/api/15093530/v1/uddi:5443742c-0a2d-4b05-9d74-e524394bd38d'
    save(session, 'hwaseong_old_api_page_01.source.json', api_url,
         params={'page': 1, 'perPage': 1000}, headers={'Authorization': 'Infuser ' + service_key})
    save(session, 'hwaseong_old_api_query.source.json', api_url,
         params={'page': 1, 'perPage': 1000, 'serviceKey': service_key})


if __name__ == '__main__':
    main()
