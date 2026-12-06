"""Read-only re-audit of prior demand artifacts. Writes only beside this file."""
from pathlib import Path
from collections import defaultdict, Counter
from contextlib import redirect_stdout
from datetime import datetime, timezone
from lxml import html
import ast
import csv
import hashlib
import io
import json
import math
import re
import pandas as pd

AUDIT=Path(__file__).resolve().parent
BASE=AUDIT.parent.parent/'demand'
ROOT=BASE.parents[3]
CHECKS=[]
SAMPLES=[]

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def csvread(path):
    with path.open(encoding='utf-8-sig',newline='') as stream:return list(csv.DictReader(stream))
def ok(name,**evidence):CHECKS.append(dict(check=name,status='PASS',**evidence))
def text(el):return ' '.join(' '.join(el.itertext()).split())
def snapshot():return {p.relative_to(BASE).as_posix():sha(p) for p in BASE.rglob('*') if p.is_file()}

def main():
    before=snapshot()
    original=(BASE/'verify.py').read_text(encoding='utf-8')
    assert original.count("(HERE/'verification.json').write_text")==1
    patched=original.replace("(HERE/'verification.json').write_text", "(AUDIT/'legacy_verification_rerun.json').write_text")
    assert not any(isinstance(n,ast.ImportFrom) and n.module and n.module.endswith('build') for n in ast.walk(ast.parse(patched)))
    with (AUDIT/'legacy_verifier_stdout.txt').open('w',encoding='utf-8') as stream,redirect_stdout(stream):
        exec(compile(patched,str(BASE/'verify.py'),'exec'),{'__name__':'__main__','__file__':str(BASE/'verify.py'),'AUDIT':AUDIT})
    ok('prior_independent_verifier_rerun',verifier_sha256=sha(BASE/'verify.py'),output_path_only_replaced=True,producer_imported=False)

    output=csvread(BASE/'town_od_20261114.csv')
    fields=('service_date','origin_province','origin_city','origin_town','destination_province','destination_city','destination_town')
    out={tuple(r[k] for k in fields):r for r in output}
    assert len(out)==len(output)==936
    logs=[json.loads(line) for line in (BASE/'requests.jsonl').read_text(encoding='utf-8').splitlines()]
    request_byfile={r['file']:r for r in logs if r.get('sha256')}
    raw={}; pages=defaultdict(list); native_samples=0
    for path in sorted(BASE.glob('od_*_to_all_towns_page*_20261114.source.html')):
        body=path.read_text(encoding='utf-8')
        log=request_byfile[path.name]
        assert log['http_status']==200 and sha(path)==log['sha256']
        assert log['parameters']['searchFromDay']==log['parameters']['searchToDay']=='2026-11-14'
        assert log['parameters']['searchAlocZoneEmd']=='AL'
        assert log['parameters']['rdAlocSel']=='N'
        expected_town=log.get('selected_town',log.get('origin_name'))
        df=pd.read_html(io.StringIO(body))[0]
        rows=df[df.iloc[:,0].astype(str).str.startswith('2026-11-14')]
        total=int(df.loc[df.iloc[:,0]=='합계'].iloc[0,7])
        for v in rows.itertuples(index=False,name=None):
            assert v[0]=='2026-11-14(토)' and (v[1],v[2],v[3])==('경기도','화성시',expected_town)
            key=('2026-11-14',)+tuple(str(x) for x in v[1:7])
            assert key not in raw
            r=out[key]
            assert r['source_file']==path.name
            assert int(r['reported_trips'])==int(v[7])
            assert abs(float(r['reported_time_minutes'])-float(v[8]))<1e-9
            assert int(r['reported_distance_m'])==int(v[9])
            assert r['time_grain']=='whole_day' and r['h404_specific']=='False'
            raw[key]=int(v[7])
        dom=html.fromstring(body)
        page=int(re.search(r'page(\d+)',path.name)[1])
        links=dom.xpath('//div[contains(@class,"tbl_paging")]//a/@onclick')
        last=max([1]+[int(x) for s in links for x in re.findall(r'paging\((\d+)\)',s)])
        pages[expected_town].append(dict(page=page,last=last,row_count=len(rows),trips=sum(int(x) for x in rows.iloc[:,7]),total=total))
        # Direct native-td samples need no row-span expansion: the first data row
        # of each page explicitly carries date, full origin and full destination.
        direct=[tr for tr in dom.xpath('//table[contains(@class,"main_tb")]//tr') if len(tr.xpath('./td'))==10 and text(tr.xpath('./td')[0]).startswith('2026-11-14')]
        assert direct
        v=[text(x) for x in direct[0].xpath('./td')]
        key=('2026-11-14',)+tuple(v[1:7])
        assert int(v[7].replace(',',''))==int(out[key]['reported_trips'])
        assert abs(float(v[8].replace(',',''))-float(out[key]['reported_time_minutes']))<1e-9
        assert int(v[9].replace(',',''))==int(out[key]['reported_distance_m'])
        native_samples+=1
        SAMPLES.append(dict(source_file=path.name,origin_town=v[3],destination_city=v[5],destination_town=v[6],reported_trips=int(v[7].replace(',','')),method='lxml_direct_10_td_row_no_rowspan_expansion'))
    assert set(raw)==set(out)
    complete=[]; partial=[]
    for town,entries in pages.items():
        expected=max(x['last'] for x in entries)
        assert len({x['total'] for x in entries})==1
        if {x['page'] for x in entries}==set(range(1,expected+1)):
            assert sum(x['trips'] for x in entries)==entries[0]['total']
            complete.append(town)
        else: partial.append(town)
    assert len(complete)==4 and partial==['송산면']
    complete_rows=[r for r in output if r['origin_town'] in complete]
    assert len(complete_rows)==852 and len(output)-len(complete_rows)==84
    assert sum(int(r['reported_trips']) for r in complete_rows)==9863
    ok('OD_full_row_and_request_identity',rows=936,complete_origins=complete,complete_rows=852,partial_rows=84,no_page_origins=5,native_direct_td_samples=native_samples,trip_time_distance_source_file_all_matched=True)

    ranking=csvread(BASE/'outbound_od_demand_ranking.csv')
    assert len(ranking)==852
    assert {tuple(r[k] for k in fields) for r in ranking}=={tuple(r[k] for k in fields) for r in complete_rows}
    amounts=[int(r['reported_trips']) for r in ranking]
    assert amounts==sorted(amounts,reverse=True)
    cutoff=math.ceil(.1*len(ranking));threshold=amounts[cutoff-1]
    for rank,r in enumerate(ranking,1):
        assert int(r['rank'])==rank
        assert (r['exploratory_top_decile_with_ties']=='True')==(int(r['reported_trips'])>=threshold)
    self_rows=[r for r in ranking if (r['origin_province'],r['origin_city'],r['origin_town'])==(r['destination_province'],r['destination_city'],r['destination_town'])]
    ok('ranking_population_and_threshold',eligible_rows=852,top_decile_count=sum(x>=threshold for x in amounts),threshold_trips=threshold,self_town_rows=len(self_rows),self_town_trips=sum(int(r['reported_trips']) for r in self_rows),district_wide_ranking=False)

    data=ROOT/'data'
    srcs=[(data/'ridership/stcis_h404_onboard_2026-10-17.source.html','2026-10-17'),(data/'extra_transit/stcis_h404_onboard_2026-10-24.source.html','2026-10-24'),(data/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_2026-10-31.source.html','2026-10-31'),(data/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_2026-11-07.source.html','2026-11-07'),(data/'followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_2026-11-14.source.html','2026-11-14')]
    csvs=[data/'ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv',data/'extra_transit/stcis_h404_stop_hourly_onboard_2026-10-23_to_25.csv',data/'followup/processing/h404_public_alternatives_20261126/demand/stcis_h404_onboard_20261031_20261107.csv',data/'followup/processing/h404_acquisition_20261126/demand/stcis_h404_onboard_by_stop_hour_20261114_21.csv']
    allowed={d for _,d in srcs};values={}
    for path in csvs:
        for r in csvread(path):
            if r['service_date'] not in allowed:continue
            seq=int(r['gbis_stop_sequence']) if 'gbis_stop_sequence' in r else int(r['stcis_stop_sequence'])+1
            key=(r['service_date'],seq,r.get('hour',r.get('hour_start_kst')))
            assert key not in values
            values[key]=int(r['onboard_reported_people'])
    checked=0;zeroes=0;hour_sets=[]
    for path,day in srcs:
        dom=html.fromstring(path.read_text(encoding='utf-8'))
        hours=[text(x) for x in dom.xpath('//*[@id="divHeader"]//*[contains(concat(" ", normalize-space(@class), " "), " tableHeader ")]')]
        assert len(hours)==24 and len(set(hours))==24
        native=dom.xpath('//*[@id="table_div"]//tr[@id="firstTr"]')
        assert len(native)==124
        for seq,tr in enumerate(native,1):
            cells=tr.xpath('./td');assert len(cells)==24
            for hour,cell in zip(hours,cells):
                count=text(cell).replace(',','');assert count.isdecimal()
                assert int(count)==values[day,seq,hour]
                checked+=1;zeroes+=int(count)==0
        hour_sets.append(hours)
    assert checked==len(values)==14880
    repeated=csvread(BASE/'repeat_saturday_onboard_cells.csv')
    assert len(repeated)==38
    for r in repeated:
        seq=int(r['gbis_stop_sequence']);hour=r['hour_start_kst']
        counts=[values[d,seq,hour] for _,d in srcs]
        assert [min(counts),sorted(counts)[2],max(counts),sum(x>=30 for x in counts),sum(x>=40 for x in counts)]==[int(r[k]) for k in ('min_reported_onboard','median_reported_onboard','max_reported_onboard','saturdays_reported_onboard_ge30','saturdays_reported_onboard_ge40')]
        assert r['value_unit']=='published_stop_hour_onboard_statistic_not_trip_load'
    ok('STCIS_native_xpath_all_values',values=checked,published_zero_values=zeroes,repeat_cells=38,zeros_matched_source_not_imputed=True,date_identity='request_provenance_not_intrinsic_header')

    events=csvread(data/'followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv')
    grouped=defaultdict(list)
    for r in events: grouped[r['service_date'],r['vehId'],r['routeSeq']].append(r)
    assert len(grouped)==403
    spans=Counter()
    stop_counts=[]
    for key,group in grouped.items():
        seqs={int(r['staOrder']) for r in group};assert len(seqs)==len(group)
        spans['both_direction_sections']+=bool(any(s<61 for s in seqs) and any(s>61 for s in seqs))
        spans['contains_suwon_turnaround']+=61 in seqs
        spans['includes_both_terminal_positions']+=1 in seqs and 124 in seqs
        spans['code4_groups']+=any(r['density']=='4' for r in group)
        stop_counts.append(len(seqs))
    assert spans['code4_groups']==7
    ok('GBIS_group_semantic_boundary',event_rows=len(events),observed_groups=len(grouped),group_key='service_date+vehId+routeSeq',**dict(spans),min_recorded_positions=min(stop_counts),max_recorded_positions=max(stop_counts),certified_completed_trips=False)

    after=snapshot();assert before==after,'Original demand files changed during read-only audit'
    ok('original_demand_artifacts_preserved',files=len(before),hashes_before_equal_after=True)
    report=dict(status='PASS_WITH_FINDINGS',checked_utc=datetime.now(timezone.utc).isoformat(),checks=CHECKS,findings=[dict(severity='interpretation',finding='936 OD rows contain 852 rows from four complete origins and 84 rows from one partial origin; not district-wide complete OD.'),dict(severity='interpretation',finding='Rankings include within-town OD and use only four complete origins; no matching direct-service supply data.'),dict(severity='interpretation',finding='403 vehicle/routeSeq groups can span both directional sections; not 403 certified completed one-way service trips or people.'),dict(severity='unsupported_semantics',finding='The archived pastArrival field is density. The cited mBusArrival manual defines crowded1/crowded2, not density. No primary evidence establishing identical codebooks was obtained in this audit. The numeric code-4 group count remains verified, but naming density 4 as very crowded is not established by that citation.',remedy='Describe observed density codes 3/4 numerically until a density-specific primary codebook is verified; preserve 403/7 numeric results.'),dict(severity='provenance',finding='STCIS onboard source tables do not intrinsically certify service dates; assignment relies on acquisition request provenance and archived files.'),dict(severity='future_robustness',finding='acquire.py writes HTTP error bodies before status acceptance, so a future cached HTTP error file could be reused. No such HTTP error body was found in the current OD sources.')],originals_snapshot_sha256=before,legacy_verify_source_sha256=sha(BASE/'verify.py'),legacy_verify_patch='Only output path verification.json changed to recheck/demand/legacy_verification_rerun.json',producer_imported=False,network_used_in_recalculation=False,documentation_lookup_network_used=(AUDIT/'density_documentation_lookup.json').exists(),documentation_lookup='density_documentation_lookup.json')
    (AUDIT/'audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    with (AUDIT/'raw_direct_samples.csv').open('w',encoding='utf-8-sig',newline='') as stream:
        w=csv.DictWriter(stream,fieldnames=list(SAMPLES[0]));w.writeheader();w.writerows(SAMPLES)
    print(json.dumps(dict(status=report['status'],checks=len(CHECKS),OD_rows=936,STCIS_values=14880,vehicle_groups=403,native_direct_samples=native_samples,original_files_unchanged=len(before),GBIS_spans=dict(spans)),ensure_ascii=True))

if __name__=='__main__':main()
