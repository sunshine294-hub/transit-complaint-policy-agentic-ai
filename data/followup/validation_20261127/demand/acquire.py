"""Collect public STCIS OD reports; preserve request, body and identity evidence."""
import importlib.util
import json
import hashlib
from pathlib import Path
from datetime import datetime, timezone
import requests
import argparse
import re
import time
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OLD = ROOT / 'data/followup/card/no_application_20261127/stcis'
spec = importlib.util.spec_from_file_location('old_probe', OLD / 'probe.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)

def collect(report=False, all_destinations=False, reverse=False):
    regions = json.loads((OLD/'gyeonggi_sgg_picker.source.json').read_text(encoding='utf-8'))['listZoneSgg']
    hw = next(x for x in regions if x['zoneNm']=='화성시')['zoneId']
    sw = next(x for x in regions if x['zoneNm']=='수원시')['zoneId']
    towns = json.loads((OLD/'hwaseong_group_emd_picker.source.json').read_text(encoding='utf-8'))['listZoneEmd']
    origins = [x for x in towns if x['rtryCd']=='41591']
    with requests.Session() as session:
        session.headers.update({'User-Agent':'Mozilla/5.0', 'Referer':'https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&siteGb=P','X-Requested-With':'XMLHttpRequest'})
        for origin in origins:
            params = probe.form_parameters('IC0401','2026-11-14')
            params.update(searchODAreaGubun='3', searchODAreaGubun_2='3', searchStgptZoneSd='41', searchStgptZoneSgg=hw,
                          searchStgptZoneEmd=origin['zoneId'], searchAlocZoneSd='41',searchAlocZoneSgg=sw,
                          searchAlocZoneEmd='',rdStgptSel='Y',rdAlocSel='Y')
            if all_destinations:
                params.update(searchStgptZoneSgg=hw.replace('_',','), searchStgptZoneEmd=origin['zoneId'].replace('_',','),
                              searchAlocZoneSd='',searchAlocZoneSgg='',searchAlocZoneEmd='AL',rdAlocSel='N',pageIndex='1')
                if reverse:
                    params.update(searchStgptZoneSd='',searchStgptZoneSgg='',searchStgptZoneEmd='AL',rdStgptSel='N',
                                  searchAlocZoneSd='41',searchAlocZoneSgg=hw.replace('_',','),searchAlocZoneEmd=origin['zoneId'].replace('_',','),rdAlocSel='Y')
            name='od_'+origin['zoneId'].split('_')[0]+'_to_suwon_20261114.'+('source.html' if report else 'export.bin')
            if all_destinations: name=name.replace('to_suwon','to_all_towns_page1')
            if reverse: name=name.replace('_to_all_towns_', '_from_all_towns_')
            url='https://www.stcis.go.kr/pivotIndi/'+('indicatorAjax.do' if report else 'indiRgrstyExcelExport.do')
            page=1
            last=1
            while page<=last:
                filename=name.replace('page1_',f'page{page}_')
                path=HERE/filename
                if not path.exists():
                    if all_destinations: params['pageIndex']=str(page)
                    rec={'retrieved_utc':datetime.now(timezone.utc).isoformat(),'method':'POST','url':url,'parameters':dict(params),'selected_town':origin['zoneNm'],'direction':'inbound' if reverse else 'outbound','file':filename}
                    try:
                        response=session.post(url,data=params,timeout=(12,30))
                        path.write_bytes(response.content)
                        rec.update(http_status=response.status_code,bytes=len(response.content),sha256=hashlib.sha256(response.content).hexdigest(),content_type=response.headers.get('Content-Type'))
                    except requests.RequestException as exc: rec['error']=str(exc)
                    with (HERE/'requests.jsonl').open('a',encoding='utf-8') as stream: stream.write(json.dumps(rec,ensure_ascii=False)+'\n')
                    print(json.dumps({k:v for k,v in rec.items() if k!='parameters'},ensure_ascii=True),flush=True)
                    if 'error' in rec: return
                    time.sleep(0.15)
                if all_destinations:
                    soup=BeautifulSoup(path.read_text(encoding='utf-8'),'html.parser')
                    paging=soup.select_one('.tbl_paging')
                    pages=[int(x) for x in re.findall(r'paging\((\d+)\)',str(paging))]
                    last=max([last]+pages)
                    if last>100: raise ValueError('Unexpectedly large report, review before collecting')
                page+=1

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--report',action='store_true')
    parser.add_argument('--all-destinations',action='store_true')
    parser.add_argument('--reverse',action='store_true')
    args=parser.parse_args()
    collect(args.report,args.all_destinations,args.reverse)
