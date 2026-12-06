"""Non-authenticated official GET collector; no login/application/API keys."""
from pathlib import Path
from datetime import datetime,timezone
import urllib.request,urllib.error,json,hashlib,sys
BASE=Path(__file__).resolve().parent
OPENER=urllib.request.build_opener(urllib.request.HTTPCookieProcessor())
SOURCES={
'gg_home_session':'https://data.gg.go.kr/',
'gg_metropolitan_screen_session':'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=96F1E7F440966B9486CB39084852&infSeq=3',
'gg_metropolitan_sheet':'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=96F1E7F440966B9486CB39084852&infSeq=1',
'gits_2025_od_attachment_page':'https://gits.gg.go.kr/web/boardOrigin/webBoardOriginView.do?boardNo=1964&boardOrder=1703',
'gits_2024_od_attachment_page':'https://gits.gg.go.kr/web/boardOrigin/webBoardOriginView.do?boardNo=1959&boardOrder=1698',
'gg_metropolitan_link':'https://www.data.go.kr/tcs/dss/selectApiLinkUrl.do?publicDataPk=15163060',
'gg_od_link':'https://www.data.go.kr/tcs/dss/selectApiLinkUrl.do?publicDataPk=15121888',
'ktdb_data_guide':'https://www.ktdb.go.kr/www/contents.do?key=202',
'gtc_catalog':'https://www.data.go.kr/tcs/dss/selectDataSetList.do?org=%EA%B2%BD%EA%B8%B0%EA%B5%90%ED%86%B5%EA%B3%B5%EC%82%AC&orgFilter=%EA%B2%BD%EA%B8%B0%EA%B5%90%ED%86%B5%EA%B3%B5%EC%82%AC&conditionType=search',
'gits_raw_board':'https://gits.gg.go.kr/web/boardOrigin/webBoardOriginList.do',
'gits_od_screen':'https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/busOD.do',
'gits_od_definition':'https://gits.gg.go.kr/gtdb/pdfDownload/publicTransport_transferTimepdf.pdf',
'gg_od_catalog':'https://www.data.go.kr/data/15121888/openapi.do',
'ktdb_home':'https://www.ktdb.go.kr/www/index.do',
'gtc_home':'https://www.gtrans.or.kr/',
'h404_official_alias':'https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp',
'gg_transport_privacy':'https://www.gbuspb.kr/userResource/images/privacy/ver05.pdf',
}
SOURCES.update({"gits_2025_od_file":"https://gits.gg.go.kr/common/download2.do?f=fBW%2BaqT7p0pfedR0EeH1SU8BLlcQ0kHyJaW9tMC30yqvw3eGOETK4LchYTsbd5702dRUaeZ1zzgy%0D%0Aj6Zwnu14fadjieQNAlHv99zvDcbydqw%3D%0D%0A","gits_2024_od_file":"https://gits.gg.go.kr/common/download2.do?f=png2D%2BpogeWGvhhNFpw91Qm%2FBN7%2FHSqeAZ14%2BjDQsYa%2BuY09%2F%2FNi6OqlmXHq5BlKHyug1Wk%2F%2Fx8%2B%0D%0AMlvcx3rP6Q%3D%3D%0D%0A","gg_metropolitan_screen":"https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=96F1E7F440966B9486CB39084852&infSeq=3","gg_od_service_screen":"https://data.gg.go.kr/portal/data/service/selectServicePage.do?page=1&rows=10&sortColumn=&sortDirection=&infId=EZOL8S376JX2S29VQIO332623372&infSeq=2&order=&loc="})
def fetch(source_id,url,limit=8*1024*1024):
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    out=BASE/'raw'/stamp;out.mkdir(parents=True,exist_ok=True)
    row={'id':source_id,'url':url,'collected_utc':datetime.now(timezone.utc).isoformat(),'method':'GET'}
    try:
        req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 (public transport research)','Referer':url})
        try: response=OPENER.open(req,timeout=25)
        except urllib.error.HTTPError as exc: response=exc
        with response:
            row.update(status=response.status,final_url=response.url,headers={k:v for k,v in response.headers.items() if k.lower() not in ('set-cookie','cookie','authorization','proxy-authorization')})
            b=response.read(limit+1);row['truncated']=len(b)>limit;b=b[:limit]
            p=out/(source_id+'.bin');p.write_bytes(b)
            row.update(file=str(p.relative_to(BASE)),bytes=len(b),sha256=hashlib.sha256(b).hexdigest())
    except Exception as exc: row.update(error_type=type(exc).__name__,error=str(exc))
    p=out/(source_id+'.meta.json');p.write_text(json.dumps(row,ensure_ascii=False,indent=2),encoding='utf-8')
    print(source_id,row.get('status',row.get('error_type')),row.get('bytes',0))
    return row
if __name__=='__main__':
    if len(sys.argv)>3 and sys.argv[1]=='--url':fetch(sys.argv[2],sys.argv[3],int(sys.argv[4]) if len(sys.argv)>4 else 8*1024*1024)
    else:
        for key,url in SOURCES.items():
            if len(sys.argv)>1 and key not in sys.argv[1:]:continue
            fetch(key,url)
