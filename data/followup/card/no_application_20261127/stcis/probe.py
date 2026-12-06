"""Read public STCIS UI endpoints. No login, application, or private API use."""
import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
BASE = 'https://www.stcis.go.kr'
LOG = HERE / 'requests.jsonl'


def fetch(session, method, suffix, name, data=None):
    url = BASE + suffix
    record = {'retrieved_utc': datetime.now(timezone.utc).isoformat(),
              'method': method, 'url': url, 'parameters': data or {}}
    try:
        response = session.request(method, url, data=data, timeout=45)
        dest = HERE / name
        dest.write_bytes(response.content)
        record.update(http_status=response.status_code, final_url=response.url,
                      content_type=response.headers.get('Content-Type', ''),
                      bytes=len(response.content), file=name,
                      sha256=hashlib.sha256(response.content).hexdigest())
        if response.status_code >= 400:
            record['error'] = 'http_error'
    except requests.RequestException as exc:
        response = None
        record['error'] = type(exc).__name__ + ': ' + str(exc)
    with LOG.open('a', encoding='utf-8') as stream:
        stream.write(json.dumps(record, ensure_ascii=False) + '\n')
    print(json.dumps({k: record[k] for k in ('method', 'url', 'http_status', 'bytes', 'file', 'error') if k in record}, ensure_ascii=True), flush=True)
    return response


def metadata(session, group, tab):
    response = fetch(session, 'POST', '/pivotIndi/indiInfoAjax.do', f'meta_{tab}.source.json',
                     {'siteGb': 'P', 'indiClss': group, 'indiSel': tab})
    if response is not None:
        try:
            data = response.json()
            print(json.dumps(data, ensure_ascii=True)[:9000], flush=True)
            return data
        except ValueError:
            pass


def bootstrap(session):
    for group in ('IC03', 'IC04'):
        response = fetch(session, 'GET', f'/pivotIndi/wpsPivotIndicator.do?indiClss={group}&siteGb=P', f'{group}_page.source.html')
        if response is not None:
            soup = BeautifulSoup(response.content, 'html.parser')
            print(json.dumps({'group': group, 'tabs': [{'id': li.get('cdkey'), 'label': li.get_text(' ', strip=True)} for li in soup.select('#ulListIndiSel li')]}, ensure_ascii=True), flush=True)
    for suffix, name in [('/js/wijmo/scripts/appPivotIndicator.js', 'appPivotIndicator.source.js'),
                         ('/js/pps/appIndicator.js', 'appIndicator.source.js')]:
        fetch(session, 'GET', suffix, name)
    for tab in ('IC0307', 'IC0308', 'IC0306'):
        metadata(session, 'IC03', tab)
    soup = BeautifulSoup((HERE / 'IC04_page.source.html').read_bytes(), 'html.parser')
    for li in soup.select('#ulListIndiSel li'):
        metadata(session, 'IC04', li.get('cdkey'))


def form_parameters(tab, day):
    group = tab[:4]
    soup = BeautifulSoup((HERE / f'{group}_page.source.html').read_bytes(), 'html.parser')
    fields = {inp.get('name'): '' for inp in soup.select('form[name="frmSearch"] input[name]')}
    meta = json.loads((HERE / f'meta_{tab}.source.json').read_text(encoding='utf-8'))['listIndiInfo']
    fields.update({k: (v or '') for k, v in meta.items()})
    fields.update(siteGb='P', searchDateGubun='3', searchFromDay=day,
                  searchToDay=day, searchFromDayDD=day.replace('-', ''),
                  pgngYn=meta.get('pgngYn', 'N'), rdStgptSel='N', rdAlocSel='N')
    return fields


def collect(session):
    # Searches exposed by the public station picker, not an invented station ID.
    lookup = {'searchDateGubun': '3', 'searchFromDay': '2026-11-14',
              'searchToDay': '2026-11-14', 'searchPopSttnZoneSd': '41',
              'searchPopSttnZoneSgg': '', 'searchPopSttnZoneEmd': '',
              'popupSearchSttnNma': '', 'popupSearchSttnArsno': '02985', 'indiCd': 'Z01723'}
    found = fetch(session, 'POST', '/pivotIndi/sttnListAjax.do', 'station_picker_02985.source.html', lookup)
    if found is not None:
        soup = BeautifulSoup(found.content, 'html.parser')
        checkboxes = [{'name': i.get('name'), 'value': i.get('value')} for i in soup.select('input[type="checkbox"]')]
        print(json.dumps({'station_picker_checkboxes': checkboxes}, ensure_ascii=True), flush=True)
    for day in ('2026-11-14', '2026-11-21'):
        values = form_parameters('IC0307', day)
        values.update(tcboId='08', routeId='41111014', routeSdCd='41', routeSggCd='41',
                      excclcAreaCd='', **{'ddOption[]': ['D007']})
        fetch(session, 'POST', '/pivotIndi/indicatorPivotAjax.do', f'route_usage_{day}.source.json', values)
    # OD selection is district-to-district and has no H404 filter in public UI.
    values = form_parameters('IC0401', '2026-11-14')
    values.update(searchODAreaGubun='2', searchODAreaGubun_2='2',
                  searchStgptZoneSd='41', searchStgptZoneSgg='41590', searchStgptZoneEmd='',
                  searchAlocZoneSd='41', searchAlocZoneSgg='41113', searchAlocZoneEmd='')
    fetch(session, 'POST', '/pivotIndi/indicatorAjax.do', 'district_OD_2026-11-14.source.html', values)
    fetch(session, 'POST', '/org/indicator/cmmnZoneEmdListAjax.do', 'hwaseong_emd_picker.source.json',
          {'upZoneSgg': '41590', 'searchFromDay': '2026-11-14', 'searchToDay': '2026-11-14', 'activtab': 'date3'})
    if found is not None:
        choices = [i.get('value', '') for i in BeautifulSoup(found.content, 'html.parser').select('input[type="checkbox"]')]
        for choice in choices:
            bits = choice.split('|')
            if len(bits) < 3:
                bits = choice.split('^')
            if len(bits) < 3:
                continue
            # Shape is checked before using: official picker encodes with underscore or pipe.
            print(json.dumps({'station_choice_parts': bits}, ensure_ascii=True), flush=True)
            break


