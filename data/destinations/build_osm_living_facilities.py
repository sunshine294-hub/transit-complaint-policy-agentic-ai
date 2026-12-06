"""Extract named public OSM living facilities; run from repository root.

OSM data is not an official or exhaustive facility registry.
"""
import sys,json,hashlib
from pathlib import Path
from itertools import accumulate
from facility_types import annotate_facility
sys.path.insert(0,str(Path('vulnerability_map').resolve()))
import walk,inspect
# Add the OSM way identity omitted by the existing geometry-only reader.
exec(inspect.getsource(walk._pbf_message_types).replace('"Way": [("keys"', '"Way": [("id", 1, field.TYPE_INT64), ("keys"'), walk.__dict__)
from walk import _pbf_blocks
from shapely.geometry import shape,Point,Polygon
from shapely.ops import unary_union
boundary=unary_union([shape(f['geometry']) for f in json.load(open('data/geography/manse_gu_boundary_2026-10-01.geojson',encoding='utf-8-sig'))['features']])
west,south,east,north=boundary.bounds
rows=[];ways=[];needed=set();coords={}
def category(tags):
 a=tags.get('amenity',''); l=tags.get('leisure','')
 return {'library':'library','school':'education','college':'education','university':'education','townhall':'public_service','community_centre':'community','social_facility':'welfare'}.get(a) or ('sports' if l in ['sports_centre','stadium'] else None)
def within(p):return west<=p[0]<=east and south<=p[1]<=north and boundary.covers(Point(p))
def save(typ,ident,tags,p,meaning):
 c=category(tags)
 if c and tags.get('name') and within(p):rows.append(dict(id=f'osm-{typ}-{ident}',category=c,name=tags['name'],lon=p[0],lat=p[1],address=tags.get('addr:full','') or ' '.join(tags.get('addr:'+k,'') for k in ['city','street','housenumber']).strip(),kind=tags.get('amenity') or tags.get('leisure'),sourceTags={k:v for k,v in tags.items() if k in {'amenity','leisure','name','name:ko','isced:level','school:level','education:level','social_facility','social_facility:for','sport','government','office','community_centre','community_centre:for'}},referenceDate='2026-11-23',source=f'https://www.openstreetmap.org/{typ}/{ident}',coordinateMeaning=meaning,sourceType='OpenStreetMap 공개 지도 태그 · 공식 시설목록 아님'))
source='data/osm/south-korea-261123.osm.pbf'
for block in _pbf_blocks(source):
 strings=[x.decode('utf8') for x in block.stringtable.s];scale=block.granularity if block.HasField('granularity') else 100
 def coordinate(lon,lat):return ((block.lon_offset+scale*lon)*1e-9,(block.lat_offset+scale*lat)*1e-9)
 for g in block.primitivegroup:
  stream=iter(g.dense.keys_vals)
  for ident,lat,lon in zip(accumulate(g.dense.id),accumulate(g.dense.lat),accumulate(g.dense.lon)):
   tags={}
   while (key:=next(stream,0)):tags[strings[key]]=strings[next(stream)]
   p=coordinate(lon,lat)
   if west-.02<=p[0]<=east+.02 and south-.02<=p[1]<=north+.02:coords[ident]=p
   if category(tags):save('node',ident,tags,p,'OSM 지점 좌표 · 실제 출입구 미확인')
  for n in g.nodes:
   tags={strings[k]:strings[v] for k,v in zip(n.keys,n.vals)};p=coordinate(n.lon,n.lat)
   if west-.02<=p[0]<=east+.02 and south-.02<=p[1]<=north+.02:coords[n.id]=p
   if category(tags):save('node',n.id,tags,p,'OSM 지점 좌표 · 실제 출입구 미확인')
  for w in g.ways:
   tags={strings[k]:strings[v] for k,v in zip(w.keys,w.vals)}
   if category(tags) and tags.get('name'):ways.append((w.id,tags,list(accumulate(w.refs))))
for ident,tags,refs in ways:
 points=[coords[i] for i in refs if i in coords]
 if len(points)!=len(refs) or not points:continue
 p=Polygon(points).representative_point() if len(points)>=4 and refs[0]==refs[-1] else Point(points[0])
 save('way',ident,tags,(p.x,p.y),'OSM 시설 형상 내부 대표점 · 실제 출입구 미확인')
# Prefer a mapped area over a same-named point to avoid obvious duplicate facilities.
unique={}
for r in rows:
 key=(r['category'],r['name'])
 if key not in unique or r['id'].startswith('osm-way-'):unique[key]=r
with open(source,'rb') as source_file:source_hash=hashlib.file_digest(source_file,'sha256').hexdigest()
out={'facilities':[annotate_facility(r) for r in unique.values()],'source':source,'sourceSha256':source_hash,'sourceDate':'2026-11-23','scope':'만세구 경계 내부의 이름 있는 OSM 생활시설. 전수 시설목록 아님. 운영·출입구·등록상태 미확인.','classificationScope':'원본 OSM 태그와 시설명에 근거한 화면 세부분류. 법정 시설 등록·현재 운영 확인 아님. 근거 부족은 세부유형 미확인.','license':'© OpenStreetMap contributors · ODbL 1.0'}
Path('data/destinations/manse_osm_living_facilities_20261123.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf8')
from collections import Counter
print(Counter(r['category'] for r in out['facilities']))
