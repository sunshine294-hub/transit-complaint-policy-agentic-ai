
import re, requests, truststore
truststore.inject_into_ssl()
t=requests.get('https://www.data.go.kr/data/15028201/standard.do',headers={'User-Agent':'Mozilla/5.0'},timeout=30).text
for k in ['selectStdDataDetailView','colCondition','stdFileDown','stdExcelDown','downFrm']:
    for m in list(re.finditer(k,t))[:4]:
        print('==',k, re.sub(r'\s+',' ',t[max(0,m.start()-300):m.start()+700]))
