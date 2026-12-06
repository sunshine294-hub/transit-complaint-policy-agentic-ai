"""Independent offline verifier: does not import or execute the producer."""
from pathlib import Path
from collections import defaultdict
import csv
import hashlib
import io
import json
import re
import pandas as pd

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]

def read(path):
    with path.open(encoding='utf-8-sig',newline='') as stream:return list(csv.DictReader(stream))

def main():
    summary=json.loads((HERE/'summary.json').read_text(encoding='utf-8'))
    checked=0
    for base,key in [(ROOT,'inputs_sha256'),(HERE,'outputs_sha256')]:
        for relative,expected in summary[key].items():
            assert hashlib.sha256((base/relative).read_bytes()).hexdigest()==expected,(key,relative)
            checked+=1
    output=read(HERE/'town_od_20261114.csv')
    keyfields=('service_date','origin_province','origin_city','origin_town','destination_province','destination_city','destination_town')
    actual={tuple(r[k] for k in keyfields):int(r['reported_trips']) for r in output}
    assert len(actual)==len(output)==936
    raw={}; bytown=defaultdict(list)
    for path in HERE.glob('od_*_to_all_towns_page*_20261114.source.html'):
        table=pd.read_html(io.StringIO(path.read_text(encoding='utf-8')))[0]
        assert table.shape[1]==10
        totals=table[table.iloc[:,0]=='합계']
        assert len(totals)==1
        total=int(str(totals.iloc[0,7]).replace(',',''))
        selected_rows=table[table.iloc[:,0].astype(str).str.startswith('2026-11-14')]
        local=[]
        for values in selected_rows.itertuples(index=False,name=None):
            assert values[0]=='2026-11-14(토)' and values[1]=='경기도' and values[2]=='화성시'
            key=('2026-11-14',)+tuple(str(x) for x in values[1:7])
            assert key not in raw,('duplicate_raw_OD',key)
            raw[key]=int(str(values[7]).replace(',',''))
            local.append(raw[key])
        assert local
        bytown[str(selected_rows.iloc[0,3])].append((int(re.search('page(\\d+)',path.name)[1]),total,sum(local),len(local)))
    assert raw==actual,'CSV differs from independent pandas HTML table expansion'
    coverage=read(HERE/'od_page_completeness.csv')
    assert len(coverage)==10
    complete=partial=empty=0
    for row in coverage:
        town=row['selected_town']; entries=bytown.get(town,[])
        assert len(entries)==int(row['pages_acquired'])
        if row['complete_visible_pages']=='True':
            complete+=1
            assert sorted(e[0] for e in entries)==list(range(1,int(row['pages_expected'])+1))
            assert len({e[1] for e in entries})==1
            assert sum(e[2] for e in entries)==entries[0][1]==int(row['displayed_total'])
        elif entries: partial+=1
        else: empty+=1
    assert (complete,partial,empty)==(4,1,5)
    for town,expected in [('남양읍',220),('마도면',99)]:
        assert actual['2026-11-14','경기도','화성시',town,'경기도','수원시','서둔동']==expected
    events=read(ROOT/'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv')
    groups=defaultdict(list)
    for r in events:
        assert r['routeId']=='233000378'
        groups[r['service_date'],r['vehId'],r['routeSeq']].append(r)
    assert len(events)==45560 and len(groups)==403
    daily=defaultdict(lambda: [0,0,0])
    for key,records in groups.items():
        assert len({r['staOrder'] for r in records})==len(records)
        ordered=sorted(records,key=lambda r:int(r['staOrder']))
        assert all(a['RArrivalDate']<=b['RArrivalDate'] for a,b in zip(ordered,ordered[1:]))
        codes=[int(r['density']) for r in records if r['density'] in ('1','2','3','4')]
        peak=max(codes) if codes else 0
        daily[key[0]][0]+=1
        daily[key[0]][1]+=peak>=3
        daily[key[0]][2]+=peak==4
    for r in read(HERE/'gbis_crowding_daily.csv'):
        assert daily[r['service_date']]==[int(r[k]) for k in ('observed_vehicle_run_groups','groups_max_density_ge3','groups_max_density4')]
        assert r['group_count_is_confirmed_completed_trips']=='False'
        assert r['passenger_denominator_available']=='False'
    assert sum(x[2] for x in daily.values())==7
    assert daily['2026-11-21']==[22,6,1]
    report=dict(status='PASS',producer_imported=False,network_used=False,hashes_checked=checked,independently_reexpanded_OD_rows=len(raw),OD_duplicate_keys=0,complete_towns=complete,partial_towns=partial,towns_with_no_page=empty,old_OD_positive_controls=2,gbis_events=len(events),gbis_groups=len(groups),gbis_groups_with_code4=7,gbis_group_key='service_date+vehId+routeSeq')
    (HERE/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(report,ensure_ascii=True))

if __name__=='__main__':main()
