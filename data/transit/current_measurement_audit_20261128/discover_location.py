"""Inspect only first-party scripts directly linked by the public route screen."""
import base64
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin
import requests
import truststore

truststore.inject_into_ssl()
HERE=Path(__file__).resolve().parent
BASE='https://m.gbis.go.kr'
token='2'+base64.urlsafe_b64encode(b'1223300037834').decode().rstrip('=')+'2'
url=BASE+'/routeBusLocation/'+token
records=[]

def acquire(url,name):
    record=dict(url=url,requested_at_utc=datetime.now(timezone.utc).isoformat())
    try:
        r=requests.get(url,timeout=(6,15))
        record.update(http_status=r.status_code,bytes=len(r.content))
        if r.status_code==200:
            (HERE/name).write_bytes(r.content)
            record.update(file=name,sha256=hashlib.sha256(r.content).hexdigest())
        records.append(record)
        return r.text if r.status_code==200 else ''
    except requests.RequestException as e:
        record['error_type']=type(e).__name__;records.append(record);return ''

html=acquire(url,'route_page.source.html')
scripts=[p for p in re.findall(r'<script[^>]+src="([^"<>]+)"',html) if '/app/routeBusLocation/' in p]
for i,p in enumerate(scripts[:2]):
    text=acquire(urljoin(BASE,p),f'route_page_{i}.source.js')
    paths=sorted(set(re.findall(r'/api/[A-Za-z0-9/?=&_-]+',text)))
    (HERE/'route_screen_api_paths.json').write_text(json.dumps(paths,indent=2),encoding='utf-8')
    print(json.dumps(dict(api_paths=paths),ensure_ascii=False))
(HERE/'location_discovery_manifest.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(records,ensure_ascii=False,indent=2))
