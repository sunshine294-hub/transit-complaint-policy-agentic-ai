
import re, requests, truststore, json
truststore.inject_into_ssl()
s=requests.Session(); s.headers.update({'User-Agent':'Mozilla/5.0','X-Requested-With':'XMLHttpRequest'})
for pk in ['15028201','15017321','15013094']:
    r=s.get('https://www.data.go.kr/tcs/dss/stdFileList.do',params={'publicDataPk':pk,'searchKeyword2':'화성','pageIndex':1},timeout=30)
    print('==',pk,r.status_code,r.headers.get('Content-Type'))
    print(r.text[:1500])
