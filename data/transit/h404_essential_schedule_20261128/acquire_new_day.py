"""Probe one completed service date, then reuse the audited bounded collector."""
import hashlib,json,runpy
from pathlib import Path
HERE=Path(__file__).resolve().parent
prior=HERE.parent/'schedule_alternatives_20261128/collect_h404_new_days.py'
code=prior.read_text(encoding='utf-8')
code=code.replace('gbis_h404_2026-11-25_to_2026-11-26','gbis_h404_2026-11-27')
code=code.replace("('2026-11-25','2026-11-26')","('2026-11-27',)")
code=code.replace("('2026-11-25', '2026-11-26')","('2026-11-27',)")
code=code.replace("['2026-11-25','2026-11-26']","['2026-11-27']")
code=code.replace('248','124')
code=code.replace('25/26 November','27 November')
code=code.replace('25/26 November','27 November')
target=HERE/'collect_124_stops.py';target.write_text(code,encoding='utf-8')
module=runpy.run_path(str(target),run_name='h404_bounded_collector')
probes=[]
for order,station,name in [('61','201000592','수원역환승센터(6승강장)'),('1','233000297','바이오단지종점')]:
    row=module['fetch']({'routeId':'233000378','stationId':station,'staOrder':order,'sDay':'2026-11-27','station_name':name})
    probes.append(row)
    values,code=module['events'](row)
    if not module['validate'](row) or code!=0:break
(HERE/'completed_day_probe.source.json').write_text(json.dumps(probes,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
success=bool(probes) and all(module['validate'](r) and module['events'](r)[1]==0 for r in probes)
report={'requested_service_date':'2026-11-27','probe_count':len(probes),'probe_success':success,'probe_event_counts':[len(module['events'](r)[0]) for r in probes],'probe_codes':[module['events'](r)[1] for r in probes],'repeated_failed_probes':False,'historical_not_scheduled':True,'full_collection_started':success,'collector_origin_sha256':hashlib.sha256(prior.read_bytes()).hexdigest()}
(HERE/'completed_day_probe_verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report),flush=True)
if success:
    source=HERE/'gbis_h404_2026-11-27.source.jsonl'
    if not source.exists():source.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in probes),encoding='utf-8')
    module['main']()
