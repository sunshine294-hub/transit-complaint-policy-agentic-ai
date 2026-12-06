"""Only public traffic-camera endpoints; no security/surveillance access."""
import csv,hashlib,json,math
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import urljoin
import requests,truststore
from bs4 import BeautifulSoup
HERE=Path(__file__).resolve().parent;REPO=HERE.parents[2]
truststore.inject_into_ssl()
report={'checked_at_kst':datetime.now(timezone(timedelta(hours=9))).isoformat(),'downloads':[]}
session=requests.Session()
targets={'suwon_home':'https://its.suwon.go.kr/','hwaseong_public_cctv':'https://its.hscity.go.kr/v1/hsits/cctvs','hwaseong_page':'https://its.hscity.go.kr/trns/cctv'}
for name,url in targets.items():
    try:
        r=session.get(url,timeout=(7,20));r.raise_for_status()
        ext='.source.json' if name=='hwaseong_public_cctv' else '.source.html'
        (HERE/(name+ext)).write_bytes(r.content)
        entry={'name':name,'url':url,'http_status':r.status_code,'bytes':len(r.content),'sha256':hashlib.sha256(r.content).hexdigest(),'status':'downloaded'}
        if ext.endswith('html'):
            soup=BeautifulSoup(r.content,'html.parser')
            entry['title']=soup.title.get_text(' ',strip=True) if soup.title else ''
            entry['scripts']=[urljoin(r.url,t['src']) for t in soup.select('script[src]')]
        report['downloads'].append(entry)
    except Exception as exc:report['downloads'].append({'name':name,'url':url,'status':'failed','error':f'{type(exc).__name__}: {exc}'})
fresh=HERE/'hwaseong_public_cctv.source.json'
archive=REPO/'data/followup/three_d_source_20261126/cctv/hwaseong_its_cctv.source.json'
cams=json.loads((fresh if fresh.exists() else archive).read_text(encoding='utf-8'))
with (REPO/'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv').open(encoding='utf-8-sig') as f:
    stops=[r for r in csv.DictReader(f) if r['route_id']=='233000378' and int(r['stationSeq']) in (1,28,61,95,124)]
def metres(x,y,a,b):
    r=math.pi/180;p=(y+b)*r/2
    return 6371000*math.hypot((x-a)*r*math.cos(p),(y-b)*r)
near=[]
for stop in stops:
    ordered=sorted(cams,key=lambda c:metres(float(stop['x']),float(stop['y']),c['gisPosx'],c['gisPosy']))
    for c in ordered[:3]:
        near.append({'stop_sequence':stop['stationSeq'],'station_id':stop['stationId'],'station_name':stop['stationName'],'stop_lon':stop['x'],'stop_lat':stop['y'],
                     'camera_id':c['cctvId'],'camera_name':c['facLocation'],'camera_lon':c['gisPosx'],'camera_lat':c['gisPosy'],
                     'distance_metres':round(metres(float(stop['x']),float(stop['y']),c['gisPosx'],c['gisPosy']),1),'public_hls_url':c.get('hlsAddrHp'),
                     'field_of_view_verified':False,'h404_waiting_people':None})
report['hwaseong_camera_count']=len(cams);report['hwaseong_list_source']='fresh' if fresh.exists() else 'archived'
report['nearest_cameras']=near
with (HERE/'nearest_hwaseong_public_cameras.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(near[0]));w.writeheader();w.writerows(near)
(HERE/'public_camera_probe.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=True))
