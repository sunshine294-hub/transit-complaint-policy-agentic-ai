"""Independent response identity, raw-byte hash and frozen-result checks."""
from pathlib import Path
import hashlib,json,re

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
SOURCE=DATA/'transit'/'route_audit_20261202'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
train=json.loads((SOURCE/'endpoint_training_sources.json').read_text(encoding='utf-8'))
profile=json.loads((SOURCE/'route737_weekday_endpoint_profile.json').read_text(encoding='utf-8'))
extra=json.loads((ROOT/'extra_sources.json').read_text(encoding='utf-8'))
groups=[(SOURCE,train['sources']),(SOURCE,profile['source_files']['holdout']),(ROOT/'raw',extra['sources'])]
files=rows=0
for folder,records in groups:
    for record in records:
        path=folder/record['path']
        assert sha(path)==record['sha256']
        order=record.get('provider_stop_sequence') or (1 if '_1.source.json' in record['path'] else 3)
        expected_stop={1:'233001912',3:'217000543'}[order]
        body=json.loads(path.read_text(encoding='utf-8'))['response']
        assert str(body['msgHeader']['resultCode']) in {'0','00'}
        values=body['msgBody']['pastArrivalList']
        values=values if isinstance(values,list) else [values]
        for row in values:
            assert str(row['routeId'])=='216000079' and int(row['staOrder'])==order and str(row['stationId'])==expected_stop
            for field in ['arrivalDate','depatureDate']:
                if row.get(field):assert re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}',row[field])
        files+=1;rows+=len(values)
lock=json.loads((ROOT/'extra_interval_lock.json').read_text(encoding='utf-8'))
assert sha(ROOT/'interval_poc.json')==lock['original_poc_sha256']
assert sha(ROOT/'interval_poc.py')==lock['original_poc_code_sha256']
result=json.loads((ROOT/'extra_interval_results.json').read_text(encoding='utf-8'))
assert result['originally_inspected_holdout']['preboarding_baseline']==lock['frozen_values']['preboarding_baseline']
assert result['new_dates_only']['n']==15 and result['combined_all_four_days']['n']==20
assert len(extra['sources'])==6 and all(r['status']=='received' for r in extra['sources'])
report=dict(status='PASS',provider_response_files=files,provider_event_rows=rows,all_source_sha256_match=True,
            route_station_sequence_identities_verified=True,actual_timestamp_resolution='minute',
            original_N5_60percent_result_preserved=True,extra_N15=True,combined_N20=True,
            frozen_interval_values_and_original_code_unchanged=True,
            source_ledger_sha256=sha(ROOT/'extra_sources.json'),extra_results_sha256=sha(ROOT/'extra_interval_results.json'))
(ROOT/'verification.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report))
