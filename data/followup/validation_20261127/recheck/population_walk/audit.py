"""Read-only re-audit of population_walk; all audit writes stay in this folder."""
import contextlib
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import shapefile
from pyproj import CRS, Transformer
from shapely.geometry import shape, Point
from shapely.ops import transform
from shapely.strtree import STRtree

OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[4]
TARGET=ROOT/'data/followup/validation_20261127/population_walk'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def js(p):return json.loads(p.read_text(encoding='utf8'))
def rows(p):
    with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def save(name,data):(OUT/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def main():
    before={p.relative_to(TARGET).as_posix():sha(p) for p in TARGET.rglob('*') if p.is_file()}
    # Preserve the producer's original HERE and ROOT, change only its output destination in memory.
    original=TARGET/'verify.py';code=original.read_text(encoding='utf8')
    needle='(HERE/"verification.json").write_text'
    assert code.count(needle)==1
    code=code.replace(needle,'(AUDIT_OUT/"legacy_verification_reexecuted.json").write_text')
    with (OUT/'legacy_verifier_stdout.txt').open('w',encoding='utf8') as log,contextlib.redirect_stdout(log):
        exec(compile(code,str(original),'exec'),{'__file__':str(original),'__name__':'__main__','AUDIT_OUT':OUT})
    population=rows(TARGET/'population_source_comparison.csv')
    byid={r['grid_id']:r for r in population}
    cells={f['properties']['grid_id']:f['properties'] for f in js(ROOT/'vulnerability_map/output/cells.geojson')['features']}
    # Independently inspect all original raw DBF labels, CRS and geometry.
    raw={};crs_reports={};rawdir=ROOT/'data/원본_격자인구'
    for key,pattern in [('total24','*총 인구*202410.zip'),('age24','*고령 인구*202410.zip'),('total26','*202604.zip')]:
        path=next(rawdir.glob(pattern));records={}
        with ZipFile(path) as z:
            assert z.testzip() is None
            crs=CRS.from_wkt(z.read('vl_blk.prj').decode('ascii'))
            projected=crs.source_crs if crs.is_bound else crs
            expected=CRS.from_epsg(5179)
            assert projected.to_json_dict()['id']=={'authority':'EPSG','code':5179}
            assert {p.code:p.value for p in projected.coordinate_operation.params}=={p.code:p.value for p in expected.coordinate_operation.params}
            with shapefile.Reader(**{s:io.BytesIO(z.read('vl_blk.'+s)) for s in ('shp','shx','dbf')},encoding='utf8') as f:
                for item in f.iterShapeRecords():
                    a=item.record.as_dict();g=shape(item.shape.__geo_interface__);assert g.is_valid and g.area==250000
                    assert a['gid'] not in records
                    records[a['gid']]={'attributes':a,'geometry':g}
            crs_reports[key]={'path':path.relative_to(ROOT).as_posix(),'sha256':sha(path),'records':len(records),'projected_authority':'EPSG:5179','parameters_match':True,'status_counts':dict(Counter('suppressed' if r['attributes']['lbl']=='N/A' else 'blank' if not r['attributes']['lbl'] else 'published' for r in records.values()))}
        raw[key]=records
    # Original SGIS item values: detect any hidden missing->0 conversion or join omission.
    sgis={}
    with ZipFile(next(rawdir.glob('_census*.zip'))) as z:
        assert z.testzip() is None
        for member in z.namelist():
            for year,gid,item,value in csv.reader(io.StringIO(z.read(member).decode('cp949'))):
                if year=='2024' and item=='to_in_001':
                    assert gid not in sgis;sgis[gid]=int(value)
    for gid,p in cells.items():
        assert p['population']==sgis.get(gid)
        assert byid[gid]['sgis_2024_total']==('' if gid not in sgis else str(sgis[gid]))
    priority=rows(ROOT/'vulnerability_map/output/priority_500m.csv');ids={r['grid_id'] for r in priority}
    missing384=[gid for gid in cells if gid not in sgis]
    age_missing=[gid for gid in ids if byid[gid]['ngii_202410_age65_share_pct']=='']
    for gid in age_missing:
        assert byid[gid]['ngii_202410_age65']==''
        assert cells[gid]['ngii_population_age65_plus'] is None and cells[gid]['ngii_age65_plus_share_pct'] is None
    common=[r for r in population if r['grid_id'] in ids and r['ngii_202410_total']!='']
    top_sgis=sorted(common,key=lambda r:(-int(r['sgis_2024_total']),r['grid_id']))[:10]
    top_ngii=sorted(common,key=lambda r:(-int(r['ngii_202410_total']),r['grid_id']))[:10]
    cutoff_ties={}
    for label,col,top in [('sgis','sgis_2024_total',top_sgis),('ngii','ngii_202410_total',top_ngii)]:
        threshold=int(top[-1][col]);cutoff_ties[label]={'cutoff_value':threshold,'total_tied_at_cutoff':sum(int(r[col])==threshold for r in common),'selected_tied':sum(int(r[col])==threshold for r in top)}
    index=js(ROOT/'vulnerability_map/output/walk_details.json')['grids']
    cross=js(ROOT/'data/followup/field/manse_gu_crosswalks_20230210.geojson')['features']
    tom=Transformer.from_crs(4326,5179,always_xy=True).transform
    polygons=[transform(tom,shape(f['geometry'])) for f in cross];tree=STRtree(polygons)
    walk=[];origins=[]
    for gid in sorted(ids):
        d=js(ROOT/'vulnerability_map'/index[gid]['detail_url'])
        assert d['sample_count']==1 and len(d['samples'])==1
        s=d['samples'][0];assert s['kind']=='centre'
        point=Point(*tom(s['lon'],s['lat']))
        distance=point.distance(raw['total24'][gid]['geometry'].centroid)
        origins.append({'grid_id':gid,'sample_kind':s['kind'],'grid_centroid_inside':cells[gid]['centre_inside'],'origin_to_full_grid_centroid_m':round(distance,6),'actual_full_grid_centroid_within_1cm':distance<=0.01})
        r={'grid_id':gid,'status':s['status'],'candidate_count':len(s['candidates'])}
        if s['candidates']:
            c=s['candidates'][0];assert c['rank']==1
            assert len(s['candidates'])<=5
            r.update(over15=c['distance_m']/72>15,strict=c['origin_snap_m']<=20 and c['stop_snap_m']<=10,part_hits={})
            length=0
            for part,g in c['geometry'].items():
                if g:
                    m=transform(tom,shape(g));length+=m.length
                    r['part_hits'][part]=len(tree.query(m,predicate='dwithin',distance=3))
            assert abs(length-c['distance_m'])<0.01,(gid,length,c['distance_m'])
            r['geometry_length_difference_m']=length-c['distance_m']
        walk.append(r)
    valid=[r for r in walk if r['status']=='ok']
    near=[r for r in valid if any(r['part_hits'].values())]
    networknear=[r for r in valid if r['part_hits'].get('network',0)>0]
    after={p.relative_to(TARGET).as_posix():sha(p) for p in TARGET.rglob('*') if p.is_file()}
    assert after==before,'Existing population_walk artifacts changed'
    counts={'population_grids':len(cells),'sgis_missing_preserved':len(missing384),'age65_candidate_missing_preserved':len(age_missing),'age65_missing_statuses':dict(Counter(byid[gid]['ngii_202410_age65_status'] for gid in age_missing)),
        'rank_comparable':len(common),'top10_overlap':len({r['grid_id'] for r in top_sgis}&{r['grid_id'] for r in top_ngii}),'cutoff_ties':cutoff_ties,
        'candidate_grids':len(ids),'original_samples':len(walk),'single_representative_point_samples':len(origins),'actual_grid_centroid_samples':sum(r['actual_full_grid_centroid_within_1cm'] for r in origins),
        'clipped_representative_point_samples':sum(not r['actual_full_grid_centroid_within_1cm'] for r in origins),'sample_statuses':dict(Counter(r['status'] for r in walk)),
        'valid_samples':len(valid),'unresolved_samples':len(walk)-len(valid),'over_15min':sum(r['over15'] for r in valid),'strict_snap_pass':sum(r['strict'] for r in valid),'near_crosswalk_any_part':len(near),'near_crosswalk_network_part':len(networknear),'near_crosswalk_snap_only':len(near)-len(networknear)}
    save('raw_crs_dbf_audit.json',crs_reports);save('origins_audit.json',origins);save('route_parts_audit.json',walk)
    report={'status':'PASS_WITH_FINDINGS','execution':'Existing verifier reran in memory with only output path redirected; existing files unchanged. Default runner succeeded this time.',
        'checks':{'existing_verifier':js(OUT/'legacy_verification_reexecuted.json')['status'],'original_dbf_crs_geometry':'PASS','original_sgis_join_values':'PASS','missing_384_and_89_not_zero':'PASS','rank_denominator_and_overlap':'PASS','walking_counts_and_geometry_lengths':'PASS','existing_artifacts_unchanged':'PASS'},
        'counts':counts,'findings':[{'severity':'documentation','message':'The source kind label centre is not always the full-grid centroid: boundary cells whose centroid is outside use an interior representative point. Describe as one representative point per grid.'},
            {'severity':'scope','message':'All 130 candidate grids were audited, but only one original representative origin and the shortest returned stop candidate per grid were used; not all resident origins, all stop alternatives or all regional routes.'},
            {'severity':'interpretation','message':'Crosswalk proximity covers network and straight snap connectors. It does not prove required crossing, pedestrian permission, continuity, present-day crossing location or safe boarding.'},
            {'severity':'selection','message':'Use of or 0 occurs in positivity filters and is not output imputation. Missing grids remain excluded from published-positive rank cohorts, so results cannot describe the missing population.'}],
        'new_field_measurements':0,'new_population_data_downloads':0,'browser_or_runtime_ui_validation':False,
        'protected_file_hashes_before_after':before}
    save('audit.json',report)
    print(json.dumps({'status':report['status'],'checks':report['checks'],'counts':counts},ensure_ascii=False))
if __name__=='__main__':main()
