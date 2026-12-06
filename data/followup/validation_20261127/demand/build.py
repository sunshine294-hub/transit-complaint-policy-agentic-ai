"""Rebuild OD coverage and measured crowding proxies without inferring passenger failures."""
from pathlib import Path
from collections import defaultdict, Counter
from datetime import datetime, timezone
import csv
import json
import hashlib
import re
import math
import io
from bs4 import BeautifulSoup
from openpyxl import load_workbook

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
DATA=ROOT/'data'
INPUTS={}
OUTPUTS=[]

def source(path):
    path=path.resolve()
    INPUTS[path.relative_to(ROOT).as_posix()]=hashlib.sha256(path.read_bytes()).hexdigest()
    return path

def rows(path):
    with source(path).open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))

def save(name,records):
    assert records
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(records[0]));w.writeheader();w.writerows(records)
    OUTPUTS.append(name)

def expanded_rows(soup):
    pending={}
    result=[]
    for tr in soup.select('table.main_tb tr'):
        cells=tr.find_all(['td','th'],recursive=False)
        if not cells: continue
        current={k:v[0] for k,v in pending.items()}
        following={k:(v[0],v[1]-1) for k,v in pending.items() if v[1]>1}
        col=0
        for td in cells:
            while col in current: col+=1
            text=td.get_text(' ',strip=True)
            colspan=int(td.get('colspan',1)); rowspan=int(td.get('rowspan',1))
            for offset in range(colspan):
                current[col+offset]=text
                if rowspan>1: following[col+offset]=(text,rowspan-1)
            col+=colspan
        pending=following
        result.append([current.get(c,'') for c in range(max(current)+1)])
    return result

