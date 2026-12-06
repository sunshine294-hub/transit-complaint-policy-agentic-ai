"""Process only verified extension archives while acquisition runs separately."""
from pathlib import Path
import json
import time
import build_cohort as build

ROOT=Path(__file__).resolve().parent
build.OUT.mkdir(parents=True,exist_ok=True)
(ROOT/'cohort_days').mkdir(exist_ok=True)
if not build.SECRET.exists():
    raise RuntimeError('Existing cohort token key required')
selected=json.loads((ROOT/'selection.json').read_text(encoding='utf-8'))['files']
pending={item['service_date']:item for item in selected}
deadline=time.monotonic()+7200
while pending and time.monotonic()<deadline:
    progress=False
    for day in list(pending):
        meta=ROOT/'days'/f'{day}.json'
        if not meta.exists():
            continue
        record=json.loads(meta.read_text(encoding='utf-8'))
        if record.get('status')!='verified':
            continue
        build.process(build.PRIVATE/pending[day]['file'])
        del pending[day]
        progress=True
    if pending and not progress:
        time.sleep(5)
if pending:
    raise RuntimeError('Extension archives incomplete before processing deadline')
build.summarize()
