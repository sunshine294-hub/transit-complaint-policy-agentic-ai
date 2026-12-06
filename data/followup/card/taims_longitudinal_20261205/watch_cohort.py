"""Process verified daily archives as the collection advances, for at most 90 minutes."""
from pathlib import Path
import json,time,sys
from build_cohort import ROOT,PRIVATE,OUT,process,summarize
OUT.mkdir(parents=True,exist_ok=True);(ROOT/'cohort_days').mkdir(exist_ok=True)
started=time.monotonic();last_report=0
while time.monotonic()-started<5400:
 for meta in sorted((ROOT/'days').glob('*.json')):
  r=json.loads(meta.read_text(encoding='utf-8'))
  if r.get('status')!='verified':continue
  try:process(PRIVATE/r['file'])
  except Exception as exc:
   print('PROCESS_FAILED',r['service_date'],type(exc).__name__,flush=True);sys.exit(1)
 count=len(list((ROOT/'cohort_days').glob('*.json')))
 if count==42:
  summarize();sys.exit(0)
 if time.monotonic()-last_report>=60:
  print('COHORT_PROGRESS',count,'of 42',flush=True);last_report=time.monotonic()
 time.sleep(10)
summarize();print('INCOMPLETE_TIMEOUT',flush=True);sys.exit(2)
