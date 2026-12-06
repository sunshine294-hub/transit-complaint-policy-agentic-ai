from pathlib import Path
import requests,json,re,shutil
from bs4 import BeautifulSoup
ROOT=Path(__file__).resolve().parent
URL='https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=20006'
if __name__=='__main__':
 r=requests.get(URL,timeout=40);r.raise_for_status()
 (ROOT/'source_page.html').write_bytes(r.content)
 soup=BeautifulSoup(r.content,'html.parser')
 print('DISK_FREE_GIB',round(shutil.disk_usage(ROOT).free/1024**3,2))
 for node in soup.find_all(['select','script']):
  text=str(node)
  if node.name=='select' or any(s in text for s in ['download','fileList','file_list','ajax']):
   print(text[:25000])