def build_od():
    logs=[json.loads(x) for x in source(HERE/'requests.jsonl').read_text(encoding='utf-8').splitlines()]
    by_file={r['file']:r for r in logs if r.get('sha256')}
    verified=[]; checks=[]; groups=defaultdict(list); excluded=[]; coarse=[]
    for name,log in by_file.items():
        p=source(HERE/name)
        assert INPUTS[p.relative_to(ROOT).as_posix()]==log['sha256'],name
        if name.endswith('.export.bin'):
            w=load_workbook(io.BytesIO(p.read_bytes()),read_only=True,data_only=True)
            values=list(w.active.values);w.close()
            assert len(values)==1 and len(values[0])==1
            excluded.append({'source_file':name,'reason':'single_cell_workbook_no_OD_records','data_rows':0})
            continue
        soup=BeautifulSoup(p.read_text(encoding='utf-8'),'html.parser')
        expanded=expanded_rows(soup)
        totals=[int(r[7].replace(',','')) for r in expanded if len(r)==10 and r[0]=='합계']
        assert len(totals)==1,name
        data=[r for r in expanded if r and r[0].startswith('2026-11-14')]
        selected=log.get('selected_town',log.get('origin_name'))
        direction=log.get('direction','outbound')
        for r in data:
            assert len(r)==10,(name,r)
            if direction=='outbound': assert (r[1],r[2],r[3])==('경기도','화성시',selected),(name,r)
            else: assert (r[4],r[5],r[6])==('경기도','화성시',selected),(name,r)
            item=dict(service_date='2026-11-14',origin_province=r[1],origin_city=r[2],origin_town=r[3],destination_province=r[4],destination_city=r[5],destination_town=r[6],reported_trips=int(r[7].replace(',','')),reported_time_minutes=float(r[8].replace(',','')),reported_distance_m=int(r[9].replace(',','')),source_file=name,transport_scope='general_bus_and_urban_rail_all_routes',time_grain='whole_day',h404_specific=False)
            if '_all_towns_' in name: verified.append(item)
            else:
                assert r[5]=='수원시' and r[6]=='-'
                coarse.append(item)
        if '_all_towns_' in name:
            key=(selected,direction)
            page=int(re.search(r'page(\d+)',name)[1])
            maxpage=max([1]+[int(x) for x in re.findall(r'paging\((\d+)\)',str(soup.select_one('.tbl_paging')))])
            groups[key].append((page,maxpage,totals[0],len(data),sum(int(r[7].replace(',','')) for r in data)))
    for (town,direction),items in sorted(groups.items()):
        maximum=max(x[1] for x in items)
        complete=sorted(x[0] for x in items)==list(range(1,maximum+1))
        assert len({x[2] for x in items})==1
        actual=sum(x[4] for x in items); expected=items[0][2]
        if complete: assert actual==expected,(town,'total_mismatch',actual,expected)
        checks.append(dict(selected_town=town,direction=direction,pages_expected=maximum,pages_acquired=len(items),OD_rows=sum(x[3] for x in items),reported_trips=actual,displayed_total=expected,complete_visible_pages=complete))
    index={tuple(r[k] for k in ('service_date','origin_province','origin_city','origin_town','destination_province','destination_city','destination_town')):r for r in verified}
    assert len(index)==len(verified),'duplicate OD key across acquired outward pages'
    # Inbound/outbound overlap inside Manse must agree and is counted once.
    for row in verified:
        key=tuple(row[k] for k in ('service_date','origin_province','origin_city','origin_town','destination_province','destination_city','destination_town'))
        assert index[key]['reported_trips']==row['reported_trips']
    verified=list(index.values())
    towns=json.loads(source(ROOT/'data/followup/card/no_application_20261127/stcis/hwaseong_group_emd_picker.source.json').read_text(encoding='utf-8'))['listZoneEmd']
    planned=[r['zoneNm'] for r in towns if r['rtryCd']=='41591']
    missing=[t for t in planned if t not in {x['selected_town'] for x in checks}]
    for town in missing:
        attempted=any(r.get('selected_town')==town and '_all_towns_' in r.get('file','') for r in logs)
        checks.append(dict(selected_town=town,direction='outbound',pages_expected=None,pages_acquired=0,OD_rows=0,reported_trips=None,displayed_total=None,complete_visible_pages=False))
    old=rows(ROOT/'data/followup/card/no_application_20261127/stcis/town_OD_to_seodun_20261114.csv')
    for row in old:
        found=[r for r in verified if r['origin_town']==row['origin_name'] and r['destination_town']=='서둔동' and r['destination_city']=='수원시']
        assert len(found)==1 and found[0]['reported_trips']==int(row['reported_trips'])
    complete_towns={x['selected_town'] for x in checks if x['complete_visible_pages'] and x['direction']=='outbound'}
    for row in coarse:
        if row['origin_town'] not in complete_towns: continue
        found=[r for r in verified if r['origin_town']==row['origin_town'] and r['destination_city']=='수원시']
        assert sum(r['reported_trips'] for r in found)==row['reported_trips']
    save('town_od_20261114.csv',verified)
    save('od_page_completeness.csv',checks)
    save('manse_to_suwon_city_20261114.csv',coarse)
    ranking=sorted([r for r in verified if r['origin_town'] in complete_towns and r['origin_city']=='화성시'],key=lambda r:-r['reported_trips'])
    cutoff=math.ceil(len(ranking)*.1)
    threshold=ranking[cutoff-1]['reported_trips']
    high=[dict(r,rank=i+1,exploratory_top_decile_with_ties=r['reported_trips']>=threshold) for i,r in enumerate(ranking)]
    save('outbound_od_demand_ranking.csv',high)
    return dict(OD_rows=len(verified),planned_outbound_towns=10,complete_outbound_towns=len(complete_towns),partial_outbound_towns=sum(x['pages_acquired']>0 and not x['complete_visible_pages'] for x in checks),outbound_towns_with_no_page=len(missing),outbound_towns_unattempted=sum(not any(r.get('selected_town')==t and '_all_towns_' in r.get('file','') for r in logs) for t in missing),page_checks=checks,reported_trips=sum(r['reported_trips'] for r in verified),complete_origins_reported_trips=sum(x['reported_trips'] for x in checks if x['complete_visible_pages']),outbound_reported_OD_rows=len(ranking),outbound_top_decile_ceiling=cutoff,outbound_top_decile_tie_inclusive_rows=sum(r['reported_trips']>=threshold for r in ranking),outbound_top_decile_threshold_trips=threshold,excluded_exports=excluded,positive_controls_old_pairs=2,coarse_suwon_total_controls=len(complete_towns))

