"""Small read-only official UI check; no API passenger/vehicle requests."""
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import urljoin
import hashlib
import json
import requests
import argparse
from lxml import html

HERE=Path(__file__).resolve().parent
url='https://m.gbis.go.kr/'
parser=argparse.ArgumentParser();parser.add_argument('--bundles',action='store_true');args=parser.parse_args()
record=dict(queried_utc=datetime.now(timezone.utc).isoformat(),url=url)
try:
    response=requests.get(url,timeout=(10,20))
    record.update(status=response.status_code,final_url=response.url,bytes=len(response.content),sha256=hashlib.sha256(response.content).hexdigest())
    (HERE/'gbis_mobile_home.source.html').write_bytes(response.content)
    if response.status_code==200:
        dom=html.fromstring(response.content)
        record['scripts']=[urljoin(response.url,src) for src in dom.xpath('//script/@src') if src.startswith('/')]
        if args.bundles:
            record['bundles']=[]
            for script in record['scripts']:
                if '/chunks/app/layout-' not in script and '/chunks/app/page-' not in script:continue
                body=requests.get(script,timeout=(10,20))
                filename='gbis_'+script.rsplit('/',1)[-1]
                (HERE/filename).write_bytes(body.content)
                record['bundles'].append(dict(url=script,file=filename,status=body.status_code,bytes=len(body.content),sha256=hashlib.sha256(body.content).hexdigest(),density_literal_count=body.text.count('density'),pastArrival_literal_count=body.text.count('pastArrival')))
except requests.RequestException as exc:record['error']=repr(exc)
(HERE/'density_documentation_lookup.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(record,ensure_ascii=True))
