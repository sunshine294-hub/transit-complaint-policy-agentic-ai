"""Resumable daily TAIMS collection. No card rows or identifiers are logged."""
from pathlib import Path
from datetime import datetime,timezone,timedelta
import concurrent.futures,hashlib,json,re,shutil,sys,time,zipfile
import requests
from bs4 import BeautifulSoup
ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'교통카드_개인승하차_서울TAIMS'
URL='https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=20006'
def write_json(path,data):
 temp=path.with_suffix('.tmp');temp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)
def discover():
 r=requests.get(URL,timeout=45);r.raise_for_status();(ROOT/'source_page.html').write_bytes(r.content)
 soup=BeautifulSoup(r.content,'html.parser'); items=[]
 for option in soup.select('#filedata_selectbox option'):
  m=re.fullmatch(r'TAIMS_(\d{8})_(\d{8})\.zip',option.get_text(strip=True))
  if m:items.append(dict(file=option.get_text(strip=True),file_id=option['value'],generated_date=m[1],service_date=m[2],url='https://t-data.seoul.go.kr/dataprovide/download.do?id='+option['value']))
 write_json(ROOT/'available_files.json',dict(checked_utc=datetime.now(timezone.utc).isoformat(),source_url=URL,files=items))
 return items
def one(item):
 day=item['service_date'];meta=ROOT/'days'/f'{day}.json';target=PRIVATE/item['file'];record=dict(item)
 if meta.exists():
  prev=json.loads(meta.read_text(encoding='utf-8'))
  if prev.get('status')=='verified' and target.exists() and target.stat().st_size==prev.get('bytes'):
   print(day,'already_verified',flush=True);return prev
 for attempt in range(1,4):
  try:
   record.update(started_utc=datetime.now(timezone.utc).isoformat(),attempt=attempt,status='running')
   prior_part=target.with_suffix('.zip.part')
   if not target.exists() and prior_part.exists() and zipfile.is_zipfile(prior_part):
    head=requests.head(item['url'],timeout=40);head.raise_for_status()
    if prior_part.stat().st_size==int(head.headers.get('Content-Length',0)):
     prior_part.replace(target);record['recovered_complete_part']=True
   if not target.exists():
    with requests.get(item['url'],stream=True,timeout=(30,90)) as response:
     response.raise_for_status();length=int(response.headers.get('Content-Length',0))
     if length<10_000_000 or 'zip' not in response.headers.get('Content-Type','').lower():raise ValueError('Unexpected archive headers')
     if shutil.disk_usage(PRIVATE).free < length+8*1024**3:raise RuntimeError('8 GiB reserve would be exceeded')
     part=target.with_suffix('.zip.part');size=0;h=hashlib.sha256()
     with part.open('wb') as out:
      for chunk in response.iter_content(4*1024**2):
       out.write(chunk);h.update(chunk);size+=len(chunk)
       if size>length:raise ValueError('Content-Length exceeded')
     if size!=length:raise ValueError('Incomplete download')
     record.update(bytes=size,sha256=h.hexdigest(),http_status=response.status_code)
     part.replace(target)
   else:
    h=hashlib.sha256()
    with target.open('rb') as f:
     for block in iter(lambda:f.read(4*1024**2),b''):h.update(block)
    record.update(bytes=target.stat().st_size,sha256=h.hexdigest(),reused_existing=True)
   with zipfile.ZipFile(target) as archive:
    if 'VW_KSCC_DX_CARD.csv' not in archive.namelist():raise ValueError('Missing DX member')
    corrupt=archive.testzip()
    if corrupt:
     target.replace(target.with_suffix('.zip.corrupt'))
     raise ValueError('ZIP CRC failure; archive quarantined')
    record['members']=[dict(name=i.filename,bytes=i.file_size,crc32=f'{i.CRC:08x}') for i in archive.infolist()]
   record.update(status='verified',zip_crc='PASS',finished_utc=datetime.now(timezone.utc).isoformat())
   write_json(meta,record);print(day,'verified',record['bytes'],flush=True);return record
  except Exception as exc:
   record.update(status='failed',error_type=type(exc).__name__,error=str(exc));write_json(meta,record)
   print(day,'attempt_failed',attempt,type(exc).__name__,flush=True)
   if attempt<3:time.sleep(3)
 return record
if __name__=='__main__':
 PRIVATE.mkdir(parents=True,exist_ok=True);(ROOT/'days').mkdir(exist_ok=True)
 items=discover();dates=set(sys.argv[1:])
 expected=dates or ({(datetime(2026,10,5)+timedelta(days=n)).strftime('%Y%m%d') for n in range(14)} | {'20261130','20261201'})
 by_day={}
 for i in sorted(items,key=lambda x:x['generated_date']):
  if i['service_date'] in expected:by_day[i['service_date']]=i
 selected=sorted(by_day.values(),key=lambda x:(x['service_date']<'20261130',x['service_date']))
 missing=sorted(expected-set(by_day))
 write_json(ROOT/'selection.json',dict(expected_days=len(expected),selected_days=len(selected),missing_dates=missing,files=selected))
 if missing:raise RuntimeError('Expected dates missing from public file list: '+','.join(missing))
 print('selected_days',len(selected),'free_GiB',round(shutil.disk_usage(PRIVATE).free/1024**3,2),flush=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:results=list(pool.map(one,selected))
 write_json(ROOT/'acquisition_summary.json',dict(selected_days=len(selected),verified=sum(r['status']=='verified' for r in results),results=[dict(date=r['service_date'],status=r['status'],bytes=r.get('bytes')) for r in results]))
