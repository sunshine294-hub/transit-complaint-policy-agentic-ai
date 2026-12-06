
import re, requests, truststore
truststore.inject_into_ssl()
t=requests.get('https://www.data.go.kr/data/15028201/standard.do',headers={'User-Agent':'Mozilla/5.0'},timeout=30).text
for m in re.finditer('화성',t):
    s=t[max(0,m.start()-700):m.start()+500]
    print('----');print(re.sub(r'\s+',' ',s)); break
for pat in ['fn_fileDown','fileDown','Download(','download(','standardDown','csvDown']:
    i=t.find(pat)
    if i>=0: print('==',pat, re.sub(r'\s+',' ',t[i-200:i+400]))
