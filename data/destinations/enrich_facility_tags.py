"""Recover classification tags for existing OSM IDs without changing coordinates."""
import inspect
import hashlib
import json
import sys
from itertools import accumulate
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'vulnerability_map'))
import walk
from facility_types import annotate_facility

exec(inspect.getsource(walk._pbf_message_types).replace('"Way": [("keys"', '"Way": [("id", 1, field.TYPE_INT64), ("keys"'), walk.__dict__)

path = ROOT / 'data/destinations/manse_osm_living_facilities_20261123.json'
payload = json.loads(path.read_text(encoding='utf-8'))
targets = {row['id']: row for row in payload['facilities']}
retained = {'amenity', 'leisure', 'name', 'name:ko', 'isced:level', 'school:level',
            'education:level', 'social_facility', 'social_facility:for', 'sport',
            'government', 'office', 'community_centre', 'community_centre:for'}
found = set()

def save(kind, ident, tags):
    key = f'osm-{kind}-{ident}'
    if key in targets:
        targets[key]['sourceTags'] = {k: v for k, v in tags.items() if k in retained}
        found.add(key)

for block in walk._pbf_blocks(str(ROOT / 'data/osm/south-korea-261123.osm.pbf')):
    strings = [s.decode('utf-8') for s in block.stringtable.s]
    for group in block.primitivegroup:
        stream = iter(group.dense.keys_vals)
        for ident in accumulate(group.dense.id):
            tags = {}
            while (key := next(stream, 0)):
                tags[strings[key]] = strings[next(stream)]
            save('node', ident, tags)
        for node in group.nodes:
            save('node', node.id, {strings[k]: strings[v] for k, v in zip(node.keys, node.vals)})
        for way in group.ways:
            save('way', way.id, {strings[k]: strings[v] for k, v in zip(way.keys, way.vals)})
    if len(found) == len(targets):
        break
if len(found) != len(targets):
    raise RuntimeError('OSM IDs missing: ' + ', '.join(sorted(set(targets) - found)))
payload['facilities'] = [annotate_facility(row) for row in payload['facilities']]
with (ROOT / 'data/osm/south-korea-261123.osm.pbf').open('rb') as source:
    payload['sourceSha256'] = hashlib.file_digest(source, 'sha256').hexdigest()
payload['classificationScope'] = '원본 OSM 태그와 시설명에 근거한 화면 세부분류. 법정 시설 등록·현재 운영 확인 아님. 근거 부족은 세부유형 미확인.'
path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
from collections import Counter
print(json.dumps(dict(Counter(row['category'] + '/' + row['subtypeLabel'] for row in payload['facilities'])), ensure_ascii=False))
