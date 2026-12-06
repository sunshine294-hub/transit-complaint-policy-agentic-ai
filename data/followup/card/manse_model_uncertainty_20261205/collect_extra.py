"""Six bounded public past-arrival requests; no keys, logins or row logging."""
from pathlib import Path
from datetime import datetime,timezone
import hashlib,json
import requests

ROOT=Path(__file__).resolve().parent
RAW=ROOT/'raw'
DATES=['2026-12-02','2026-12-03','2026-12-04']
POINTS=[('233001912',1),('217000543',3)]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
    RAW.mkdir(exist_ok=True)
    lock=dict(locked_before_extra_holdout_collection=True,locked_utc=datetime.now(timezone.utc).isoformat(),
              original_poc_sha256=sha(ROOT/'interval_poc.json'),original_poc_code_sha256=sha(ROOT/'interval_poc.py'),
              frozen_values=json.loads((ROOT/'interval_poc.json').read_text(encoding='utf-8')),
              new_dates=DATES,requests_planned=6,retries=0)
    lockpath=ROOT/'extra_interval_lock.json'
    if lockpath.exists():
        previous=json.loads(lockpath.read_text(encoding='utf-8'))
        if previous['original_poc_sha256']!=lock['original_poc_sha256']:raise RuntimeError('Original interval changed')
    else:lockpath.write_text(json.dumps(lock,ensure_ascii=False,indent=2),encoding='utf-8')
    sources=[]
    for day in DATES:
        for stop,order in POINTS:
            record=dict(service_date=day,provider_stop_sequence=order,requested_utc=datetime.now(timezone.utc).isoformat())
            url='https://m.gbis.go.kr/api/pastArrival'
            params=dict(routeId='216000079',stationId=stop,staOrder=str(order),sDay=day)
            try:
                response=requests.get(url,params=params,timeout=(10,20),headers={'Accept':'application/json'})
                path=RAW/f'past_737_{day.replace("-","")}_{order}.source.json'
                path.write_bytes(response.content)
                body=response.json();header=body.get('response',{}).get('msgHeader',{});code=str(header.get('resultCode'))
                values=body.get('response',{}).get('msgBody',{}).get('pastArrivalList',[]) or []
                count=len(values) if isinstance(values,list) else 1
                status='received' if response.ok and code in {'0','00'} and count else 'no_records' if response.ok and code in {'0','00','4','04'} else 'provider_error'
                record.update(url=response.url,status=status,http_status=response.status_code,application_code=code,
                              provider_query_time=header.get('queryTime'),rows=count if status in {'received','no_records'} else None,
                              path=path.name,sha256=sha(path),bytes=path.stat().st_size,
                              received_utc=datetime.now(timezone.utc).isoformat())
                if response.status_code in {401,403,429}:
                    sources.append(record);break
            except Exception as exc:record.update(status='request_failed',error_type=type(exc).__name__,rows=None)
            sources.append(record)
            (ROOT/'extra_sources.json').write_text(json.dumps(dict(sources=sources,planned_requests=6),ensure_ascii=False,indent=2),encoding='utf-8')
            print(json.dumps({k:record.get(k) for k in ['service_date','provider_stop_sequence','status','rows','http_status','application_code']},ensure_ascii=False),flush=True)
    (ROOT/'extra_sources.json').write_text(json.dumps(dict(sources=sources,planned_requests=6),ensure_ascii=False,indent=2),encoding='utf-8')
if __name__=='__main__':main()
