"""Apply the coordinator-authorized README-only field-codebook correction."""
from pathlib import Path
from datetime import datetime,timezone
import hashlib
import json

HERE=Path(__file__).resolve().parent
BASE=HERE.parent.parent/'demand'
path=BASE/'README.md'
before=path.read_bytes()
old='[GBIS 공식 설명](https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival)은 1여유·2보통·3혼잡·4매우혼잡으로 안내합니다. 해당 공식 설명을 참고해 코드 수준을 읽을 수 있지만, 실제 승객 대기·미탑승·입석 인원과 확정 결행은 이 자료로 확인할 수 없습니다.'
new='[GBIS 공식 설명](https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival)의 1여유·2보통·3혼잡·4매우혼잡은 `crowded1`·`crowded2`의 코드북입니다. 보관한 과거도착 응답의 `density`와 동일한 코드북인지는 확인되지 않았습니다. 현재 결과는 원문 `density`의 숫자 코드 집계이며, 실제 승객 대기·미탑승·입석 인원과 확정 결행은 이 자료로 확인할 수 없습니다.'
content=before.decode('utf-8')
assert content.count(old)==1
after=content.replace(old,new).encode('utf-8')
snapshot={p.relative_to(BASE).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in BASE.rglob('*') if p.is_file()}
audit=json.loads((HERE/'audit.json').read_text(encoding='utf-8'))
assert snapshot==audit['originals_snapshot_sha256'],'Dataset changed since audit; review before applying documentation correction'
path.write_bytes(after)
after_snapshot={p.relative_to(BASE).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in BASE.rglob('*') if p.is_file()}
changed=[name for name in snapshot if snapshot[name]!=after_snapshot[name]]
assert changed==['README.md'],changed
record=dict(corrected_utc=datetime.now(timezone.utc).isoformat(),target='data/followup/validation_20261127/demand/README.md',before_sha256=hashlib.sha256(before).hexdigest(),after_sha256=hashlib.sha256(after).hexdigest(),reason='The cited official mBusArrival codebook documents crowded1/crowded2; equivalence to archived pastArrival density is unverified. Keep verified numeric counts and restrict interpretation.',old_text=old,new_text=new,changed_files=changed,other_demand_files_unchanged=len(snapshot)-1,data_summary_producer_unchanged=True,authorization='Coordinator explicitly authorized this README-only documentation correction after audit completion.')
(HERE/'documentation_correction.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in record.items() if k not in ('old_text','new_text')},ensure_ascii=True))
