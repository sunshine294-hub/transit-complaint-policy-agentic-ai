"""Extract the historical GIS CCTV register by official legal-area IDs."""
import collections
import csv
import hashlib
import json
from pathlib import Path
import runpy
import re
from openpyxl import load_workbook

from shapely.geometry import Point, shape
from shapely.ops import unary_union

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[4]
DATA=ROOT/'data'
SOURCE=DATA/'followup/safety_inventory_20261126/cctv/hwaseong_gis_cctv_20230814.source.csv'
CROSSWALK=DATA/'geography/manse_gu_mois_legal_area_age65_202410.csv'
XLSX=DATA/'geography/mois_hwaseong_administrative_code_changes_2026-02-01.xlsx'
BOUNDARY=DATA/'geography/manse_gu_boundary_2026-10-01.geojson'

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read_csv(p,encoding='utf-8-sig'):
    with p.open(encoding=encoding,newline='') as f:return list(csv.DictReader(f))
def write_csv(name,rows,fields):
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
def write_json(name,obj):(HERE/name).write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def main():
    source=read_csv(SOURCE,'cp949');crosswalk=read_csv(CROSSWALK)
    assert len(source)==4586 and len(crosswalk)==120
    # Rebuild the code change mapping from the original MOIS workbook, using
    # the already documented 2025 Sagot-ri rename correction.
    official=runpy.run_path(str(DATA/'geography/build_202410_manse_resident_population.py'))['manse_code_mapping']()
    for r in crosswalk:assert official[r['legal_area_code_2026']]==r['legal_area_code_2024']
    lookup={r['legal_area_code_2024']:r for r in crosswalk};assert len(lookup)==120
    write_csv('manse_legal_area_id_crosswalk.csv',crosswalk,list(crosswalk[0]))
    administrative=[]
    workbook=load_workbook(XLSX,read_only=True,data_only=True)
    for sheet_row,values in enumerate(workbook.active.iter_rows(values_only=True),1):
        if values[4] and '(41591)' in values[4] and values[1]:
            old=re.fullmatch(r'(.+)\s*\(([0-9]{5})\)',values[1].replace('\n',' '))
            new=re.fullmatch(r'(.+)\s*\(([0-9]{5})\)',values[6].replace('\n',' '))
            administrative.append({'town':old[1].strip(),'old_administrative_code_8digits':'41590'+old[2][:3],'new_administrative_code_8digits':'41591'+new[2][:3],'official_workbook_row':sheet_row})
    workbook.close()
    assert len(administrative)==10
    admin_lookup={r['old_administrative_code_8digits']:r for r in administrative}
    write_csv('manse_administrative_town_id_crosswalk.csv',administrative,list(administrative[0]))
    boundary=unary_union([shape(f['geometry']) for f in json.loads(BOUNDARY.read_text('utf-8'))['features']])
    fields=list(source[0])+['id_filter_match','id_filter_basis','matched_legal_area_code_2024','matched_legal_area_code_2026','matched_legal_area_name_2026','matched_manse_town','spatial_boundary_match','gis_source_row_number','administrative_id_match','administrative_id_town','legal_id_vs_administrative_membership_conflict','legal_town_id_agrees_with_legal_ri_prefix']
    all_rows=[];selected=[];disagreements=[]
    for i,r in enumerate(source,2):
        match=lookup.get(r['법정읍면동리'])
        spatial=boundary.covers(Point(float(r['경도(degree)']),float(r['위도(degree)'])))
        item={**r,'id_filter_match':bool(match),'id_filter_basis':'법정읍면동리 == official historical 10-digit legal-area code','matched_legal_area_code_2024':match['legal_area_code_2024'] if match else '', 'matched_legal_area_code_2026':match['legal_area_code_2026'] if match else '', 'matched_legal_area_name_2026':match['legal_area_name_2026'] if match else '', 'matched_manse_town':match['manse_gu_town'] if match else '', 'spatial_boundary_match':spatial,'gis_source_row_number':i}
        admin=admin_lookup.get(r['행정읍면동'])
        item.update({'administrative_id_match':bool(admin),'administrative_id_town':admin['town'] if admin else '', 'legal_id_vs_administrative_membership_conflict':bool(match)!=bool(admin),'legal_town_id_agrees_with_legal_ri_prefix':r['법정읍면동']==r['법정읍면동리'][:8]})
        all_rows.append(item)
        if match:selected.append(item)
        if bool(match)!=spatial:disagreements.append(item)
    write_csv('hwaseong_gis_cctv_20230814_with_id_filter.csv',all_rows,fields)
    write_csv('manse_gu_gis_cctv_20230814_by_legal_area_id.csv',selected,fields)
    write_csv('cctv_id_vs_boundary_disagreements.csv',disagreements,fields)
    write_csv('manse_gu_gis_cctv_20230814_id_and_boundary_agree.csv',[r for r in selected if r['spatial_boundary_match']],fields)
    write_csv('cctv_legal_id_vs_administrative_id_conflicts.csv',[r for r in all_rows if r['legal_id_vs_administrative_membership_conflict']],fields)
    write_csv('cctv_legal_town_vs_ri_id_conflicts.csv',[r for r in all_rows if not r['legal_town_id_agrees_with_legal_ri_prefix']],fields)
    write_json('manse_gu_gis_cctv_20230814_by_legal_area_id.geojson',{'type':'FeatureCollection','features':[{'type':'Feature','id':r['관리번호'],'geometry':{'type':'Point','coordinates':[float(r['경도(degree)']),float(r['위도(degree)'])]},'properties':r} for r in selected]})
    write_json('manse_gu_gis_cctv_20230814_id_and_boundary_agree.geojson',{'type':'FeatureCollection','features':[{'type':'Feature','id':r['관리번호'],'geometry':{'type':'Point','coordinates':[float(r['경도(degree)']),float(r['위도(degree)'])]},'properties':r} for r in selected if r['spatial_boundary_match']]})
    bytown=[]
    for town in sorted({r['matched_manse_town'] for r in selected}):
        batch=[r for r in selected if r['matched_manse_town']==town]
        bytown.append({'town':town,'id_selected_rows':len(batch),'unique_management_ids':len({r['관리번호'] for r in batch}),'unique_cctv_management_ids':len({r['CCTV관리번호'] for r in batch}),'boundary_disagreement_rows':sum(not r['spatial_boundary_match'] for r in batch)})
    write_csv('manse_gu_gis_cctv_by_town.csv',bytown,list(bytown[0]))
    # Preserve an audit of ID cardinality. The API has no management ID, so
    # none is fabricated through coordinate matching.
    id_counter=collections.Counter(r['관리번호'] for r in source)
    cctv_id_counter=collections.Counter(r['CCTV관리번호'] for r in source)
    validation={'source_catalog_url':'https://www.data.go.kr/data/15118266/fileData.do','source_download_url':'https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003144492&fileDetailSn=1','source_member':'RDL_CCTV_PS_202308141427.csv','source_files':{str(p.relative_to(ROOT)):{'sha256':sha(p)} for p in [SOURCE,CROSSWALK,XLSX,BOUNDARY]},'id_field':'법정읍면동리','id_width':10,'crosswalk_rows':len(crosswalk),'crosswalk_validated_against_official_workbook':True,'source_rows':len(source),'selected_by_id_rows':len(selected),'selected_by_boundary_rows':sum(r['spatial_boundary_match'] for r in all_rows),'both_rows':sum(r['id_filter_match'] and r['spatial_boundary_match'] for r in all_rows),'id_only_rows':sum(r['id_filter_match'] and not r['spatial_boundary_match'] for r in all_rows),'boundary_only_rows':sum(not r['id_filter_match'] and r['spatial_boundary_match'] for r in all_rows),'disagreement_rows':len(disagreements),'selected_unique_management_ids':len({r['관리번호'] for r in selected}),'selected_unique_cctv_management_ids':len({r['CCTV관리번호'] for r in selected}),'city_duplicate_management_id_values':{k:n for k,n in id_counter.items() if n>1},'city_duplicate_cctv_management_id_values':{k:n for k,n in cctv_id_counter.items() if n>1},'towns':bytown,'coordinate_matching_to_latest_api':'not attempted; same coordinate or nearest neighbor does not establish persistent management ID','latest_api_source_row_id':'collection page/row ID only; not a facility or camera management ID','cautions':['Historical GIS extract date is August 2023, not a verified November 2026 register.','The original CTV001 code meaning remains unverified; this GIS selection must not be labelled confirmed crime-prevention CCTV solely from that code.','Legal-area IDs and spatial geometry may disagree; both results and disagreement rows are preserved.'],'outputs_sha256':{p.name:sha(p) for p in HERE.iterdir() if p.suffix in ['.csv','.geojson']}}
    validation['administrative_id_crosswalk_rows']=len(administrative)
    validation['legal_vs_administrative_membership_conflict_rows']=sum(r['legal_id_vs_administrative_membership_conflict'] for r in all_rows)
    validation['legal_town_field_vs_ri_prefix_conflict_rows']=sum(not r['legal_town_id_agrees_with_legal_ri_prefix'] for r in all_rows)
    validation['administrative_membership_conflict_detail']=[{'source_administrative_id':code,'legal_id_matched_town':town,'rows':n} for (code,town),n in collections.Counter((r['행정읍면동'],r['matched_manse_town']) for r in all_rows if r['legal_id_vs_administrative_membership_conflict']).items()]
    write_json('validation.json',validation)
    print(json.dumps({k:validation[k] for k in ['source_rows','selected_by_id_rows','selected_by_boundary_rows','id_only_rows','boundary_only_rows','selected_unique_management_ids','selected_unique_cctv_management_ids']},ensure_ascii=False))

if __name__=='__main__':main()
