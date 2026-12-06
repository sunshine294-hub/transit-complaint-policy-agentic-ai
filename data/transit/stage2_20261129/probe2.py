
import re, json, requests, truststore, sys
truststore.inject_into_ssl()
H={'User-Agent':'Mozilla/5.0'}
out={}
for n,u in {'crosswalk':'https://www.data.go.kr/data/15028201/standard.do','lamp':'https://www.data.go.kr/data/15017321/standard.do','cctv':'https://www.data.go.kr/data/15013094/standard.do','cat15163060':'https://www.data.go.kr/catalog/15163060/openapi.json'}.items():
    try:
        r=requests.get(u,headers=H,timeout=30); t=r.text
        links=sorted(set(re.findall(r'(?:atchFileId|fileDownload|FILE_[0-9A-Za-z_]+|uddi:[0-9a-f-]+|api\.odcloud\.kr[^"\s<]*|apis\.data\.go\.kr[^"\s<]*)',t)))[:15]
        title=re.findall(r'<title>(.*?)</title>',t)
        out[n]={'status':r.status_code,'title':title[:1],'links':links,'len':len(t)}
    except Exception as e: out[n]=str(e)[:200]
# Copernicus DEM tile
try:
    r=requests.head('https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N37_00_E126_00_DEM/Copernicus_DSM_COG_10_N37_00_E126_00_DEM.tif',timeout=30)
    out['copdem']={'status':r.status_code,'len':r.headers.get('Content-Length')}
except Exception as e: out['copdem']=str(e)[:200]
print(json.dumps(out,ensure_ascii=False,indent=1))
