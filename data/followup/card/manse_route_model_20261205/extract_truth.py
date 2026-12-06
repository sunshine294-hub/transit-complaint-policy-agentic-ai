"""Observed route IDs from original COMPAS rows; no synthetic path labels."""
from pathlib import Path
from collections import Counter
import csv,hashlib,io,json,zipfile
import pandas as pd

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
OD_PRIVATE=DATA/'private'/'manse_od_transfer_audit_20261205'
PRIVATE=DATA/'private'/'manse_route_model_20261205'

def clean(value):return value.strip(" '\"|\t\r\n")
def present(value):return bool(value) and set(value)!={'0'}
def norm(value):
    value=clean(value)
    return value[:-2] if value.endswith('.0') and value[:-2].isdigit() else value
def query_key(card_token,start_stamp,raw_origin,raw_destination):
    """Offline join/provenance key only; includes target endpoint, NEVER a feature."""
    return hashlib.sha256('|'.join([card_token,start_stamp,raw_origin,raw_destination]).encode()).hexdigest()

def main():
    PRIVATE.mkdir(parents=True,exist_ok=True)
    source=OD_PRIVATE/'historical_linked_journeys.parquet'
    base=pd.read_parquet(source)
    stamps=base.start_time.dt.strftime('%Y%m%d%H%M%S')
    base['canonical_query_key']=[query_key(c,t,o,d) for c,t,o,d in zip(base.card_token,stamps,base.raw_origin,base.raw_destination)]
    valid_keys=set(base.canonical_query_key)
    secret=(OD_PRIVATE/'cohort_key.bin').read_bytes()
    counts=Counter();joint=Counter();alighting=Counter();modes=Counter();txn_global=set();txn_day=Counter();matched=[]
    archive_path=OD_PRIVATE/'COMPAS_SBJ_1910_001_original.zip'
    with zipfile.ZipFile(archive_path) as archive:
        references=list(csv.DictReader(io.TextIOWrapper(archive.open('routestationmapping.csv'),encoding='utf-8-sig')))
        standard={norm(r['표준노선ID']) for r in references if present(norm(r['표준노선ID']))}
        ebus={norm(r['이비노선ID']) for r in references if present(norm(r['이비노선ID']))}
        route_info=list(csv.DictReader(io.TextIOWrapper(archive.open('routestationinfo.csv'),encoding='utf-8-sig')))
        reference_quality=dict(route_mapping_rows=len(references),standard_route_ids=len(standard),ebus_route_ids=len(ebus),
                               route_stop_reference_rows=len(route_info),route_stop_columns=list(route_info[0]))
        with io.TextIOWrapper(archive.open('TripChain.csv'),encoding='utf-8-sig',newline='') as stream:
            reader=csv.reader(stream);header=[clean(v) for v in next(reader)];idx={name:i for i,name in enumerate(header)}
            for source_row,values in enumerate(reader,start=1):
                counts['raw_rows']+=1
                if len(values)!=len(header):counts['malformed_rows']+=1;continue
                get=lambda name:clean(values[idx[name]])
                card,issuer,transaction=get('암호화카드번호'),get('교통카드발행사ID'),get('트랜잭션ID')
                stamp=get('최초승차일시');day=stamp[:8]
                card_token=hashlib.blake2b((issuer+':'+card).encode(),key=secret,digest_size=16).hexdigest()
                day_token=''
                if all(present(x) for x in [card,issuer,transaction]) and len(day)==8 and day.isdigit():
                    counts['rows_with_card_issuer_transaction_day']+=1
                    global_token=hashlib.blake2b((card_token+':'+transaction).encode(),key=secret,digest_size=16).digest()
                    day_token=hashlib.blake2b((day+':'+card_token+':'+transaction).encode(),key=secret,digest_size=16).hexdigest()
                    txn_global.add(global_token);txn_day[day_token]+=1
                observed=[leg for leg in range(1,6) if present(get(f'승차일시{leg}'))]
                source_legs=get('환승횟수');collected=get('수집건수')
                joint[(source_legs,collected,len(observed))]+=1
                for leg in range(1,6):
                    alighting[f'leg_{leg}_alighting_stop_nonmissing']+=present(get(f'하차역ID{leg}'))
                ids=[norm(get(f'버스노선ID{leg}')) for leg in observed]
                for leg,rid in zip(observed,ids):
                    modes[get(f'교통수단CD{leg}')]+=1
                    counts['observed_legs']+=1
                    counts['legs_with_route_id']+=present(rid)
                    counts['legs_route_standard_match']+=rid in standard
                    counts['legs_route_ebus_match']+=rid in ebus
                key=query_key(card_token,stamp,norm(get('승차역ID1')),norm(get('최종하차역ID')))
                if key not in valid_keys:continue
                first=norm(get('버스노선ID1'))
                all_known=bool(observed) and observed==list(range(1,len(observed)+1)) and all(rid in standard for rid in ids)
                matched.append(dict(canonical_query_key=key,source_row_index=source_row,
                                    transaction_day_token=day_token,source_transaction_id=transaction,
                                    first_route='stdroute:'+first if first in standard else None,
                                    first_route_reference_matched=first in standard,
                                    route_sequence='>'.join('stdroute:'+rid for rid in ids) if all_known else None,
                                    complete_bus_route_sequence=all_known,observed_legs=len(observed),
                                    unknown_or_nonbus_route_legs=sum(rid not in standard for rid in ids)))
                if source_row%200000==0:print('ROUTE_GT_SCAN',source_row,flush=True)
    raw=pd.DataFrame(matched)
    raw['transaction_day_is_unique']=[bool(token) and txn_day[token]==1 for token in raw.transaction_day_token]
    duplicate_keys=raw.canonical_query_key.duplicated(keep=False)
    conflicts=set()
    for key,group in raw[duplicate_keys].groupby('canonical_query_key'):
        if group[['first_route','route_sequence']].fillna('__missing__').drop_duplicates().shape[0]>1:
            conflicts.add(key)
    raw=raw.drop_duplicates('canonical_query_key').copy()
    raw['route_identity_ambiguous']=raw.canonical_query_key.isin(conflicts)
    result=base.merge(raw,on='canonical_query_key',how='left',validate='many_to_one',sort=False)
    result['first_route_truth_available']=result.first_route_reference_matched.fillna(False) & result.transaction_day_is_unique.fillna(False) & ~result.route_identity_ambiguous.fillna(True)
    result['route_sequence_truth_available']=result.complete_bus_route_sequence.fillna(False) & result.transaction_day_is_unique.fillna(False) & ~result.route_identity_ambiguous.fillna(True)
    result.to_parquet(PRIVATE/'route_truth_journeys.parquet',index=False,compression='zstd')
    enrichment=result[['canonical_query_key','card_token','service_day','start_time','origin_key','destination_key','first_route','first_route_truth_available']].copy()
    enrichment.loc[~enrichment.first_route_truth_available,'first_route']=None
    enrichment=enrichment.drop_duplicates('canonical_query_key')
    enrichment.to_parquet(PRIVATE/'first_route_enrichment.parquet',index=False,compression='zstd')
    population={}
    for name,frame in [('linked_all',result),('legacy_single_leg',result[result.collection_count.eq('1')]),
                       ('manse_test_expanded',result[result.origin_inside_current_manse & result.service_day.eq('20180704')]),
                       ('manse_test_legacy449',result[result.origin_inside_current_manse & result.service_day.eq('20180704') & result.collection_count.eq('1')])]:
        population[name]=dict(rows=len(frame),first_route_truth=int(frame.first_route_truth_available.sum()),
                              complete_bus_sequence_truth=int(frame.route_sequence_truth_available.sum()),
                              multiple_leg_rows=int(frame.observed_legs.gt(1).sum()),
                              complete_multiple_leg_truth=int((frame.route_sequence_truth_available & frame.observed_legs.gt(1)).sum()),
                              distinct_first_routes=int(frame.loc[frame.first_route_truth_available,'first_route'].nunique()),
                              distinct_route_sequences=int(frame.loc[frame.route_sequence_truth_available,'route_sequence'].nunique()))
    summary=dict(status='observed_route_truth_extracted',source_archive_sha256=hashlib.sha256(archive_path.read_bytes()).hexdigest(),
                 source_linked_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),script_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                 raw_counts=dict(counts),raw_joint_collection_source_observed_legs={str(k):v for k,v in joint.items()},
                 raw_alighting_stop_nonmissing=dict(alighting),raw_observed_leg_mode_counts=dict(modes),
                 transaction_uniqueness=dict(qualified_rows=counts['rows_with_card_issuer_transaction_day'],
                    unique_card_issuer_transaction=len(txn_global),unique_card_issuer_day_transaction=len(txn_day),
                    duplicate_card_issuer_day_transaction_rows=sum(v-1 for v in txn_day.values()),
                    duplicated_card_issuer_day_transaction_groups=sum(v>1 for v in txn_day.values())),
                 reference_quality=reference_quality,raw_matched_eligible_rows=len(matched),
                 conflicting_query_identity_groups=len(conflicts),population=population,
                 first_route_enrichment='private/manse_route_model_20261205/first_route_enrichment.parquet',
                 canonical_key_warning='Offline join key includes destination endpoint for disambiguation. NEVER use it as a feature or lookup requiring unknown destination at inference.',
                 limitations=['Actual observed route-ID order only; not GPS trajectories or inferred optimal paths.',
                              'Missing per-leg alighting stop IDs prevent complete transfer-location validation.',
                              'Bus-only complete sequences require every observed route ID in the official historical route dictionary.',
                              'Historical retrospective development data, not current 2026 validation.'])
    (ROOT/'route_truth_audit.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(summary,ensure_ascii=False))

if __name__=='__main__':
    try:main()
    except Exception as exc:
        import traceback
        print('ROUTE_GT_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
