
import re, sys, json, hashlib, requests, truststore, datetime, pathlib
truststore.inject_into_ssl()
H={'User-Agent':'Mozilla/5.0'}
out=pathlib.Path('data/transit/stage2_20261129/raw'); out.mkdir(parents=True, exist_ok=True)
log=[]
for pk,name in [('15028201','전국횡단보도표준데이터'),('15017321','전국보안등정보표준데이터'),('15013094','전국CCTV표준데이터')]:
    s=requests.Session(); s.headers.update(H)
    page=s.get(f'https://www.data.go.kr/data/{pk}/standard.do',timeout=60).text
    form=re.search(r'<form[^>]*id="downFrm".*?</form>',page,re.S)
    fields=dict(re.findall(r'name="([^"]+)"[^>]*value="([^"]*)"',form.group(0))) if form else {}
    fields.update({'publicDataPk':pk,'publicDataSj':name,'file':'csv'})
    r=s.post('https://www.data.go.kr/tcs/dss/stdFileDown.do',data=fields,timeout=600,stream=True)
    p=out/f'{pk}_{name}.download'
    h=hashlib.sha256(); n=0
    with open(p,'wb') as f:
        for c in r.iter_content(1<<20): f.write(c); h.update(c); n+=len(c)
    log.append({'pk':pk,'name':name,'status':r.status_code,'ctype':r.headers.get('Content-Type'),'disp':r.headers.get('Content-Disposition'),'bytes':n,'sha256':h.hexdigest(),'form_fields':sorted(fields),'utc':datetime.datetime.utcnow().isoformat()})
json.dump(log,open(out/'download_log.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
print(json.dumps(log,ensure_ascii=False,indent=1))
