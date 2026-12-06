"""Download and inspect the STCIS official manual; no statistic-type inference."""
import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
import fitz
from bs4 import BeautifulSoup

HERE=Path(__file__).resolve().parent
SOURCES={
    'wps_manual_v1.55':'https://www.stcis.go.kr/pdfjs/web/wps_manual_v1.55.pdf',
    'onboard_api_catalog':'https://www.data.go.kr/data/15142063/openapi.do',
}

def fetch():
    logs=[]
    for name,url in SOURCES.items():
        row={'name':name,'url':url,'requested_at_utc':datetime.now(timezone.utc).isoformat()}
        try:
            with urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=60) as response:
                blob=response.read()
                suffix='pdf' if blob.startswith(b'%PDF') else 'html'
                path=HERE/(name+'.source.'+suffix); path.write_bytes(blob)
                row.update(http_status=response.status,status='downloaded',bytes=len(blob),sha256=hashlib.sha256(blob).hexdigest(),file=path.name)
                if suffix=='html':
                    soup=BeautifulSoup(blob,'html.parser')
                    for element in soup(['script','style']):element.decompose()
                    (HERE/(name+'.extracted.txt')).write_text(soup.get_text('\n',strip=True),encoding='utf-8')
        except Exception as error:
            row.update(status='failed',http_status=getattr(error,'code',None),error_type=type(error).__name__)
        logs.append(row)
    (HERE/'acquisition.json').write_text(json.dumps(logs,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(logs))

def inspect():
    path=HERE/'wps_manual_v1.55.source.pdf'
    document=fitz.open(path)
    hits=[]
    for i,page in enumerate(document):
        text=page.get_text()
        if any(term in text for term in ('재차','IC0303','평균재차')) or i==46:
            (HERE/f'manual_page_{i+1:03}.txt').write_text(text,encoding='utf-8')
            page.get_pixmap(matrix=fitz.Matrix(1.3,1.3)).save(HERE/f'manual_page_{i+1:03}.png')
            hits.append({'pdf_page_one_based':i+1,'matching_lines':[line for line in text.splitlines() if any(t in line for t in ('재차','IC0303'))]})
    catalog=(HERE/'onboard_api_catalog.source.html').read_text(encoding='utf-8')
    swagger=json.loads(re.search(r'const swaggerJson = `(.*?)`;',catalog,re.S).group(1))
    (HERE/'onboard_api_swagger.source.json').write_text(json.dumps(swagger,ensure_ascii=False,indent=2),encoding='utf-8')
    props=swagger['definitions']['getNumberofOnBoardPassengersbyRoute_response']['properties']['body']['properties']['items']['properties']['item']['properties']
    assert props['avg_scdtm_nope']['description']=='평균재차인원수'
    result={'manual_pages':len(document),'manual_metadata':document.metadata,'manual_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'matching_pages':hits,'time_aggregation_formula_confirmed':False,'api_measure_field':'avg_scdtm_nope','api_measure_label':props['avg_scdtm_nope']['description'],'api_methodological_denominator_confirmed':False,'current_IC0303_same_statistic_as_API_confirmed':False}
    (HERE/'manual_page_index.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=True))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--fetch',action='store_true');args=parser.parse_args()
    if args.fetch:fetch()
    inspect()
