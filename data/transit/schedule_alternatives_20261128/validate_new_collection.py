"""Independently check acquired keys, output rows and pseudonymized IDs."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
from collect_h404_new_days import PREFIX, HERE, token, events, validate

source=PREFIX.with_suffix('.source.jsonl')
raw=[json.loads(line) for line in source.read_text(encoding='utf-8').splitlines()]
with Path(str(PREFIX)+'.csv').open(encoding='utf-8-sig',newline='') as f: rows=list(csv.DictReader(f))
with Path(str(PREFIX)+'_coverage.csv').open(encoding='utf-8-sig',newline='') as f: coverage=list(csv.DictReader(f))
assert len(raw)==len(coverage)==248
assert len({(r['routeId'],r['stationId'],r['staOrder'],r['sDay']) for r in raw})==248
assert {r['sDay'] for r in raw}=={'2026-11-25','2026-11-26'}
assert all(len({int(r['staOrder']) for r in raw if r['sDay']==day})==124 for day in ('2026-11-25','2026-11-26'))
expected=[]; event_fields=set()
for r in raw:
    if not validate(r): continue
    found,code=events(r)
    for e in found:
        event_fields.update(e)
        expected.append((r['sDay'],str(e['routeId']),str(e['stationId']),str(e['staOrder']),token(e.get('vehId')),str(e.get('routeSeq','')),
                         str(e.get('runSeq') or ''),str(e.get('arrivalDate') or ''),str(e.get('depatureDate') or '')))
actual=[(r['service_date'],r['routeId'],r['stationId'],r['staOrder'],r['vehId'],r['routeSeq'],r['runSeq'],r['arrivalDate'],r['depatureDate']) for r in rows]
assert Counter(expected)==Counter(actual)
assert all(r['vehId'].startswith('vehicle_') for r in rows)
assert all(not any(s in k.lower() for s in ('plateno','vehicleno','license','registrationno')) for k in event_fields)
legacy_hash=hashlib.sha256((HERE.parents[2]/'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv').read_bytes()).hexdigest()
assert legacy_hash=='b14e1fcd73da07258d94dac510dfa69564dae4a5f10b333f28c1984a58acdf39'
for name in ('historical_adjacent_duration_samples.csv','historical_anchor_duration_samples.csv'):
    with (HERE/name).open(encoding='utf-8-sig') as f:
        assert all(r['vehicle_id'].startswith('vehicle_') for r in csv.DictReader(f))
report={'assertions_passed':True,'raw_query_rows':len(raw),'query_keys_unique':True,'days_and_124_stops_checked':True,
        'valid_response_count':sum(validate(r) for r in raw),'event_rows_compared_to_csv':len(rows),
        'event_metadata_matches_request':True,'exported_vehicle_ids_pseudonymized':True,'raw_plate_fields_absent':True,
        'legacy_input_hash_unchanged':legacy_hash,'coverage_status_counts':dict(Counter(r['status'] for r in coverage)),
        'output_hashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (source,Path(str(PREFIX)+'.csv'),Path(str(PREFIX)+'_coverage.csv'))}}
(HERE/'new_collection_independent_validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=True))
