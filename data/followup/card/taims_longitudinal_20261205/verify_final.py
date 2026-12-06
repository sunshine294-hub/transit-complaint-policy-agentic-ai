"""Independent completion audit: dates, hashes, manifests and private cohort."""
from pathlib import Path
from datetime import date,timedelta
import hashlib,json,shutil,sys
import pyarrow.parquet as pq
ROOT=Path(__file__).resolve().parent
PRIVATE=ROOT.parents[2]/'private'/'교통카드_개인승하차_서울TAIMS'
COHORT=PRIVATE/'longitudinal_cohort_20261019_20261129'
expected={(date(2026,10,19)+timedelta(days=n)).strftime('%Y%m%d') for n in range(42)}
def save(result):
 temp=ROOT/'final_verification.tmp';temp.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(ROOT/'final_verification.json')
save(dict(status='RUNNING'))
def failed(exc_type,exc_value,traceback):
 save(dict(status='FAILED',error_type=exc_type.__name__))
 print('FINAL_AUDIT_FAILED',exc_type.__name__,flush=True)
sys.excepthook=failed
records=[json.loads(p.read_text(encoding='utf-8')) for p in (ROOT/'days').glob('*.json')]
by_day={r['service_date']:r for r in records};checks=[];total=0;source_rows=0;cohort_rows=0
selection=json.loads((ROOT/'selection.json').read_text(encoding='utf-8'))
selected={r['service_date']:r for r in selection['files']}
quality=json.loads((ROOT/'training_quality.json').read_text(encoding='utf-8'))
quality_inputs={r['day']:r for r in quality['input_fingerprints']}
key_fingerprint=hashlib.sha256((COHORT/'cohort_key.bin').read_bytes()).hexdigest()
for day in sorted(expected):
 r=by_day.get(day)
 if r is None or r.get('status')!='verified':checks.append(dict(day=day,status='MISSING_OR_UNVERIFIED'));continue
 path=PRIVATE/r['file'];h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(8*1024**2),b''):h.update(b)
 daily=json.loads((ROOT/'cohort_days'/f'{day}.json').read_text(encoding='utf-8'))
 cohort_path=COHORT/f'{day}.parquet'
 table=pq.read_table(cohort_path,columns=['source_day','split'])
 fingerprint=quality_inputs.get(day,{})
 signature=daily.get('input_signature',{})
 expected_split='train' if day<='20261115' else 'validation' if day<='20261122' else 'test'
 valid=(h.hexdigest()==r['sha256'] and path.stat().st_size==r['bytes'] and r.get('zip_crc')=='PASS'
        and selected.get(day,{}).get('file')==r['file'] and selected.get(day,{}).get('file_id')==r['file_id']
        and daily.get('status')=='complete' and signature.get('source_bytes')==path.stat().st_size
        and signature.get('source_mtime_ns')==path.stat().st_mtime_ns and signature.get('key_fingerprint')==key_fingerprint
        and signature.get('sample_rule')=='^A[ABCD]' and signature.get('schema_version')==1
        and fingerprint.get('bytes')==cohort_path.stat().st_size and fingerprint.get('sha256')==hashlib.sha256(cohort_path.read_bytes()).hexdigest()
        and set(daily['observed_stdr_de'])=={day} and table.num_rows==daily['cohort_rows']
        and set(table['source_day'].to_pylist())=={day} and set(table['split'].to_pylist())=={expected_split})
 checks.append(dict(day=day,status='PASS' if valid else 'FAIL',bytes=r['bytes'],cohort_rows=table.num_rows))
 total+=r['bytes'];source_rows+=daily['source_rows'];cohort_rows+=daily['cohort_rows']
journeys=pq.read_table(COHORT/'journeys'/'validated_journeys.parquet').to_pandas()
usable=journeys[journeys.model_eligible]
journey_ok=(len(journeys)==quality['journey_candidates'] and len(usable)==quality['model_eligible_journeys']
            and not usable.split_boundary.any() and all(int(usable.split.eq(s).sum())==quality['splits'][s]['journeys'] for s in ['train','validation','test']))
smoke=json.loads((ROOT/'learnability_smokecheck.json').read_text(encoding='utf-8'))
smoke_ok=(smoke.get('available_days')==42 and smoke.get('input_status')=='complete_42_day_input'
          and smoke.get('training_journeys')==quality['splits']['train']['journeys'])
result=dict(status='PASS' if len(checks)==42 and all(c['status']=='PASS' for c in checks) and set(quality_inputs)==expected and set(selected)==expected and quality.get('status')=='complete_42_day_input' and journey_ok and smoke_ok else 'INCOMPLETE_OR_FAILED',expected_days=42,passed_days=sum(c['status']=='PASS' for c in checks),archive_bytes=total,source_rows=source_rows,cohort_rows=cohort_rows,training_input_status=quality.get('status'),journey_output_matches=journey_ok,baseline_output_matches=smoke_ok,free_disk_bytes=shutil.disk_usage(ROOT).free,daily_checks=checks)
save(result)
print(json.dumps({k:v for k,v in result.items() if k!='daily_checks'}),flush=True)
sys.exit(0 if result['status']=='PASS' else 1)
