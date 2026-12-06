"""Acquire the public Gyeonggi CCTV API using a project key without persisting it."""
import argparse
import concurrent.futures
import datetime
import hashlib
import json
import math
from pathlib import Path
import requests

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
URL='https://openapi.gg.go.kr/CCTV'

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--download',action='store_true'); args=parser.parse_args()
    if not args.download: return
    env=dict(line.split('=',1) for line in (ROOT/'.env').read_text('utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
    key=env['GG_DATA_DREAM_API_KEY'].strip().strip('"\'')
    dest=HERE/'gg_api_pages';dest.mkdir(exist_ok=True)
    def fetch(i):
        params={'KEY':key,'Type':'json','pIndex':i,'pSize':1000,'MANAGE_INST_NM':'화성'}
        for attempt in range(3):
            try:
                r=requests.get(URL,params=params,timeout=45)
                if r.status_code != 200: raise ValueError('HTTP '+str(r.status_code))
                a=r.json(); head=a['CCTV'][0]['head']; rows=a['CCTV'][1]['row']
                if head[1]['RESULT']['CODE']!='INFO-000': raise ValueError('API code')
                path=dest/f'page_{i:03d}.source.json';path.write_bytes(r.content)
                return {'page':i,'rows':len(rows),'total':head[0]['list_total_count'],'bytes':len(r.content),'sha256':hashlib.sha256(r.content).hexdigest(),'file':str(path.relative_to(HERE))}
            except Exception:
                if attempt==2: raise RuntimeError(f'API page {i} failed without exposing authenticated URL') from None
    first=fetch(1);count=math.ceil(first['total']/1000)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        metadata=[first,*pool.map(fetch,range(2,count+1))]
    assert sum(x['rows'] for x in metadata)==first['total']
    output={'source_url':URL,'catalog_url':'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=VIPK0N53968Q7DV5TT2312643570&infSeq=1','public_filter':{'MANAGE_INST_NM':'화성','Type':'json','pSize':1000},'downloaded_at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'authentication':'project environment key used; omitted from saved URLs and records','reported_total':first['total'],'downloaded_rows':sum(x['rows'] for x in metadata),'pages':metadata}
    (HERE/'gg_api_acquisition.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'pages':count,'rows':output['downloaded_rows']},ensure_ascii=False))

if __name__=='__main__': main()
