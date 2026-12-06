
import os, sys, json, requests, truststore, urllib.parse
truststore.inject_into_ssl()
env={}
for l in open('.env',encoding='utf-8'):
    if '=' in l and not l.startswith('#'):
        k,v=l.strip().split('=',1); env[k]=v.strip().strip('"')
K=env['DATA_GO_KR_SERVICE_KEY']; G=env.get('GG_DATA_DREAM_API_KEY','')
def get(url, params):
    try:
        r=requests.get(url, params=params, timeout=30)
        return r.status_code, r.text[:600].replace(K,'<KEY>').replace(G,'<KEY>')
    except Exception as e: return None, str(e)[:200]
tests={
 'crosswalk': ('https://api.data.go.kr/openapi/tn_pubr_public_crosswalk_api', {'serviceKey':K,'type':'json','numOfRows':2,'pageNo':1,'signguNm':'화성시'}),
 'lamp': ('https://api.data.go.kr/openapi/tn_pubr_public_scrty_lmp_api', {'serviceKey':K,'type':'json','numOfRows':2,'pageNo':1}),
 'cctv': ('https://api.data.go.kr/openapi/tn_pubr_public_cctv_api', {'serviceKey':K,'type':'json','numOfRows':2,'pageNo':1}),
 'holiday': ('https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo', {'serviceKey':K,'solYear':'2026','solMonth':'12','_type':'json'}),
 'gbis_route_info': ('https://apis.data.go.kr/6410000/busrouteservice/v2/getBusRouteInfoItemv2', {'serviceKey':K,'routeId':'233000378','format':'json'}),
 'catalog_15163060': ('https://www.data.go.kr/catalog/15163060/openapi.json', {}),
}
for n,(u,p) in tests.items():
    s,t=get(u,p); print('##',n,s); print(t)