def build_crowding():
    files=[DATA/'ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv',DATA/'extra_transit/stcis_h404_stop_hourly_onboard_2026-10-23_to_25.csv',DATA/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_20261031_20261107.csv',DATA/'followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_by_stop_hour_20261114_21.csv']
    days=('2026-10-17','2026-10-24','2026-10-31','2026-11-07','2026-11-14')
    combined={}
    for file in files:
        for r in rows(file):
            if r['service_date'] not in days: continue
            seq=int(r['gbis_stop_sequence']) if 'gbis_stop_sequence' in r else int(r['stcis_stop_sequence'])+1
            hour=r.get('hour',r.get('hour_start_kst'))
            key=(r['service_date'],seq,hour)
            assert key not in combined
            combined[key]=int(r['onboard_reported_people'])
    assert len(combined)==5*124*24
    raw_sources=[DATA/'ridership/stcis_h404_onboard_2026-10-17.source.html',DATA/'extra_transit/stcis_h404_onboard_2026-10-24.source.html',DATA/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_2026-10-31.source.html',DATA/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_2026-11-07.source.html',DATA/'followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_2026-11-14.source.html']
    for day,path in zip(days,raw_sources):
        soup=BeautifulSoup(source(path).read_text(encoding='utf-8'),'html.parser')
        hour_labels=[x.get_text(strip=True) for x in soup.select('#divHeader .tableHeader')]
        counts=[[c.get_text(strip=True).replace(',','') for c in tr.select('td')] for tr in soup.select('#table_div tr#firstTr')]
        assert len(counts)==124 and len(hour_labels)==24
        for seq,values in enumerate(counts,1):
            for h,value in zip(hour_labels,values): assert int(value)==combined[day,seq,h]
    repeated=[]
    for direction,seqs,hours in [('toward_suwon',range(6,15),('17','18')),('toward_bio_valley',range(110,120),('18','19'))]:
        for seq in seqs:
            for hour in hours:
                values=[combined[d,seq,hour] for d in days]
                repeated.append(dict(direction=direction,gbis_stop_sequence=seq,hour_start_kst=hour,saturday_count=5,min_reported_onboard=min(values),median_reported_onboard=sorted(values)[2],max_reported_onboard=max(values),saturdays_reported_onboard_ge30=sum(v>=30 for v in values),saturdays_reported_onboard_ge40=sum(v>=40 for v in values),value_unit='published_stop_hour_onboard_statistic_not_trip_load',threshold_basis='exploratory_no_vehicle_capacity_inference'))
    save('repeat_saturday_onboard_cells.csv',repeated)
    history=rows(DATA/'followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv')
    trips=defaultdict(list)
    event_keys=set()
    for r in history:
        key=tuple(r[k] for k in ('service_date','vehId','routeSeq','runSeq','staOrder','RArrivalDate'))
        assert key not in event_keys
        event_keys.add(key)
        trips[tuple(r[k] for k in ('service_date','vehId','routeSeq'))].append(r)
    day_trip=defaultdict(list);sections=[];chronology_violations=0
    for key,group in trips.items():
        assert len({r['staOrder'] for r in group})==len(group),'duplicate station position in observed vehicle/routeSeq group'
        ordered=sorted(group,key=lambda r:int(r['staOrder']))
        chronology_violations+=int(any(a['RArrivalDate']>b['RArrivalDate'] for a,b in zip(ordered,ordered[1:])))
        valid=[int(r['density']) for r in group if r['density'] in ('1','2','3','4')]
        observed=bool(valid)
        maxdensity=max(valid) if valid else None
        day_trip[key[0]].append(maxdensity)
        if maxdensity and maxdensity>=3:
            congested=[r for r in group if r['density'] in ('3','4')]
            sections.append(dict(service_date=key[0],vehicle_id=key[1],route_sequence=key[2],max_density_code=maxdensity,congested_stop_event_rows=len(congested),first_congested_event=min(r['RArrivalDate'] for r in congested),last_congested_event=max(r['RArrivalDate'] for r in congested),first_stop_sequence=min(int(r['staOrder']) for r in congested),last_stop_sequence=max(int(r['staOrder']) for r in congested),unit='observed_vehicle_routeSequence_group_not_certified_completed_trip'))
    save('gbis_congested_vehicle_run_groups.csv',sections)
    daily=[dict(service_date=day,observed_vehicle_run_groups=len(values),groups_with_density=sum(v is not None for v in values),groups_max_density_ge3=sum(v is not None and v>=3 for v in values),groups_max_density4=sum(v==4 for v in values),group_count_is_confirmed_completed_trips=False,passenger_denominator_available=False) for day,values in sorted(day_trip.items())]
    save('gbis_crowding_daily.csv',daily)
    return dict(onboard_source_values_revalidated=len(combined),saturday_same_stop_hour_cells=len(repeated),cells_ge30_on_all_5_saturdays=sum(r['saturdays_reported_onboard_ge30']==5 for r in repeated),cells_ge30_on_at_least_4_saturdays=sum(r['saturdays_reported_onboard_ge30']>=4 for r in repeated),gbis_events=len(history),gbis_days=len(daily),gbis_vehicle_run_groups=len(trips),gbis_group_key='service_date+vehId+routeSeq',gbis_groups_with_duplicate_stop_sequences=0,gbis_groups_with_nonmonotone_arrival_time=chronology_violations,gbis_groups_with_max4=sum(r['groups_max_density4'] for r in daily),daily=daily)

def main():
    od=build_od();crowding=build_crowding()
    limitations=['OD is one Saturday whole-day general-bus/urban-rail aggregate; no hour, line, individual or trip identity.','Page completeness is explicit per origin; incomplete origins are excluded from exploratory rankings and missing records are not zero.','The 10 Manse towns use source-provider legal-town classification, not a claim of current administrative equivalence.','OD unseen in returned reports is not measured zero; coverage refers to all publicly returned pages, not undisclosed/untagged demand.','Exploratory top-decile is within complete-origin outward published OD rows only and cannot support the original top10%-supply20% vulnerability claim.','No aligned all-route direct OD service frequency was acquired; no demand-supply mismatch score is produced.','STCIS onboard statistics lack disclosed aggregation formula and trip key; thresholds30/40 are descriptive sensitivity levels, not capacity limits.','GBIS vehicle-run groups count observed code-bearing groups and are not certified completed trips or passenger discomfort prevalence.','No new passenger waiting, denied boarding, standing or individual OD observations were acquired.']
    report=dict(built_utc=datetime.now(timezone.utc).isoformat(),status='verified_aggregate_acquisition_and_proxy_analysis',counts=dict(od=od,crowding=crowding),inputs_sha256=INPUTS,outputs_sha256={n:hashlib.sha256((HERE/n).read_bytes()).hexdigest() for n in OUTPUTS},commands=['python -B data/followup/validation_20261127/demand/build.py','python -B data/followup/validation_20261127/demand/verify.py'],limitations=limitations,acquisition_new_vs_reused=dict(new='2026-11-27 OD nationwide-destination query attempted for 10 towns: 4 complete, 1 partial, 5 no page acquired; separate town-to-Suwon-city totals acquired for all 10',reused='5 Saturdays STCIS onboard raw sources and CSV, 17-day GBIS vehicle events, 2 existing OD positive controls',individual_records_new=0),source_urls=['https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&indiSel=IC0401&siteGb=P','https://www.stcis.go.kr/pivotIndi/indicatorAjax.do','https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival'])
    (HERE/'summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'OD_rows':od['OD_rows'],'od_page_reports':len(od['page_checks']),'OD_reported_trips':od['reported_trips'],'crowding_values_revalidated':crowding['onboard_source_values_revalidated'],'crowding_cells_ge30_all5':crowding['cells_ge30_on_all_5_saturdays']},ensure_ascii=True))

if __name__=='__main__':main()
