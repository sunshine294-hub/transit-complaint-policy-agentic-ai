"""Scan private archives using Arrow; keep a stable card-token sample privately.

No source records or identifiers are printed. Selection by four base64 prefixes
is an engineering cohort, not a population-representative passenger sample.
"""
from pathlib import Path
from datetime import datetime
import hashlib,json,secrets,time,zipfile,sys
from collections import Counter
import pyarrow as pa
import pyarrow.csv as csv
import pyarrow.compute as pc
import pyarrow.parquet as pq

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'교통카드_개인승하차_서울TAIMS'
OUT=DATA/'private'/'taims_extension_20261205'/'cohort'
SECRET=PRIVATE/'longitudinal_cohort_20261019_20261129'/'cohort_key.bin'
FIELDS=['TRCR_ID','RIDE_DTM','TRNC_ID','TRNS_MNS_CD','TRTR_FCNT','ROUTE_ID','RIDE_BSST_ID','ALGH_DTM','ALGH_BSST_ID','PSNG_NUM','STDR_DE']
def write_json(path,value):
 temp=path.with_suffix('.tmp');temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)
def process(path):
 day=path.stem.split('_')[-1];result=ROOT/'cohort_days'/f'{day}.json';out=OUT/f'{day}.parquet'
 signature=dict(source_bytes=path.stat().st_size,source_mtime_ns=path.stat().st_mtime_ns,key_fingerprint=hashlib.sha256(SECRET.read_bytes()).hexdigest(),schema_version=1,sample_rule='^A[ABCD]')
 if result.exists() and out.exists():
  old=json.loads(result.read_text(encoding='utf-8'))
  if old.get('status')=='complete' and old.get('input_signature')==signature:return old
 secret=SECRET.read_bytes();selected=[];rows=0;started=time.monotonic();dates=Counter()
 with zipfile.ZipFile(path) as z:
  with z.open('VW_KSCC_DX_CARD.csv') as f:
   reader=csv.open_csv(f,read_options=csv.ReadOptions(block_size=8*1024**2,use_threads=False),convert_options=csv.ConvertOptions(column_types={s:pa.string() for s in FIELDS},include_columns=FIELDS,strings_can_be_null=False))
   for batch in reader:
    rows+=batch.num_rows
    filtered=pc.filter(batch,pc.match_substring_regex(batch.column(0),'^A[ABCD]'))
    if filtered.num_rows:selected.extend(filtered.to_pylist())
 card_cache={};valid=0;single=0;bad_time=0;sample_cards=set()
 for r in selected:
  token=r.pop('TRCR_ID')
  if token not in card_cache:card_cache[token]=hashlib.blake2b(token.encode(),key=secret,digest_size=16).hexdigest()
  r['card_token']=card_cache[token];sample_cards.add(r['card_token']);dates[r['STDR_DE']]+=1
  complete=all(r[k] and set(r[k])!={'0'} for k in ['RIDE_DTM','RIDE_BSST_ID','ALGH_DTM','ALGH_BSST_ID'])
  try:
   ride=datetime.strptime(r['RIDE_DTM'],'%Y%m%d%H%M%S');alight=datetime.strptime(r['ALGH_DTM'],'%Y%m%d%H%M%S');ordered=0<=(alight-ride).total_seconds()<=86400
  except ValueError:ordered=False
  if complete and not ordered:bad_time+=1
  r['valid_od']=complete and ordered;r['single_passenger']=r['PSNG_NUM']=='1'
  r['source_day']=day
  r['split']='train_history' if '20261005'<=day<='20261018' else 'new_test'
  valid+=r['valid_od'];single+=r['valid_od'] and r['single_passenger']
 if not selected:raise RuntimeError('No cohort records; sampling prefix requires investigation')
 temporary=out.with_suffix('.parquet.part');pq.write_table(pa.Table.from_pylist(selected),temporary,compression='zstd');temporary.replace(out)
 record=dict(day=day,status='complete',input_signature=signature,source_rows=rows,cohort_rows=len(selected),cohort_cards=len(sample_cards),valid_od_rows=valid,single_passenger_valid_od_rows=single,invalid_time_rows=bad_time,observed_stdr_de=dict(dates),elapsed_seconds=round(time.monotonic()-started,2),output_bytes=out.stat().st_size)
 write_json(result,record);print(json.dumps(record),flush=True);return record
