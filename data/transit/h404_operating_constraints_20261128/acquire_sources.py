"""Public operational/legal documents; no inquiry, account, or secret keys."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
URLS = {
    'law_current_page': 'https://www.law.go.kr/LSW/lsInfoP.do?efYd=20260915&lsiSeq=289863',
    'law_current_body': 'https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=289863&efYd=20260915&chrClsCd=010202',
    'law_current_content': 'https://www.law.go.kr/LSW/lsBdy.do?lsiSeq=289863&efYd=20260915&chrClsCd=010202',
    'law_article44_6': 'https://www.law.go.kr/LSW/lsSideInfoP.do?lsiSeq=289863&joNo=0044&joBrNo=06&docCls=jo&urlMode=lsScJoRltInfoR',
    'hu_driver_recruitment_20260825': 'https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1005&q_bbscttSn=20260825131111091',
    'hu_driver_recruitment_attachment': 'https://www.hu.or.kr/component/file/ND_fileDownload.do?q_fileSn=3853&q_fileId=eb64c0ef-38f7-4f55-86d3-6d0a6756bf1c',
    'hu_operating_management_20241230': 'https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1006&q_bbscttSn=20241230174944149',
    'hwaseong_license_catalog': 'https://www.data.go.kr/data/15041828/fileData.do',
    'hu_official_route_guide': 'https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp',
}

def run():
    log = []
    for name, url in URLS.items():
        r = {'name':name,'url':url,'requested_at_utc':datetime.now(timezone.utc).isoformat()}
        try:
            with urlopen(Request(url, headers={'User-Agent':'Mozilla/5.0'}), timeout=20) as response:
                blob=response.read()
                extension='pdf' if blob.startswith(b'%PDF') else 'html'
                path=HERE/(name+'.source.'+extension)
                path.write_bytes(blob)
                if extension=='html':
                    soup=BeautifulSoup(blob,'html.parser')
                    for x in soup(['script','style']): x.decompose()
                    (HERE/(name+'.extracted.txt')).write_text(soup.get_text('\n',strip=True),encoding='utf-8')
                else:
                    import fitz
                    document=fitz.open(path)
                    (HERE/(name+'.extracted.txt')).write_text('\n'.join(p.get_text() for p in document),encoding='utf-8')
                r.update(status='downloaded',http_status=response.status,bytes=len(blob),sha256=hashlib.sha256(blob).hexdigest(),file=path.name)
        except Exception as e:
            r.update(status='failed',http_status=getattr(e,'code',None),error_type=type(e).__name__)
        log.append(r)
    (HERE/'acquisition.json').write_text(json.dumps(log,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps([{k:r.get(k) for k in ('name','status','http_status','bytes')} for r in log]))

if __name__=='__main__': run()