def detail(session):
    for day in ('2026-11-14', '2026-11-16'):
        values = form_parameters('IC0308', day)
        values.update(tcboIdSttn='08', excclcAreaCdSttn='11100', sttnId='4117037',
                      sttnIdGrp='', sttnSdCd='41', sttnSggCd='41113')
        result = fetch(session, 'POST', '/pivotIndi/indicatorAjax.do', f'stop_02985_{day}.source.html', values)
        if result is not None and day == '2026-11-14':
            fetch(session, 'POST', '/pivotIndi/indiRgrstyExcelExport.do', f'stop_02985_{day}.export.bin', values)
    day = '2026-11-14'
    picker = {'searchFromDay': day, 'searchToDay': day, 'searchFromMonth': '202611',
              'searchFromYear': '2026', 'activtab': 'date3', 'upZoneSd': '41'}
    fetch(session, 'POST', '/org/indicator/cmmnZoneSggListAjax.do', 'gyeonggi_sgg_picker.source.json', picker)
    picker.update(upZoneSgg='41113')
    fetch(session, 'POST', '/org/indicator/cmmnZoneEmdListAjax.do', 'suwon_emd_picker.source.json', picker)
    values = form_parameters('IC0307', '2026-11-16')
    values.update(tcboId='08', routeId='41111014', routeSdCd='41', routeSggCd='41',
                  excclcAreaCd='', **{'ddOption[]': ['D007']})
    fetch(session, 'POST', '/pivotIndi/indicatorPivotAjax.do', 'route_usage_2026-11-16.source.json', values)
    lookup = {'searchDateGubun': '3', 'searchFromDay': day, 'searchToDay': day,
              'searchPopSttnZoneSd': '41', 'popupSearchSttnArsno': '55840', 'indiCd': 'Z01723'}
    fetch(session, 'POST', '/pivotIndi/sttnListAjax.do', 'station_picker_55840.source.html', lookup)


def final_checks(session):
    regions = json.loads((HERE / 'gyeonggi_sgg_picker.source.json').read_text(encoding='utf-8'))['listZoneSgg']
    hwaseong = next(r for r in regions if r['zoneNm'] == '\ud654\uc131\uc2dc')
    suwon = next(r for r in regions if r['zoneNm'] == '\uc218\uc6d0\uc2dc')
    response = fetch(session, 'POST', '/org/indicator/cmmnZoneEmdListAjax.do', 'hwaseong_group_emd_picker.source.json',
                     {'upZoneSgg': hwaseong['zoneId'], 'searchFromDay': '2026-11-14',
                      'searchToDay': '2026-11-14', 'searchFromMonth': '202611',
                      'searchFromYear': '2026', 'activtab': 'date3'})
    if response is not None:
        candidates = response.json().get('listZoneEmd', [])
        selected = [r for r in candidates if r.get('zoneNm') in ('\ube44\ubd09\uba74', '\ub0a8\uc591\uc74d', '\ub9c8\ub3c4\uba74')]
        print(json.dumps({'hwaseong_emd_count': len(candidates), 'selected': selected}, ensure_ascii=True), flush=True)
        for origin in selected[:2]:
            values = form_parameters('IC0401', '2026-11-14')
            values.update(searchODAreaGubun='3', searchODAreaGubun_2='3',
                          searchStgptZoneSd='41', searchStgptZoneSgg=hwaseong['zoneId'],
                          searchStgptZoneEmd=origin['zoneId'], searchAlocZoneSd='41',
                          searchAlocZoneSgg=suwon['zoneId'], searchAlocZoneEmd='4111313100',
                          rdStgptSel='Y', rdAlocSel='Y')
            fetch(session, 'POST', '/pivotIndi/indicatorAjax.do', f'emd_OD_{origin["zoneId"]}_to_4111313100_20261114.source.html', values)
    values = form_parameters('IC0308', '2026-11-16')
    values.update(tcboIdSttn='08', excclcAreaCdSttn='11100', sttnId='4117037',
                  sttnIdGrp='', sttnSdCd='41', sttnSggCd='41113')
    fetch(session, 'POST', '/pivotIndi/indiRgrstyExcelExport.do', 'stop_02985_2026-11-16.export.bin', values)


def main():
    global HERE, LOG
    parser = argparse.ArgumentParser()
    parser.add_argument('--phase', default='bootstrap')
    parser.add_argument('--run-dir', default='.', help='new relative subfolder for an independent replay')
    args = parser.parse_args()
    base = HERE
    HERE = (base / args.run_dir).resolve()
    if not HERE.is_relative_to(base):
        raise ValueError('run-dir must remain within the owned STCIS folder')
    LOG = HERE / 'requests.jsonl'
    HERE.mkdir(parents=True, exist_ok=True)
    with requests.Session() as session:
        session.headers.update({'User-Agent': 'Mozilla/5.0', 'Referer': BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&siteGb=P', 'X-Requested-With': 'XMLHttpRequest'})
        if args.phase == 'bootstrap':
            bootstrap(session)
        elif args.phase == 'collect':
            collect(session)
        elif args.phase == 'detail':
            detail(session)
        elif args.phase == 'final':
            final_checks(session)


if __name__ == '__main__':
    main()