def summarize():
 records=[json.loads(p.read_text(encoding='utf-8')) for p in sorted((ROOT/'cohort_days').glob('*.json'))]
 days_by_card={};sets={};training_days={};all_valid=0
 for p in sorted(OUT.glob('*.parquet')):
  day=p.stem;t=pq.read_table(p).to_pandas();t=t[t.valid_od & t.single_passenger]
  cards=set(t.card_token);sets[day]=cards;all_valid+=len(t)
  for c in cards:
   days_by_card[c]=days_by_card.get(c,0)+1
   if '20261005'<=day<='20261018':training_days[c]=training_days.get(c,0)+1
 eligible={c for c,n in training_days.items() if n>=8}
 validation=set()
 test=set().union(*(v for d,v in sets.items() if d in {'20261130','20261201'}))
 base=sets.get('20261114',set())
 summary=dict(processed_days=len(records),source_rows=sum(r['source_rows'] for r in records),cohort_rows=sum(r['cohort_rows'] for r in records),valid_single_passenger_rows=all_valid,unique_cohort_cards=len(days_by_card),cards_seen_2plus_days=sum(n>=2 for n in days_by_card.values()),cards_seen_8plus_days=sum(n>=8 for n in days_by_card.values()),training_eligible_cards_8plus_train_days=len(eligible),eligible_cards_seen_validation=len(eligible&validation),eligible_cards_seen_test=len(eligible&test),cross_day_overlap_with_20261114={d:len(base&s) for d,s in sets.items() if d!='20261114'},card_active_days_histogram=dict(sorted(Counter(days_by_card.values()).items())),sample_rule='TRCR_ID matches ^A[ABCD]; stable deterministic engineering cohort; not guaranteed random',split={'train':'2026-10-19..2026-11-15','validation':'2026-11-16..2026-11-22','test':'2026-11-23..2026-11-29'},scope_note='Card-level observed transit legs, not identified persons or validated final activity destinations; transfer journey construction remains separate')
 baseline_cards=set()
 for p in (PRIVATE/'longitudinal_cohort_20261019_20261129').glob('*.parquet'):
  baseline_cards.update(pq.read_table(p,columns=['card_token']).column('card_token').to_pylist())
 summary.update(split={'train_history':'2026-10-05..2026-10-18','new_test':'2026-11-30..2026-12-01'},
                existing_cohort_key_reused=True,key_fingerprint=hashlib.sha256(SECRET.read_bytes()).hexdigest(),
                overlap_with_existing_42day_cohort={d:len(s&baseline_cards) for d,s in sets.items()})
 for key in ['eligible_cards_seen_validation','cross_day_overlap_with_20261114','training_eligible_cards_8plus_train_days']:
  summary.pop(key,None)
 summary['training_history_eligible_cards_8plus_days']=len(eligible)
 write_json(ROOT/'cohort_summary.json',summary);print('SUMMARY',json.dumps(summary),flush=True)
if __name__=='__main__':
 OUT.mkdir(parents=True,exist_ok=True);(ROOT/'cohort_days').mkdir(exist_ok=True)
 if not SECRET.exists():raise RuntimeError('Existing cohort secret is required; never generate a new token key')
 wanted=set(sys.argv[1:]);files=[p for p in sorted(PRIVATE.glob('TAIMS_*.zip')) if ('20261005'<=p.stem.split('_')[-1]<='20261018' or p.stem.split('_')[-1] in {'20261130','20261201'}) and (not wanted or p.stem.split('_')[-1] in wanted)]
 for p in files:
  try:process(p)
  except Exception as exc:
   print('PROCESS_FAILED',p.stem.split('_')[-1],type(exc).__name__,flush=True)
   sys.exit(1)
 summarize()
