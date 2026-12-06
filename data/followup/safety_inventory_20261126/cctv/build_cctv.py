"""Validate saved official CCTV pages and preserve row/coordinate counts separately."""
import collections
import csv
import hashlib
import io
import json
import math
import zipfile
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.ops import unary_union
from pyproj import Transformer

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
BOUNDARY=ROOT/'data/geography/manse_gu_boundary_2026-10-01.geojson'

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def write_json(name,value): (HERE/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def write_csv(name,rows,columns):
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=columns);w.writeheader();w.writerows(rows)
def coords(r): return r.get('REFINE_WGS84_LOGT'),r.get('REFINE_WGS84_LAT')
def valid(r):
    x,y=coords(r)
    return isinstance(x,(int,float)) and isinstance(y,(int,float)) and math.isfinite(x) and math.isfinite(y) and 125<x<129 and 35<y<39
def camera_sum(rows): return sum(float(r['CAMERA_CNT'] or 0) for r in rows)
def stats(rows,fields):
    points=[r for r in rows if valid(r)]
    return {'source_rows':len(rows),'published_camera_count_sum':camera_sum(rows),'exact_distinct_records':len({json.dumps({k:r[k] for k in fields},sort_keys=True,ensure_ascii=False) for r in rows}),'valid_coordinate_rows':len(points),'invalid_or_missing_coordinate_rows':len(rows)-len(points),'unique_valid_coordinate_pairs':len({coords(r) for r in points}),'purpose_rows':dict(collections.Counter(r['INSTL_PUPRS_DIV_NM'] for r in rows))}

