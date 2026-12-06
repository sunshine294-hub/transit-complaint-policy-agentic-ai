"""Read-only source/cohort audit; emit aggregate evidence without source IDs."""
from pathlib import Path
import hashlib,json,shutil,zipfile
import pyarrow.parquet as pq

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'
COHORT=PRIVATE/'taims_extension_20261205'/'cohort'

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(8*1024**2),b''):
            h.update(block)
    return h.hexdigest()

selection=json.loads((ROOT/'selection.json').read_text(encoding='utf-8'))
results=[]
for item in selection['files']:
    day=item['service_date']
    raw=next(PRIVATE.rglob(item['file']))
    meta=json.loads((ROOT/'days'/f'{day}.json').read_text(encoding='utf-8'))
    cohort=COHORT/f'{day}.parquet'
    table=pq.read_table(cohort)
    frame=table.to_pandas()
    with zipfile.ZipFile(raw) as archive:
        members=[dict(name=i.filename,bytes=i.file_size,crc32=f'{i.CRC:08x}') for i in archive.infolist()]
    expected_split='train_history' if '20261005'<=day<='20261018' else 'new_test'
    checks=dict(raw_bytes_match=raw.stat().st_size==meta['bytes'],raw_sha256_match=sha(raw)==meta['sha256'],
                zip_crc_was_verified=meta.get('zip_crc')=='PASS',zip_member_metadata_match=members==meta['members'],
                actual_stdr_de_matches=set(frame.STDR_DE)=={day},source_day_matches=set(frame.source_day)=={day},
                split_matches=set(frame.split)=={expected_split},no_original_card_id_column='TRCR_ID' not in table.column_names)
    if not all(checks.values()):
        raise AssertionError(f'Day aggregate verification failed: {day} {checks}')
    results.append(dict(day=day,split=expected_split,checks=checks,raw_bytes=raw.stat().st_size,
                        cohort_rows=len(frame),cohort_bytes=cohort.stat().st_size,cohort_sha256=sha(cohort)))
report=dict(status='PASS',days=len(results),expected_days=selection['expected_days'],
            raw_bytes=sum(r['raw_bytes'] for r in results),cohort_rows=sum(r['cohort_rows'] for r in results),
            reserve_free_GiB=round(shutil.disk_usage(PRIVATE).free/1024**3,3),results=results)
assert report['days']==16 and report['reserve_free_GiB']>=8
target=ROOT/'verification.json';target.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k!='results'},ensure_ascii=False))
