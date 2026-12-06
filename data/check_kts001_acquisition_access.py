"""Inspect official public access paths without logging in or submitting an application."""
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup, Comment

DATA=Path(__file__).resolve().parent
OUT=DATA/'ridership/kts001_acquisition_20261128'
URLS={
    'data_application':'https://dsz.kdata.or.kr/member/apply/add/data_index.do',
    'usage_guide':'https://dsz.kdata.or.kr/svc/page/apply/add/index.do',
    'data_search':'https://dsz.kdata.or.kr/svc/data/search.do',
}


def fetch(item):
    key,url=item
    record=dict(requested_url=url,checked_utc=datetime.now(timezone.utc).isoformat())
    try:
        response=requests.get(url,headers={'User-Agent':'Mozilla/5.0'},timeout=(10,20))
        raw=response.content
        dest=OUT/(key+'.html')
        dest.write_bytes(raw)
        doc=BeautifulSoup(raw,'html.parser')
        for node in doc.find_all(string=lambda text:isinstance(text,Comment)):
            node.extract()
        for node in doc(['script','style']):
            node.decompose()
        text=doc.get_text('\n',strip=True)
        (OUT/(key+'.txt')).write_text(text,encoding='utf-8')
        record.update(http_status=response.status_code,final_url=response.url,sha256=hashlib.sha256(raw).hexdigest(),
                      saved_file=dest.name,password_input=bool(doc.select('input[type="password"]')),
                      title=doc.title.get_text(strip=True) if doc.title else '',
                      relevant_lines=[s for s in text.splitlines() if any(k in s for k in ('로그인','신청','승인','심의','분석실','반출','최대 28','반입','보안서약'))])
    except requests.RequestException as exc:
        record.update(error=type(exc).__name__,http_status=None)
    return key,record


def main():
    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=dict(pool.map(fetch,URLS.items()))
    report=dict(scope='Public GET only; browser account approval state not established; no application submitted',
                endpoints=results,actual_manse_microdata_rows_acquired=0)
    (OUT/'access_check.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
