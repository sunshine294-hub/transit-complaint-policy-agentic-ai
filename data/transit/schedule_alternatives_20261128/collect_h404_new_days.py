"""Bounded, resumable public-keyless collection for 25/26 November only."""
import csv
import hashlib
import json
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
import requests
import truststore

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[2]
PREFIX=HERE/'gbis_h404_2026-11-25_to_2026-11-26'
ENDPOINT='https://m.gbis.go.kr/api/pastArrival'
KEYS=('routeId','stationId','staOrder','sDay')
KST=timezone(timedelta(hours=9))
stop=threading.Event(); pacing=threading.Lock(); next_start=0.0
truststore.inject_into_ssl()

def token(value):
    return 'vehicle_'+hashlib.sha256(('H404-public-research-v1|'+str(value)).encode()).hexdigest()[:16] if value else ''

def key(row): return tuple(str(row[k]) for k in KEYS)

def sanitize(value):
    if isinstance(value,list): return [sanitize(v) for v in value]
    if isinstance(value,dict):
        return {k:sanitize(v) for k,v in value.items() if not any(s in k.lower() for s in ('plateno','vehicleno','license','registrationno'))}
    return value

def events(row):
    if row.get('error'): return [],None
    response=row['payload']['response']; code=int(response['msgHeader']['resultCode'])
    body=response.get('msgBody') or {}; result=body.get('pastArrivalList') or []
    return ([result] if isinstance(result,dict) else result),code

def validate(row):
    found,code=events(row)
    if row.get('error'): return False
    if row.get('http_status')!=200 or code not in (0,4) or (code==0)!=bool(found): return False
    for event in found:
        if (str(event.get('routeId')),str(event.get('stationId')),str(event.get('staOrder')),str(event.get('infotm'))) != (str(row['routeId']),str(row['stationId']),str(row['staOrder']),row['sDay'].replace('-','')):
            return False
    return True

def fetch(params):
    global next_start
    query={k:params[k] for k in KEYS}
    row=dict(params,url=requests.Request('GET',ENDPOINT,params=query).prepare().url)
    for attempt in range(2):
        if stop.is_set(): return dict(row,error='halted_after_403_or_429')
        with pacing:
            delay=max(0,next_start-time.monotonic())
            if stop.wait(delay): return dict(row,error='halted_after_403_or_429')
            next_start=time.monotonic()+.5
        try:
            started=datetime.now(KST).isoformat(timespec='seconds')
            response=requests.get(row['url'],timeout=(6,12),headers={'Accept':'application/json'})
            row.update(http_status=response.status_code,fetched_at_kst=started,attempt=attempt+1)
            if response.status_code in (401,403,429):
                stop.set(); return dict(row,error='authorization_or_rate_limit_stop')
            response.raise_for_status()
            row['payload']=sanitize(response.json())
            if not validate(row): return dict(row,error='response_metadata_or_result_validation_failed')
            return row
        except (requests.RequestException,ValueError,KeyError,TypeError) as exc:
            row['error']=f'{type(exc).__name__}: {exc}'
            if attempt==0:
                row.pop('error',None)
                if stop.wait(1): break
    return row

def main():
    registry=REPO/'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'
    with registry.open(encoding='utf-8-sig',newline='') as f: stops=[r for r in csv.DictReader(f) if r['route_id']=='233000378']
    assert len(stops)==124 and {int(r['stationSeq']) for r in stops}==set(range(1,125))
    tasks=[dict(routeId='233000378',stationId=r['stationId'],staOrder=r['stationSeq'],sDay=day,station_name=r['stationName']) for day in ('2026-11-25','2026-11-26') for r in stops]
    retained={}; checkpoint=PREFIX.with_suffix('.checkpoint.jsonl')
    for path in (PREFIX.with_suffix('.source.jsonl'),checkpoint):
        if path.exists():
            for line in path.read_text(encoding='utf-8').splitlines():
                try:
                    r=json.loads(line)
                    if validate(r): retained[key(r)]=r
                except (ValueError,TypeError,KeyError): pass
    pending=[t for t in tasks if key(t) not in retained]
    print(json.dumps({'total':len(tasks),'reused_success':len(tasks)-len(pending),'pending':len(pending),'workers':2,'global_min_interval_seconds':.5}),flush=True)
    with checkpoint.open('a',encoding='utf-8',newline='\n') as stream,ThreadPoolExecutor(max_workers=2) as pool:
        futures=[pool.submit(fetch,t) for t in pending]
        for i,future in enumerate(as_completed(futures),1):
            r=future.result(); retained[key(r)]=r
            stream.write(json.dumps(r,ensure_ascii=False)+'\n'); stream.flush()
            if i%20==0 or i==len(pending): print(json.dumps({'network_completed':i,'pending_initial':len(pending),'errors':sum(bool(v.get('error')) for v in retained.values()),'halted':stop.is_set()}),flush=True)
    with PREFIX.with_suffix('.source.jsonl').open('w',encoding='utf-8',newline='\n') as f:
        for task in tasks:
            r=retained.get(key(task),dict(task,error='not_collected'))
            f.write(json.dumps(r,ensure_ascii=False)+'\n')
    records=[]; coverage=[]
    for task in tasks:
        r=retained.get(key(task),dict(task,error='not_collected')); found,code=events(r)
        good=validate(r)
        coverage.append(dict(service_date=task['sDay'],route_id=task['routeId'],station_id=task['stationId'],stop_sequence=task['staOrder'],
            status='events_returned' if good and found else 'no_records_returned' if good else 'request_or_validation_error',event_count=len(found) if good else 0,
            result_code=code,http_status=r.get('http_status',''),fetched_at_kst=r.get('fetched_at_kst',''),error=r.get('error','')))
        if not good: continue
        for event in found:
            records.append(dict(service_date=task['sDay'],route_name='H404',station_name=task['station_name'],infotm=event.get('infotm',''),routeId=event.get('routeId',''),
                vehId=token(event.get('vehId')),routeSeq=event.get('routeSeq',''),runSeq=event.get('runSeq',''),staOrder=event.get('staOrder',''),stationId=event.get('stationId',''),
                arrivalDate=event.get('arrivalDate',''),depatureDate=event.get('depatureDate',''),RArrivalDate=event.get('RArrivalDate',''),density=event.get('density','')))
    for suffix,rows in (('.csv',records),('_coverage.csv',coverage)):
        with Path(str(PREFIX)+suffix).open('w',encoding='utf-8-sig',newline='') as f:
            if rows:
                w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    output={'requested_days':['2026-11-25','2026-11-26'],'expected_queries':248,'recorded_queries':len(coverage),'event_rows':len(records),'metadata_validation_required':list(KEYS)+['infotm'],
        'coverage_status_counts':dict(Counter(r['status'] for r in coverage)),'events_by_date':dict(Counter(r['service_date'] for r in records)),
        'halted_on_auth_or_rate_limit':stop.is_set(),'workers':2,'global_min_start_interval_seconds':.5,'vehicle_id_export':'stable SHA256 pseudonym, internal route vehicle ID only in source response; plate/registration fields excluded',
        'files':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (PREFIX.with_suffix('.source.jsonl'),Path(str(PREFIX)+'.csv'),Path(str(PREFIX)+'_coverage.csv'))}}
    assert len(coverage)==248 and len({(r['service_date'],r['route_id'],r['station_id'],r['stop_sequence']) for r in coverage})==248
    PREFIX.with_suffix('.verification.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(output,ensure_ascii=True),flush=True)

if __name__=='__main__': main()
