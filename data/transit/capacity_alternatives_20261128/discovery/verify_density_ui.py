"""Verify the saved public historical UI codebook and labeled H404 distribution."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
BASE = OUT.parent


def read(name, root=OUT):
    with (root / name).open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


manifest = json.loads((OUT / 'pastArrival_download_manifest.json').read_text(encoding='utf-8'))
for source in manifest:
    assert source['status'] == 200
    assert hashlib.sha256((OUT / source['file']).read_bytes()).hexdigest() == source['sha256']
book = json.loads((OUT / 'density_public_past_ui_codebook.json').read_text(encoding='utf-8'))
page = (OUT / 'pastArrival_app_chunk_10.source.js').read_text(encoding='utf-8')
common = (OUT / 'pastArrival_common_3038.source.js').read_text(encoding='utf-8')
for term in ('pastArrivalList', 'm=l(3403)', 'z=[E,_,B]', 'n=(z[t].data||[]).map',
             'return{...e,timeStr:s,minutes:i}', 'i=e.density', 'children:(0,m.rJ)(i)'):
    assert term in page
labels = {row['raw_density_code']: row['public_ui_label'] for row in book['mapping']}
for code, label in labels.items():
    if code:
        assert f'case {code}:return"{label}"' in common
provider_types = Counter()
for line in (BASE / 'sanitized_source_events.jsonl').open(encoding='utf-8'):
    event = json.loads(line)['event']
    if str(event.get('routeId')) == '233000378' and 'density' in event:
        provider_types[type(event['density']).__name__] += 1
assert dict(provider_types) == {'int': 6291}
raw = {(r['service_date'], r['clock_hour'], r['density_raw']): int(r['event_count'])
       for r in read('h404_density_raw_distribution.csv', BASE)}
labeled = read('h404_density_public_ui_distribution.csv')
assert raw == {(r['service_date'], r['clock_hour'], r['density_raw']): int(r['event_count']) for r in labeled}
assert all(r['provider_value_python_type'] == 'int' and r['public_historical_ui_label'] == labels.get(int(r['density_raw']), '') for r in labeled)
assert sum(int(r['event_count']) for r in labeled) == 6291
print(json.dumps({'status': 'PASS', 'source_hashes': len(manifest), 'h404_numeric_density_events': 6291,
                  'labeled_distribution_rows': len(labeled), 'raw_distribution_totals_match': True}))
