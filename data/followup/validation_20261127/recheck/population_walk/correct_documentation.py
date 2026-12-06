"""Apply only the authorized representative-point wording correction, retaining hashes."""
import hashlib,json
from pathlib import Path
from datetime import datetime,timezone
OUT=Path(__file__).resolve().parent
ROOT=OUT.parents[4]
TARGET=ROOT/'data/followup/validation_20261127/population_walk'
path=TARGET/'README.md'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
audit=json.loads((OUT/'audit.json').read_text(encoding='utf8'))
before=sha(path)
assert before==audit['protected_file_hashes_before_after']['README.md']
text=path.read_text(encoding='utf8')
changes=[('각 후보는 중심점 1개뿐이며 실제 주민 출발점 관측표본이 아닙니다.','각 후보는 대표점 1개뿐입니다. 전체 격자 중심점은 112개이고, 격자 중심점이 구 밖인 나머지 18개는 구내로 자른 격자의 내부 대표점입니다. 실제 주민 출발점 관측표본은 아닙니다.'),
         ('나머지88개도 단일 중심점밖에 없어 주거 출입구와 승차 위치를 확인해야 합니다.','나머지88개도 격자당 대표점 1개밖에 없어 주거 출입구와 승차 위치를 확인해야 합니다.')]
for old,new in changes:
    assert text.count(old)==1,old
    text=text.replace(old,new)
path.write_text(text,encoding='utf8')
changed=[]
for rel,h in audit['protected_file_hashes_before_after'].items():
    if sha(TARGET/rel)!=h:changed.append(rel)
assert changed==['README.md'],changed
record={'at':datetime.now(timezone.utc).isoformat(),'authorization':'Parent explicitly requested documentation-only correction after accepting centroid finding.',
    'path':path.relative_to(ROOT).as_posix(),'before_sha256':before,'after_sha256':sha(path),'replacements':[{'before':a,'after':b} for a,b in changes],
    'data_or_summary_changed':False,'files_changed_since_audit':changed,'audit_original_unchanged_claim':'Refers to audit execution before this separately documented authorized correction.'}
(OUT/'documentation_correction.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'CORRECTED','changed':changed,'data_or_summary_changed':False}))
