"""Check the official public station picker before expanding hourly demand collection."""
import hashlib
import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent
OUT = ROOT / '만세구_시간대별_수요공급_분석/public_probe'
BASE = 'https://www.stcis.go.kr'


def main():
    global BASE, OUT
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', choices=['https://www.stcis.go.kr', 'https://stcis.go.kr'], default=BASE)
    parser.add_argument('--run', default='')
    args = parser.parse_args()
    BASE = args.base
    if args.run:
        original = OUT.resolve()
        target = (OUT / args.run).resolve()
        if not target.is_relative_to(original):
            raise ValueError('run must remain inside public_probe')
        OUT = target
    OUT.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update({'User-Agent': 'Mozilla/5.0', 'Referer': BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&siteGb=P'})
    log = []

    def fetch(method, suffix, name, parameters=None):
        record = dict(checked_at_utc=datetime.now(timezone.utc).isoformat(), method=method,
                      url=BASE + suffix, parameters=parameters or {})
        try:
            response = session.request(method, BASE + suffix, data=parameters, timeout=15)
            content = re.sub(r';jsessionid=[A-Za-z0-9._-]+', '', response.text, flags=re.I)
            dest = OUT / name
            dest.write_text(content, encoding='utf-8')
            record.update(http_status=response.status_code, bytes=len(response.content),
                          saved_file=name, sha256=hashlib.sha256(dest.read_bytes()).hexdigest())
            return content if response.status_code == 200 else None
        except requests.RequestException as error:
            record['error'] = type(error).__name__ + ': ' + str(error)
            return None
        finally:
            log.append(record)
            (OUT / 'requests.json').write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding='utf-8')

    bootstrap = fetch('GET', '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0308&siteGb=P', 'public_page.html')
    if bootstrap:
        parameters = dict(searchDateGubun='3', searchFromDay='2026-11-14', searchToDay='2026-11-14',
                          searchPopSttnZoneSd='41', searchPopSttnZoneSgg='41591',
                          searchPopSttnZoneEmd='', popupSearchSttnNma='', popupSearchSttnArsno='', indiCd='Z01723')
        picker = fetch('POST', '/pivotIndi/sttnListAjax.do', 'manse_station_picker.html', parameters)
        if picker:
            doc = BeautifulSoup(picker, 'html.parser')
            choices = [r.get('value') for r in doc.select('input[name="chkSttn"]')]
            (OUT / 'station_choices.json').write_text(json.dumps(choices, ensure_ascii=False, indent=2), encoding='utf-8')
            print(json.dumps(dict(official_station_choices=len(choices), sample=choices[:3]), ensure_ascii=False))
    print(json.dumps(log, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
