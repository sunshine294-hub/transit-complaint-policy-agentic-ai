
import re, requests, truststore
truststore.inject_into_ssl()
t=requests.get('https://www.data.go.kr/data/15028201/standard.do',headers={'User-Agent':'Mozilla/5.0'},timeout=30).text
i=t.find('fn_fileDown : function'); print(re.sub(r'\s+',' ',t[i:i+1500]))
for m in re.finditer(r'<form[^>]*>',t): print('FORM',m.group(0), re.sub(r'\s+',' ',t[m.end():m.end()+600]))
print('PK', re.findall(r'id="publicDataPk"[^>]*',t)[:2])
