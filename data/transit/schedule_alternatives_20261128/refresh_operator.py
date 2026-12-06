"""Fetch public operator list HTML and the newest exact H404 attachment."""
import csv
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin
import requests
import truststore
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
BASE = 'https://www.hu.or.kr'
URL = BASE + '/user/bbs/BD_selectBbsList.do?q_bbsCode=1041'
report = {'checked_at_utc': datetime.now(timezone.utc).isoformat(), 'list_url': URL, 'attempts': [], 'h404_posts': []}
previous = HERE / 'operator_refresh_verification.json'
if previous.exists():
    prior = json.loads(previous.read_text(encoding='utf-8'))
    report['attempts'] = prior.get('attempts', []) + [{'checked_at_utc': prior.get('checked_at_utc'), 'status': prior.get('list_status'), 'error': prior.get('error')}]
truststore.inject_into_ssl()
try:
    response = requests.get(URL, timeout=(10, 35))
    response.raise_for_status()
    blob = response.content
    (HERE / 'hu_city_schedule_list.source.html').write_bytes(blob)
    report['list_status'] = 'downloaded'
    report['list_sha256'] = hashlib.sha256(blob).hexdigest()
    report['list_bytes'] = len(blob)
    soup = BeautifulSoup(blob, 'html.parser')
    for tr in soup.select('table tbody tr'):
        a = tr.select_one('a[href*="q_bbscttSn"]')
        if a is None:
            continue
        title = a.get_text(' ', strip=True)
        if not re.search(r'(?<![A-Z0-9])H404(?![-A-Z0-9])', title.upper()):
            continue
        cells = [c.get_text(' ', strip=True) for c in tr.find_all('td', recursive=False)]
        attachments = [urljoin(BASE, x['href']) for x in tr.select('a[href*="ND_fileDownload"]')]
        report['h404_posts'].append({'title': title, 'post_url': urljoin(BASE, a['href']), 'cells': cells, 'attachments': attachments})
    if not report['h404_posts']:
        raise ValueError('No exact H404 post found; page scope must be inspected')
    newest = report['h404_posts'][0]
    report['newest_in_returned_list'] = newest
    if not newest['attachments']:
        raise ValueError('Newest returned H404 post has no attachment link')
    pdf_response = requests.get(newest['attachments'][0], headers={'Referer': newest['post_url']}, timeout=(10,35))
    pdf_response.raise_for_status()
    if not pdf_response.content.startswith(b'%PDF-'):
        raise ValueError('Attachment is not a PDF')
    (HERE / 'h404_latest_returned.source.pdf').write_bytes(pdf_response.content)
    digest = hashlib.sha256(pdf_response.content).hexdigest()
    old = REPO / 'data/followup/service/manse_public_schedules_20261125/H404_20261101.source.pdf'
    report['pdf'] = {'status': 'downloaded', 'url': newest['attachments'][0], 'bytes': len(pdf_response.content), 'sha256': digest,
                     'existing_file': str(old.relative_to(REPO)).replace('\\','/'), 'existing_sha256': hashlib.sha256(old.read_bytes()).hexdigest()}
    report['pdf']['matches_existing'] = digest == report['pdf']['existing_sha256']
except Exception as exc:
    report['error'] = f'{type(exc).__name__}: {exc}'
    report.setdefault('list_status', 'failed')
(HERE / 'operator_refresh_verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(report, ensure_ascii=True))
