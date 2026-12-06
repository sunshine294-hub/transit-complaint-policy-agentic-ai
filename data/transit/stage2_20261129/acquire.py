
"""단계2 공개자료 확보: 화성시 보안등, Copernicus DEM 30m, GBIS 노선정보(공식 배차) 157개 노선."""
import csv, json, time, hashlib, datetime, pathlib, requests, truststore
truststore.inject_into_ssl()
ROOT=pathlib.Path(__file__).resolve().parents[3]
OUT=pathlib.Path(__file__).resolve().parent/'raw'; OUT.mkdir(exist_ok=True)
env={}
for l in open(ROOT/'.env',encoding='utf-8'):
    if '=' in l and not l.startswith('#'): k,v=l.strip().split('=',1); env[k]=v.strip().strip('"')
K=env['DATA_GO_KR_SERVICE_KEY']
log=[]
def now(): return datetime.datetime.now(datetime.UTC).isoformat()
def save(name, url, params=None, stream=False):
    r=requests.get(url, params=params, timeout=600, stream=True, headers={'User-Agent':'Mozilla/5.0'})
    p=OUT/name; h=hashlib.sha256(); n=0
    with open(p,'wb') as f:
        for c in r.iter_content(1<<20): f.write(c); h.update(c); n+=len(c)
    log.append({'file':name,'url':url,'params':{k:v for k,v in (params or {}).items() if k!='serviceKey'},'status':r.status_code,'bytes':n,'sha256':h.hexdigest(),'utc':now()})
    return r.status_code
save('hwaseong_security_lamps.source.csv','https://www.data.go.kr/cmm/cmm/fileDownload.do',{'atchFileId':'FILE_000000003602827','fileDetailSn':1})
for e in ['E126','E127']:
    n=f'Copernicus_DSM_COG_10_N37_00_{e}_00_DEM'
    save(n+'.tif',f'https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif')
routes=sorted({(r['route_id'],r['route_name'],r['route_type_code']) for r in csv.DictReader(open(ROOT/'data/transit/fare_rules_20261128/route_base_fare_crosswalk.csv',encoding='utf-8-sig'))})
res=[]
for rid,name,typ in routes:
    try:
        r=requests.get('https://apis.data.go.kr/6410000/busrouteservice/v2/getBusRouteInfoItemv2',params={'serviceKey':K,'routeId':rid,'format':'json'},timeout=30)
        j=r.json(); item=j['response']['msgBody']['busRouteInfoItem'] if j['response'].get('msgBody') else None
        res.append({'route_id':rid,'route_name':name,'status':r.status_code,'resultCode':j['response']['msgHeader']['resultCode'],'queryTime':j['response']['msgHeader']['queryTime'],'item':item})
    except Exception as ex:
        res.append({'route_id':rid,'route_name':name,'error':str(ex)[:200]})
    time.sleep(0.3)
json.dump(res,open(OUT/'gbis_route_info_157.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
log.append({'file':'gbis_route_info_157.json','url':'https://apis.data.go.kr/6410000/busrouteservice/v2/getBusRouteInfoItemv2','routes':len(routes),'ok':sum(1 for x in res if x.get('item')),'utc':now()})
json.dump(log,open(OUT/'acquire_log.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
print(json.dumps(log,ensure_ascii=False,indent=1))
