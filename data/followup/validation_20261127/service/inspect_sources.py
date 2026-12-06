import csv, math
from pathlib import Path
ROOT=Path(__file__).resolve().parents[4]
def read(p): return list(csv.DictReader((ROOT/p).open(encoding='utf-8-sig')))
st=[s for s in read('data/followup/service/manse_route_registry_20261125/manse_route_stations.csv') if s['route_id']=='233000378' and s['explicit_nonboarding_label']=='0']
d={h['암호화요양기호']:h for h in read('data/destinations/hira_hwaseong_hospital_details_202609.csv')}
def dist(h,s):
 x,y=float(h['좌표(X)']),float(h['좌표(Y)']); a,b=float(s['x']),float(s['y']); return math.hypot((x-a)*math.cos(math.radians(y)),y-b)*111195
for h in read('data/destinations/hira_hwaseong_hospitals_202609.csv'):
 if h['시군구코드명']!='화성만세구' or h['암호화요양기호'] not in d or not h['좌표(X)'] or not h['좌표(Y)']:continue
 near=sorted([(dist(h,s),s) for s in st],key=lambda x:x[0])
 if near[0][0]<=500:
  dt=d[h['암호화요양기호']]; print(h['요양기관명'],round(near[0][0]),near[0][1]['stationName'],near[0][1]['stationSeq'],dt['진료시작시간_토요일'],dt['진료종료시간_토요일'],dt['진료시작시간_일요일'],dt['진료종료시간_일요일'])
