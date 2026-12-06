"""Bounded requests to public H404 demand screens. No applications or private APIs."""
import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

OUT = Path(__file__).resolve().parent
BASE = 'https://www.stcis.go.kr'
GITS = 'https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/'


def fetch(session, method, url, name, data=None):
    record = dict(requested_at_utc=datetime.now(timezone.utc).isoformat(), method=method, url=url,
                  parameters=data or {}, file=name)
    try:
        response = session.request(method, url, data=data, timeout=(8, 25))
        if response.status_code in (401, 403, 429):
            raise RuntimeError('stop_access_or_rate_restriction_' + str(response.status_code))
        raw = response.content
        if 'text' in response.headers.get('Content-Type', '') or 'json' in response.headers.get('Content-Type', ''):
            raw = re.sub(rb';jsessionid=[^\s"\x27<>?]+', b'', raw, flags=re.I)
        (OUT / name).write_bytes(raw)
        record.update(http_status=response.status_code, bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                      content_type=response.headers.get('Content-Type', ''), received_at_utc=datetime.now(timezone.utc).isoformat())
        record['status'] = 'received' if response.status_code == 200 else 'http_error'
    except requests.RequestException as error:
        response = None
        record.update(status='request_failed', error_type=type(error).__name__)
    with (OUT / 'request_log.jsonl').open('a', encoding='utf-8') as stream:
        stream.write(json.dumps(record, ensure_ascii=False) + '\n')
    print(json.dumps({key: record[key] for key in ('file', 'status', 'http_status', 'bytes', 'error_type') if key in record}), flush=True)
    return response


def session():
    client = requests.Session()
    client.headers.update({'User-Agent': 'Mozilla/5.0', 'Referer': BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&siteGb=P',
                           'X-Requested-With': 'XMLHttpRequest'})
    return client


def bootstrap():
    client = session()
    fetch(client, 'GET', BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P', 'stcis_IC0303_page.source.html')
    for tab in ('IC0303', 'IC0307', 'IC0308'):
        fetch(client, 'POST', BASE + '/pivotIndi/indiInfoAjax.do', f'stcis_{tab}_metadata.source.json',
              dict(siteGb='P', indiClss='IC03', indiSel=tab))
    fetch(client, 'GET', GITS + 'passengersByRoute.do', 'gits_route_page.source.html')


def form(tab, day):
    page = BeautifulSoup((OUT / 'stcis_IC0303_page.source.html').read_bytes(), 'html.parser')
    fields = {inp.get('name'): '' for inp in page.select('form[name="frmSearch"] input[name]')}
    meta = json.loads((OUT / f'stcis_{tab}_metadata.source.json').read_text(encoding='utf-8'))['listIndiInfo']
    fields.update({key: value or '' for key, value in meta.items()})
    fields.update(siteGb='P', searchDateGubun='3', searchFromDay=day, searchToDay=day, searchFromDayDD=day.replace('-', ''),
                  tcboId='08', routeId='41111014', routeSdCd='41', routeSggCd='41', excclcAreaCd='',
                  pgngYn=meta.get('pgngYn') or 'N', rdStgptSel='N', rdAlocSel='N')
    return fields


def collect_indicator(tab, days):
    client = session()
    fetch(client, 'GET', BASE + f'/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel={tab}&siteGb=P', f'stcis_{tab}_session_page.source.html')
    for day in days:
        values = form(tab, day)
        if tab == 'IC0307':
            values['ddOption[]'] = ['D007']
        suffix = 'indicatorPivotAjax.do' if tab == 'IC0307' else 'indicatorAjax.do'
        fetch(client, 'POST', BASE + '/pivotIndi/' + suffix, f'stcis_{tab}_H404_{day}.source.' + ('json' if tab == 'IC0307' else 'html'), values)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('phase', choices=('bootstrap', 'onboard', 'usage'))
    parser.add_argument('--days', nargs='+', default=['2026-11-21', '2026-11-25', '2026-11-26'])
    arguments = parser.parse_args()
    if arguments.phase == 'bootstrap':
        bootstrap()
    else:
        collect_indicator('IC0303' if arguments.phase == 'onboard' else 'IC0307', arguments.days)