def main():
    acquisition=json.loads((HERE/'gg_api_acquisition.json').read_text('utf-8'))
    boundary_bytes=BOUNDARY.read_bytes();boundary=unary_union([shape(f['geometry']) for f in json.loads(boundary_bytes)['features']]);assert boundary.is_valid and not boundary.is_empty
    rows=[];fields=None
    for page in acquisition['pages']:
        path=HERE/'gg_api_pages'/f"page_{page['page']:03d}.source.json"
        assert digest(path)==page['sha256']
        payload=json.loads(path.read_text('utf-8'))['CCTV'];head=payload[0]['head'];batch=payload[1]['row']
        assert head[0]['list_total_count']==acquisition['reported_total'] and len(batch)==page['rows']
        for i,r in enumerate(batch,1):
            if fields is None:fields=list(r)
            assert set(r)==set(fields)
            r={**r,'source_page':page['page'],'source_row_in_page':i,'source_row_id':f"gg_cctv_p{page['page']:03d}_r{i:04d}"}
            rows.append(r)
    assert len(rows)==acquisition['reported_total']==acquisition['downloaded_rows']
    assert all('화성' in r['MANAGE_INST_NM'] for r in rows)
    dates=sorted({r['DATA_STD_DE'] for r in rows});latest=dates[-1]
    selected=[r for r in rows if r['DATA_STD_DE']==latest]
    missing=[r for r in selected if not valid(r)]
    manse=[r for r in selected if valid(r) and boundary.covers(Point(*coords(r)))]
    columns=fields+['source_page','source_row_in_page','source_row_id']
    write_csv(f'hwaseong_cctv_{latest}.csv',selected,columns)
    write_csv(f'hwaseong_cctv_{latest}_invalid_coordinates.csv',missing,columns)
    missing_manse=[r for r in missing if '만세구' in ((r['REFINE_ROADNM_ADDR'] or '')+' '+(r['REFINE_LOTNO_ADDR'] or ''))]
    write_csv(f'manse_gu_security_cctv_{latest}_address_only_invalid_coordinates.csv',missing_manse,columns)
    write_csv(f'manse_gu_security_cctv_{latest}.csv',manse,columns)
    features=[{'type':'Feature','id':r['source_row_id'],'geometry':{'type':'Point','coordinates':coords(r)},'properties':r} for r in manse]
    write_json(f'manse_gu_security_cctv_{latest}.geojson',{'type':'FeatureCollection','features':features})
    groups=collections.defaultdict(list)
    for r in manse:groups[coords(r)].append(r)
    locations=[]
    for (x,y),group in sorted(groups.items()):
        locations.append({'longitude':x,'latitude':y,'published_rows':len(group),'published_camera_count_sum':camera_sum(group),'purposes':'|'.join(sorted({r['INSTL_PUPRS_DIV_NM'] for r in group})),'source_row_ids':'|'.join(r['source_row_id'] for r in group)})
    write_csv(f'manse_gu_security_cctv_{latest}_coordinate_groups.csv',locations,list(locations[0]))
    write_json(f'manse_gu_security_cctv_{latest}_coordinate_groups.geojson',{'type':'FeatureCollection','features':[{'type':'Feature','geometry':{'type':'Point','coordinates':[r['longitude'],r['latitude']]},'properties':r} for r in locations]})
    by_date={d:stats([r for r in rows if r['DATA_STD_DE']==d],fields) for d in dates}
    report={'source_url':'https://openapi.gg.go.kr/CCTV','catalog_url':acquisition['catalog_url'],'downloaded_at_utc':acquisition['downloaded_at_utc'],'pagination_complete':True,'pagination_note':'All reported rows received once by page order; source has no unique equipment ID and page-overlap/identical-equipment ambiguity cannot be resolved.','api_total_rows':len(rows),'by_data_standard_date':by_date,'selected_data_standard_date':latest,'hwaseong_selected':stats(selected,fields),'manse_boundary_selected':stats(manse,fields),'boundary_file':str(BOUNDARY.relative_to(ROOT)),'boundary_sha256':hashlib.sha256(boundary_bytes).hexdigest(),'spatial_predicate':'boundary covers source WGS84 point','geojson_crs':'EPSG:4326; longitude, latitude','missing_coordinate_address_manse_rows':sum('만세구' in ((r['REFINE_ROADNM_ADDR'] or '')+' '+(r['REFINE_LOTNO_ADDR'] or '')) for r in missing),'cautions':['Two data dates are separated; 20240723 and 20260201 rows are not summed as one inventory.','API records have no facility/equipment management ID. Exact identical records may be multiple co-located cameras or duplicate records; no assumption is made.','Published CAMERA_CNT sum is not independently verified physical camera total. Coordinate groups are source coordinate pairs, not verified installation sites.','Invalid/missing coordinate rows remain in city CSV; excluded from spatial extraction. No absence or zero-camera inference is allowed.','The 2026-02-01 standard date is the newest date in the acquired API; physical additions after that date are not established.']}
    project=Transformer.from_crs(4326,5179,always_xy=True).transform
    site_rows=[];nearby=[]
    for site_id,lon,lat in [('60022',126.7653333,37.1726500),('60023',126.7652333,37.1724500)]:
        center=Point(*project(lon,lat))
        within=[]
        for r in selected:
            if not valid(r):continue
            distance=center.distance(Point(*project(*coords(r))))
            if distance<=500:
                within.append(r);nearby.append({'site_id':site_id,'distance_metres':round(distance,3),**r})
        site_rows.append({'site_id':site_id,'longitude':lon,'latitude':lat,'radius_metres':500,'published_rows':len(within),'published_camera_count_sum':camera_sum(within),'unique_coordinate_pairs':len({coords(r) for r in within}),'purpose_rows':dict(collections.Counter(r['INSTL_PUPRS_DIV_NM'] for r in within))})
    report['bio_valley_sites_500m']=site_rows
    report['distance_crs']='EPSG:5179; Euclidean distance, not walking route distance'
    write_csv('bio_valley_security_cctv_within_500m.csv',nearby,['site_id','distance_metres']+columns)
    write_json('bio_valley_security_cctv_500m_summary.json',site_rows)
    # Preserve the historical GIS counterpart separately; its CTV001 code is not labelled as crime prevention without a dictionary.
    archive=HERE.parent/'signals/hwaseong_gis_20230810.source.zip'
    if archive.exists():
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            member=next(n for n in z.namelist() if n.endswith('RDL_CCTV_PS_202308141427.csv'))
            content=z.read(member);(HERE/'hwaseong_gis_cctv_20230814.source.csv').write_bytes(content)
        historical=list(csv.DictReader(io.StringIO(content.decode('cp949'))))
        chosen=[r for r in historical if boundary.covers(Point(float(r['경도(degree)']),float(r['위도(degree)'])))]
        write_csv('manse_gu_gis_cctv_20230814.csv',chosen,list(historical[0]))
        report['historical_gis']={'catalog_url':'https://www.data.go.kr/data/15118266/fileData.do','source_url':'https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003144492&fileDetailSn=1','zip_sha256':digest(archive),'member':member,'member_sha256':hashlib.sha256(content).hexdigest(),'encoding':'cp949','city_rows':len(historical),'manse_rows':len(chosen),'manse_unique_coordinates':len({(r['경도(degree)'],r['위도(degree)']) for r in chosen}),'cctv_classification_codes':dict(collections.Counter(r['CCTV구분'] for r in historical)),'classification_caution':'CTV001 meaning not verified; historical GIS is not labelled as security-purpose solely from this code.'}
    report['output_sha256']={p.name:digest(p) for p in HERE.glob('*.csv')}
    report['output_sha256'].update({p.name:digest(p) for p in HERE.glob('*.geojson')})
    write_json('validation.json',report)
    print(json.dumps({'complete_api_rows':len(rows),'latest_date':latest,'latest_city_rows':len(selected),'manse_rows':len(manse),'manse_coordinate_groups':len(groups),'missing_coordinates':len(missing)},ensure_ascii=False))

if __name__=='__main__':main()
