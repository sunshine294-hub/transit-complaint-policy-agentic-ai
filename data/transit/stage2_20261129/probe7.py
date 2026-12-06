
import re, requests, truststore, json
truststore.inject_into_ssl()
s=requests.Session(); s.headers.update({'User-Agent':'Mozilla/5.0','X-Requested-With':'XMLHttpRequest'})
for pk,kw in [('15028201','경기'),('15013094','경기'),('15028201','경찰'),('15013094','화성')]:
    r=s.get('https://www.data.go.kr/tcs/dss/stdFileList.do',params={'publicDataPk':pk,'searchKeyword2':kw,'pageIndex':1},timeout=30)
    rows=re.findall(r'data-public-pk="([^"]+)".*?</span>\s*([^<]+?)\s*</a>.*?<td>(\d{4}-\d\d-\d\d)</td>',r.text,re.S)
    print(pk,kw,rows[:12])
r=s.post('https://www.data.go.kr/tcs/dss/selectDpkDetailInfo.do',data={'publicDataDetailPk':'uddi:afb543b3-9ea1-40c8-ab11-981ed028369a'},timeout=30)
t=r.text
for k in ['fileDown','atchFileId','download','Down(']:
    for m in list(re.finditer(k,t))[:3]: print('==',k,re.sub(r'\s+',' ',t[max(0,m.start()-300):m.start()+300]))
