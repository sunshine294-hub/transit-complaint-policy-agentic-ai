"""Predefined geometric strata only; never select geography by model accuracy."""
from pathlib import Path
from collections import defaultdict,Counter
import csv,io,json,math,hashlib,zipfile
import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def decimal(value):
    x=float(value)
    return math.floor(x/100)+(x%100)/60 if abs(x)>180 else x
def km(a,b):
    lat1,lat2=map(math.radians,[a[1],b[1]]);dlon=math.radians(b[0]-a[0]);dlat=lat2-lat1
    h=math.sin(dlat/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2
    return 6371.0088*2*math.asin(math.sqrt(min(1,max(0,h))))
def main():
    archive=next((DATA/'private').rglob('TAIMS_20261118_20261114.zip'))
    prediction=next((DATA/'private').rglob('new_test_selected_frozen_v2.parquet'))
    entries=defaultdict(set);districts=defaultdict(set);rows=invalid=0
    with zipfile.ZipFile(archive) as z:
        body=z.read('VW_KSCC_DH_CARD.csv')
    for row in csv.DictReader(io.StringIO(body.decode('utf-8-sig'),newline='')):
        if row['SIDO_NM']!='서울특별시':continue
        rows+=1
        try:
            a,b=decimal(row['BSST_LAT']),decimal(row['BSST_LON'])
            lon,lat=(a,b) if 124<=a<=132 and 32<=b<=40 else (b,a)
            if not 124<=lon<=132 or not 32<=lat<=40:raise ValueError()
            entries[row['BSST_ID']].add((lon,lat));districts[row['BSST_ID']].add(row['SIGUN_NM'])
        except (ValueError,TypeError):invalid+=1
    geo={k:next(iter(v)) for k,v in entries.items() if len(v)==1}
    # A fixed static-reference median, not a centre selected from test outcomes.
    centre=tuple(float(x) for x in np.median(np.asarray(list(geo.values())),axis=0))
    f=pd.read_parquet(prediction,columns=['service_day','origin_key'])
    bins=Counter();days=defaultdict(Counter);gu=Counter();matched=0
    for row in f.itertuples(index=False):
        identifier=row.origin_key.split(':',1)[-1]
        if identifier not in geo:
            group='unmatched_nonseoul_or_nonbus_origin'
        else:
            matched+=1;distance=km(centre,geo[identifier])
            group='0_to_5km' if distance<5 else '5_to_10km' if distance<10 else '10_to_15km' if distance<15 else '15km_or_more'
            known=districts[identifier]
            if len(known)==1:gu[next(iter(known))]+=1
        bins[group]+=1;days[row.service_day][group]+=1
    result=dict(status='geographic_subset_feasibility_counts_only',prediction_rows=len(f),mapped_seoul_bus_origin_rows=matched,
                unmapped_rows=len(f)-matched,static_reference_seoul_rows=rows,invalid_coordinate_rows=invalid,
                unique_unambiguous_static_stop_ids=len(geo),centre_method='Median longitude and latitude of unique unambiguous Seoul bus-stop reference points, snapshot 2026-11-14',
                geometric_bins_km=[0,5,10,15],outer_proxy='Distance >=15 km from static-reference geometric median; selected before reading predictions/outcomes',
                counts=dict(bins),daily_counts={d:dict(v) for d,v in days.items()},administrative_district_query_counts=dict(gu),
                source_prediction_sha256=sha(prediction),station_reference_member_sha256=hashlib.sha256(body).hexdigest(),
                source_archive_sha256=sha(archive),helper_sha256=sha(Path(__file__)),
                outcome_or_accuracy_fields_read=False,service_frequency_or_headway_measured=False,
                unseen_region_transfer_validation=False,
                limits=['Static geographic distance is not evidence of sparse service, long headways, rurality or similar transport conditions to Manse.',
                        'Some mapped peripheral stops were already represented in Seoul training; this is a temporal-test geographic subset, not held-out-region transfer.',
                        '2026-11-14 static stop reference is older than 11/30..12/01 query dates; changes are not verified.',
                        'Rail/non-Seoul/unmatched origins are separate, not silently classified as central.',
                        'No geography threshold selected using model performance; no subset accuracy calculation or transfer claim.'])
    (ROOT/'outer_seoul_proxy.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:result[k] for k in ['status','prediction_rows','mapped_seoul_bus_origin_rows','unmapped_rows','counts']},ensure_ascii=False))
if __name__=='__main__':main()
