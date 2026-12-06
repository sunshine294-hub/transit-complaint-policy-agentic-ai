"""Download and verify official GBIS route lines. Run with --fetch to acquire missing raw files."""
import argparse,csv,hashlib,json,math,time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from pathlib import Path
import requests
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
REG=HERE.parent/'manse_route_registry_20261125'
RAW=HERE/'raw'
def csv_rows(p):
 with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def points(p):
 r=p['response']
 if str(r['msgHeader']['resultCode'])!='0':raise ValueError(str(r['msgHeader']))
 a=r['msgBody']['busRouteLineList'];return a if isinstance(a,list) else [a]
def fetch(meta):
 ident=meta['route_id'];target=RAW/f'{ident}.json'
 if target.exists():
  try:
   if len(points(json.loads(target.read_text(encoding='utf-8'))['payload']))>=2:return ident,'cached'
  except (ValueError,KeyError,TypeError):pass
 url=f'https://m.gbis.go.kr/api/busRouteLine?routeId={ident}'
 for attempt in range(3):
  try:
   time.sleep(.25);r=requests.get(url,timeout=25);r.raise_for_status();p=r.json()
   if len(points(p))<2:raise ValueError('Less than two points')
   record=dict(url=url,route_id=ident,fetched_at_utc=datetime.now(timezone.utc).isoformat(),http_status=r.status_code,payload=p)
   target.write_text(json.dumps(record,ensure_ascii=False,separators=(',',':')),encoding='utf-8');return ident,'downloaded'
  except (requests.RequestException,ValueError,KeyError,TypeError) as exc:error=str(exc);time.sleep(attempt+1)
 return ident,error
def meters(a,b):
 x=math.radians(b[0]-a[0])*math.cos(math.radians((a[1]+b[1])/2));y=math.radians(b[1]-a[1]);return math.hypot(x,y)*6371000
def build():
 metas=csv_rows(REG/'manse_route_terminal_service.csv');routes=[];coverage=[];failures=[]
 for m in metas:
  ident=m['route_id'];path=RAW/f'{ident}.json'
  try:
   record=json.loads(path.read_text(encoding='utf-8'));rows=points(record['payload']);rows=sorted(rows,key=lambda p:int(p['lineSeq']))
   seq=[int(p['lineSeq']) for p in rows];xy=[[float(p['x']),float(p['y'])] for p in rows]
   assert len(seq)>=2 and len(set(seq))==len(seq),'Duplicate sequence or too few points'
   assert all(124<x<132 and 33<y<40 for x,y in xy),'Invalid WGS84 coordinates'
   jump=[meters(a,b) for a,b in zip(xy,xy[1:])];query=record['payload']['response']['msgHeader']['queryTime']
   routes.append(dict(id=ident,name=m['routeName'],start=m['startStationName'],end=m['endStationName'],coordinates=xy,line_sequences=seq,source_url=record['url'],query_time=query))
   coverage.append(dict(route_id=ident,route_name=m['routeName'],point_count=len(rows),first_seq=seq[0],last_seq=seq[-1],sequence_gaps=sum(b-a-1 for a,b in zip(seq,seq[1:])),max_segment_m=round(max(jump),2),segments_over_1000m=sum(d>1000 for d in jump),query_time=query,source_url=record['url'],raw_sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
  except (OSError,ValueError,KeyError,TypeError,AssertionError) as exc:failures.append(dict(route_id=ident,error=str(exc)))
 report=dict(target_count=len(metas),acquired_count=len(routes),point_count=sum(len(r['coordinates']) for r in routes),missing=failures,registry_sha256=hashlib.sha256((REG/'manse_route_terminal_service.csv').read_bytes()).hexdigest(),notes=['Official lineSeq may have gaps; no interpolation applied.','Full returned route lines include portions outside Manse-gu.','Scope: archived 2026-11-25 registry, not a new route census.'])
 (HERE/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 if coverage:
  with (HERE/'route_shape_coverage.csv').open('w',encoding='utf-8-sig',newline='') as f:
   w=csv.DictWriter(f,fieldnames=list(coverage[0]));w.writeheader();w.writerows(coverage)
 if failures:raise RuntimeError(f'{len(failures)} missing; see verification.json')
 digest=hashlib.sha256(''.join(c['raw_sha256'] for c in coverage).encode()).hexdigest()
 payload=dict(source=HERE.relative_to(ROOT).as_posix()+'/raw',source_sha256=digest,source_sha256_method='SHA256 of concatenated raw SHA256 strings in registry order',snapshot_date='2026-11-27',note='Official GBIS lineSeq geometry. No synthetic stop connections.',routes=routes)
 geojson=dict(type='FeatureCollection',features=[dict(type='Feature',properties={k:v for k,v in r.items() if k not in ('coordinates','line_sequences')},geometry=dict(type='LineString',coordinates=r['coordinates'])) for r in routes])
 (HERE/'route_shapes.geojson').write_text(json.dumps(geojson,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
 (HERE/'route_shapes.json').write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf-8');print(json.dumps(report,ensure_ascii=False),flush=True)
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--fetch',action='store_true');args=p.parse_args();RAW.mkdir(exist_ok=True)
 if args.fetch:
  with ThreadPoolExecutor(max_workers=3) as pool:
   for i,(ident,result) in enumerate(pool.map(fetch,csv_rows(REG/'manse_route_terminal_service.csv')),1):print(f'{i}/157 {ident}: {result}',flush=True)
 build()
