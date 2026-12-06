
import re, requests, truststore
truststore.inject_into_ssl()
s=requests.Session(); s.headers.update({'User-Agent':'Mozilla/5.0','X-Requested-With':'XMLHttpRequest'})
r=s.post('https://www.data.go.kr/tcs/dss/selectDpkDetailInfo.do',data={'publicDataDetailPk':'uddi:afb543b3-9ea1-40c8-ab11-981ed028369a'},timeout=30)
t=r.text
for k in ['fileDown','atchFileId','fileDetailSn','onclick']:
    for m in list(re.finditer(re.escape(k),t))[:3]: print('==',k,re.sub(r'\s+',' ',t[max(0,m.start()-200):m.start()+300]))
for pg in [2,3]:
    r=s.get('https://www.data.go.kr/tcs/dss/stdFileList.do',params={'publicDataPk':'15028201','searchKeyword2':'경기','pageIndex':pg},timeout=30)
    print(pg, re.findall(r'</span>\s*([^<]+?)\s*</a>',r.text))
