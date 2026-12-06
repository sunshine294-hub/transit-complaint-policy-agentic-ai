"""Archive official schedule discovery pages and current terminal summaries."""
import csv,hashlib,json,re
from datetime import datetime,timedelta,timezone
from pathlib import Path
import requests,truststore
from bs4 import BeautifulSoup
HERE=Path(__file__).resolve().parent
truststore.inject_into_ssl();session=requests.Session();report=[]
targets={
 'operator_h404_list':'https://www.hu.or.kr/user/bbs/BD_selectBbsList.do?q_bbsCode=1041',
 'city_bus_notices':'https://www.hscity.go.kr/www/user/bbs/BD_selectBbsList.do?q_bbsCode=1162',
 'kd_operator':'https://www.buspia.co.kr/subpage/bus/in_info.php',
 'ktdb_gtfs_notice':'https://www.ktdb.go.kr/www/selectBbsNttView.do?bbsNo=2&key=45&nttNo=3831',
 'ktdb_gtfs_catalog':'https://ktdb.go.kr/www/newAddPbldataReqstData.do?clTy=1&key=202'}
for name,url in targets.items():
    record={'name':name,'url':url,'retrieved_at_kst':datetime.now(timezone(timedelta(hours=9))).isoformat()}
    try:
        r=session.get(url,timeout=(6,18));r.raise_for_status();(HERE/(name+'.source.html')).write_bytes(r.content)
        soup=BeautifulSoup(r.content,'html.parser');text=soup.get_text(' ',strip=True)
        (HERE/(name+'.extracted.txt')).write_text(text,encoding='utf-8')
        record.update(status='downloaded',http_status=r.status_code,bytes=len(r.content),sha256=hashlib.sha256(r.content).hexdigest(),
            relevant_links=[{'title':a.get_text(' ',strip=True),'href':a.get('href')} for a in soup.select('a[href]') if any(k in a.get_text() for k in ('H404','20-3','20-4','400A','GTFS','2026년 11'))][:35])
    except Exception as exc:record.update(status='failed',error=f'{type(exc).__name__}: {exc}')
    report.append(record)
    print(json.dumps({'source':name,'status':record['status']}),flush=True)
records=[];flat=[]
for name,route in [('H404','233000378'),('400','200000008'),('400A','233000377'),('20-3','241244011'),('20-4','241244012')]:
    url='https://m.gbis.go.kr/api/routeDetail?routeId='+route
    try:
        r=session.get(url,timeout=(6,12));r.raise_for_status();payload=r.json();item=payload['record'];assert str(item['routeId'])==route
        records.append({'url':url,'http_status':r.status_code,'retrieved_at_kst':datetime.now(timezone(timedelta(hours=9))).isoformat(),'route_id':route,'payload':payload})
        for prefix,day_type in [('', 'weekday'),('sat','saturday'),('sun','sunday'),('we','weekend_combined')]:
            fields={k:item.get(prefix+k[0].upper()+k[1:] if prefix else k) for k in ('upFirstTime','upLastTime','downFirstTime','downLastTime','peekAlloc','nPeekAlloc')}
            flat.append({'route_name':name,'route_id':route,'data_kind':'published_terminal_summary_not_trip_schedule','day_type':day_type,'start_station':item.get('startStationName'),'end_station':item.get('endStationName'),**fields,'source_url':url,'effective_date':None,'retrieved_at_kst':records[-1]['retrieved_at_kst']})
    except Exception as exc:records.append({'url':url,'route_id':route,'error':f'{type(exc).__name__}: {exc}'})
(HERE/'gbis_terminal_summaries.source.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in records),encoding='utf-8')
if flat:
    with (HERE/'published_terminal_summary_by_day.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(flat[0]));w.writeheader();w.writerows(flat)
(HERE/'official_source_acquisition.json').write_text(json.dumps({'web_sources':report,'gbis_routes_requested':5,'gbis_success_count':sum('payload' in r for r in records),'summary_rows':len(flat),'current_stop_level_trip_schedule_acquired':False},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'web_source_statuses':[(r['name'],r['status']) for r in report],'gbis_success':sum('payload' in r for r in records),'summary_rows':len(flat)}),flush=True)
