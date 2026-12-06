import json, os, urllib.request, urllib.parse, hashlib, datetime, csv, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
OUT=Path(__file__).resolve().parent
KEY=os.environ.get('STCIS_API_KEY') or next(x.split('=',1)[1].strip().strip('"').strip("'") for x in (ROOT/'.env').read_text(encoding='utf-8-sig').splitlines() if x.startswith('STCIS_API_KEY='))
LOG=OUT/'requests.jsonl'
def get(endpoint, params, name):
    target=OUT/'raw'/f'{name}.json'
    if target.exists():
        obj=json.loads(target.read_bytes())
        if obj.get('status') in ('OK','NOT_FOUND'): return obj
    started=datetime.datetime.now(datetime.timezone.utc).isoformat()
    url='https://stcis.go.kr/openapi/'+endpoint+'.json?'+urllib.parse.urlencode(dict(params,apikey=KEY))
    try:
        with urllib.request.urlopen(url,timeout=15) as r: raw=r.read(); http=r.status
        if KEY.encode() in raw: raise RuntimeError('credential_in_response')
        obj=json.loads(raw)
        target.write_bytes(raw)
        entry=dict(time=started,endpoint=endpoint,params=params,http=http,status=obj.get('status'),count=obj.get('count'),error=obj.get('error'),file=str(target.relative_to(OUT)),sha256=hashlib.sha256(raw).hexdigest())
    except Exception as e:
        entry=dict(time=started,endpoint=endpoint,params=params,status='TRANSPORT_ERROR',error_type=type(e).__name__)
        obj={'status':'TRANSPORT_ERROR'}
    with LOG.open('a',encoding='utf-8') as f: f.write(json.dumps(entry,ensure_ascii=False)+'\n')
    return obj

def write_csv(name,rows,fields=None):
    fields=fields or list(dict.fromkeys(k for row in rows for k in row))
    with (OUT/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)

def main():
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--collect',action='store_true');p.add_argument('--dates',nargs='+',default=['20261115']);a=p.parse_args()
    areas=get('areacode',{'sdCd':'41','sggCd':'41591'},'areas_manse')
    towns=[r for r in areas.get('result',[]) if r['emdCd'].endswith('00')]
    assert len(towns)==10, 'expected 10 town-level codes'
    write_csv('manse_town_codes.csv',towns)
    print(json.dumps(towns,ensure_ascii=False),flush=True)
    orig=next(x['emdCd'] for x in towns if x['emdNm']=='향남읍')
    dest=next(x['emdCd'] for x in towns if x['emdNm']=='남양읍')
    if not a.collect:
        for date in ['20261124','20261120','20261115','20261024']:
            obj=get('quarterod',dict(opratDate=date,stgEmdCd=orig,arrEmdCd=dest),f'probe_{date}')
            print(json.dumps(dict(date=date,status=obj.get('status'),count=obj.get('count'),error=obj.get('error'),sample=obj.get('result',[])[:1]),ensure_ascii=False),flush=True)
        st=get('bussttn',{'sggCd':'41591'},'stations_manse')
        write_csv('manse_bus_stations.csv',st.get('result',[]))
        print('stations',st.get('status'),st.get('count'),flush=True)
        return
    rows=[]; coverage=[]
    dates=a.dates
    from concurrent.futures import ThreadPoolExecutor
    def fetch_pair(task):
        date,s,d=task
        params=dict(opratDate=date,stgEmdCd=s['emdCd'],arrEmdCd=d['emdCd'])
        obj=get('quarterod',params,f'od_{date}_{s["emdCd"]}_{d["emdCd"]}')
        if obj.get('status')=='TRANSPORT_ERROR':
            obj=get('quarterod',params,f'od_{date}_{s["emdCd"]}_{d["emdCd"]}')
        data=obj.get('result',[])
        assert obj.get('status')!='OK' or obj.get('count')==len(data), 'response count mismatch'
        for r in data:
            assert str(r['opratDate'])==date and r['stgEmdCd']==s['emdCd'] and r['arrEmdCd']==d['emdCd'], 'response scope mismatch'
        return data,dict(**params,status=obj.get('status'),count=obj.get('count'),error_code=obj.get('error',{}).get('code',''))
    tasks=[(date,s,d) for date in dates for s in towns for d in towns]
    failure_batches=0
    for offset in range(0,len(tasks),4):
        batch=tasks[offset:offset+4]
        with ThreadPoolExecutor(max_workers=4) as pool:
            completed=list(pool.map(fetch_pair,batch))
        for data,query in completed:
            rows.extend(data);coverage.append(query)
        print('requests',len(coverage),'rows',len(rows),flush=True)
        failure_batches=failure_batches+1 if all(q['status']=='TRANSPORT_ERROR' for _,q in completed) else 0
        if failure_batches>=2:
            print('Stopping after two batches of transport failures',flush=True)
            break
    completed_keys={(x['opratDate'],x['stgEmdCd'],x['arrEmdCd']) for x in coverage}
    for date,s,d in tasks:
        if (date,s['emdCd'],d['emdCd']) not in completed_keys:
            coverage.append(dict(opratDate=date,stgEmdCd=s['emdCd'],arrEmdCd=d['emdCd'],status='NOT_ATTEMPTED',count=None,error_code=''))
    write_csv('manse_internal_od_15min.csv',rows, list(rows[0]) if rows else ['opratDate','stgEmdCd','arrEmdCd','tzon','quater','useStf','useTm'])
    write_csv('od_query_coverage.csv',coverage)
    keys=[(r['opratDate'],r['stgEmdCd'],r['arrEmdCd'],str(r['tzon']),str(r['quater'])) for r in rows]
    assert len(keys)==len(set(keys)), 'duplicate OD time keys'
    summary=dict(collected_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),dates=dates,towns=len(towns),queries=len(coverage),statuses={s:sum(x['status']==s for x in coverage) for s in set(x['status'] for x in coverage)},rows=len(rows),sum_useStf=sum(float(r['useStf']) for r in rows),scope='Partial OD among 10 township-level codes only; excludes ri-level and external OD; missing responses and intervals are not zero demand')
    (OUT/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(summary,ensure_ascii=False),flush=True)
if __name__=='__main__': main()
