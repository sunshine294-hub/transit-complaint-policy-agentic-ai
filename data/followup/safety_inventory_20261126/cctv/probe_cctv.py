import csv, io, json, os, sys, zipfile
from pathlib import Path
import requests

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.stdout.reconfigure(encoding='utf-8')

def probe_api():
    env = dict(line.split('=', 1) for line in (ROOT / '.env').read_text('utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
    key = env['GG_DATA_DREAM_API_KEY'].strip().strip('"\'')
    r = requests.get('https://openapi.gg.go.kr/CCTV', params={'KEY':key,'Type':'json','pIndex':1,'pSize':1000,'MANAGE_INST_NM':'화성'}, timeout=45)
    (HERE / 'gg_hwaseong_key_probe.source.json').write_bytes(r.content)
    a=r.json()
    if 'CCTV' in a:
        print('API head',a['CCTV'][0]); rows=a['CCTV'][1]['row']; print('rows',len(rows),'first',rows[:1])
    else: print('API error',a)

def inspect_gis():
    import pandas as pd
    path=HERE.parent / 'signals/hwaseong_gis_20230810.source.zip'
    with zipfile.ZipFile(path) as z:
        for n in z.namelist():
            if '시스템정의서_도로.xls' in n:
                b=z.read(n); (HERE/'gis_roads_system_definition.source.xls').write_bytes(b)
                book=pd.ExcelFile(io.BytesIO(b)); print('sheets',book.sheet_names)
                for sheet in book.sheet_names:
                    df=pd.read_excel(book,sheet_name=sheet,header=None)
                    mask=df.apply(lambda col: col.astype(str).str.contains('CTV00|CCTV|방범',regex=True)).any(axis=1)
                    ids=[i for i,m in enumerate(mask) if m]
                    for i in ids:print('sheet',sheet,'row',i,df.iloc[max(0,i-2):min(len(df),i+9)].fillna('').to_string(index=False,header=False))

if __name__ == '__main__':
    if '--api' in sys.argv: probe_api()
    else: inspect_gis()
