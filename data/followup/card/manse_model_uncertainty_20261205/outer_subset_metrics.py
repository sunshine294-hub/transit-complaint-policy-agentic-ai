"""Destination accuracy on the previously frozen geometric masks only."""
from pathlib import Path
from collections import defaultdict,Counter
import csv,io,json,math,hashlib,zipfile
import numpy as np
import pandas as pd
import outer_seoul_proxy as P

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def wilson(hits,n):
    if not n:return None
    z=1.959963984540054;p=hits/n;den=1+z*z/n
    centre=(p+z*z/(2*n))/den;half=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den
    return [centre-half,centre+half]
def main():
    frozen=json.loads((ROOT/'outer_seoul_proxy.json').read_text(encoding='utf-8'))
    archive=next((DATA/'private').rglob('TAIMS_20261118_20261114.zip'))
    with zipfile.ZipFile(archive) as z:body=z.read('VW_KSCC_DH_CARD.csv')
    if hashlib.sha256(body).hexdigest()!=frozen['station_reference_member_sha256']:raise RuntimeError('Frozen reference changed')
    points=defaultdict(set)
    for row in csv.DictReader(io.StringIO(body.decode('utf-8-sig'),newline='')):
        if row['SIDO_NM']!='서울특별시':continue
        try:
            a,b=P.decimal(row['BSST_LAT']),P.decimal(row['BSST_LON'])
            lon,lat=(a,b) if 124<=a<=132 and 32<=b<=40 else (b,a)
            if not 124<=lon<=132 or not 32<=lat<=40:raise ValueError()
            points[row['BSST_ID']].add((lon,lat))
        except (ValueError,TypeError):continue
    geo={k:next(iter(v)) for k,v in points.items() if len(v)==1}
    centre=tuple(float(x) for x in np.median(np.asarray(list(geo.values())),axis=0))
    chosen=next((DATA/'private').rglob('new_test_selected_frozen_v2.parquet'))
    if sha(chosen)!=frozen['source_prediction_sha256']:raise RuntimeError('Frozen query population changed')
    reference=pd.read_parquet(chosen);groups=[]
    for key in reference.origin_key:
        stop=key.split(':',1)[-1]
        if stop not in geo:group='unmatched_nonseoul_or_nonbus_origin'
        else:
            d=P.km(centre,geo[stop]);group='0_to_5km' if d<5 else '5_to_10km' if d<10 else '10_to_15km' if d<15 else '15km_or_more'
        groups.append(group)
    if dict(Counter(groups))!=frozen['counts']:raise RuntimeError('Geographic mask differs from pre-outcome count audit')
    identity=['card_token','service_day','start_time','origin_key','destination_key']
    models={'incumbent_v1':'new_test_incumbent_v1.parquet','selected_frozen_v2':'new_test_selected_frozen_v2.parquet','refreshed_v2':'new_test_refreshed_v2.parquet'}
    result=dict(status='fixed_mask_destination_diagnostic_only',frozen_geographic_count_report_sha256=sha(ROOT/'outer_seoul_proxy.json'),
                model_query_population_matches=True,threshold_changed_after_outcomes=False,total_queries=len(reference),
                excluded_unmatched_rail_nonseoul_queries=frozen['unmapped_rows'],mapped_seoul_bus_queries=frozen['mapped_seoul_bus_origin_rows'],
                masks_reproduced_from_previous_counts=True,confidence_interval='Wilson two-sided 95 percent, marginal per accuracy',
                source_prediction_sha256={},groups={},unseen_region_transfer_validation=False,service_frequency_measured=False,eta_performance=False,
                limits=['Geometric outer subset may already be represented in training; temporal test subset only, not unseen-region transfer.',
                        'Geographic distance is not observed headway/sparse-service evidence.',
                        'These are destination-stop prediction accuracies, not route or ETA accuracy.',
                        'Outer N150 is small; 95 percent marginal Wilson intervals are not a paired significance test.',
                        'No alternate distance threshold or favorable district chosen after reading outcomes.'])
    masks={k:np.asarray(groups)==k for k in sorted(set(groups)) if k!='unmatched_nonseoul_or_nonbus_origin'}
    masks['all_mapped_seoul_bus']=np.asarray(groups)!='unmatched_nonseoul_or_nonbus_origin'
    for name,filename in models.items():
        p=chosen.parent/filename;f=pd.read_parquet(p)
        if not reference[identity].equals(f[identity]):raise RuntimeError('Model query identity order differs')
        result['source_prediction_sha256'][name]=sha(p)
        hit1=f.pred_1.eq(f.destination_key).to_numpy();hit3=f[['pred_1','pred_2','pred_3']].eq(f.destination_key,axis=0).any(axis=1).to_numpy()
        for label,mask in masks.items():
            n=int(mask.sum());a=int(hit1[mask].sum());b=int(hit3[mask].sum())
            result['groups'].setdefault(label,dict(n=n,models={}))['models'][name]=dict(top1_hits=a,top3_hits=b,top1=a/n if n else None,top3=b/n if n else None,top1_wilson95=wilson(a,n),top3_wilson95=wilson(b,n))
    result['code_sha256']=sha(Path(__file__))
    (ROOT/'outer_subset_metrics.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'status':result['status'],'outer':result['groups']['15km_or_more'],'all_mapped':result['groups']['all_mapped_seoul_bus']},ensure_ascii=False))
if __name__=='__main__':main()
