"""Public GET evidence only; never logs card-record values."""
from pathlib import Path
import hashlib, json, re
from datetime import datetime, timezone
from urllib.parse import urljoin
import requests
from bs4 import BeautifulSoup
ROOT = Path(__file__).resolve().parent
URLS = {
    'compas_hwaseong': 'https://compas.lh.or.kr/subj/past/data?subjNo=SBJ_1910_001',
    'compas_hwaseong_code': 'https://compas.lh.or.kr/subj/past/code?subjNo=SBJ_1910_001&teamNo=132',
    'kts001_catalog': 'https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_001',
    'kts007_catalog': 'https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_007',
    'gits_opening_notice': 'https://gits.gg.go.kr/web/newboard/3386.do?idx=196662793&mode=view',
    'compas_subj_data_js': 'https://compas.lh.or.kr/js/app/subj/past/subj-data.js',
    'compas_common_js': 'https://compas.lh.or.kr/js/app/cmmn/cmmn.js',
}
def main():
    manifests = []
    for name, url in URLS.items():
        try:
            r = requests.get(url, timeout=45)
            (ROOT / (name + '.source')).write_bytes(r.content)
            record = dict(name=name, url=url, final_url=r.url, status=r.status_code,
                          content_type=r.headers.get('Content-Type'), bytes=len(r.content),
                          sha256=hashlib.sha256(r.content).hexdigest(), checked_utc=datetime.now(timezone.utc).isoformat())
            if 'html' in r.headers.get('Content-Type', ''):
                soup = BeautifulSoup(r.content, 'html.parser')
                record['scripts'] = [urljoin(r.url, s['src']) for s in soup.select('script[src]')]
                record['handler_snippets'] = [line.strip()[:600] for line in r.text.splitlines()
                                              if re.search(r'ajax|download|subjNo|dataList|datapds|\.json|\.do', line, re.I)][:100]
            elif 'json' in r.headers.get('Content-Type', ''):
                data = r.json()
                record['keys'] = list(data) if isinstance(data, dict) else []
                record['column_schema'] = data.get('columns', []) if isinstance(data, dict) else []
            manifests.append(record)
            print(name, r.status_code, len(r.content))
        except Exception as exc:
            manifests.append(dict(name=name, url=url, error_type=type(exc).__name__))
            print(name, 'FAILED', type(exc).__name__)
    (ROOT / 'public_get_manifest.json').write_text(json.dumps(manifests, ensure_ascii=False, indent=2), encoding='utf-8')
if __name__ == '__main__':
    main()
