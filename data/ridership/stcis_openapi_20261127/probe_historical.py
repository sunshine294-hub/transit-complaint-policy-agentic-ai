import json, importlib.util
from pathlib import Path
p=Path(__file__).with_name("collect_stcis.py");s=importlib.util.spec_from_file_location("collector",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
for date in ['20210630','20240630','20250630','20260630']:
 for s,d,label in [('4159025900','4159026200','old_manse'),('4159025900','4111514000','old_hyangnam_suwon'),('1114017000','1117013000','seoul')]:
  o=m.get('quarterod',dict(opratDate=date,stgEmdCd=s,arrEmdCd=d),f'probe_{label}_{date}')
  print(json.dumps(dict(date=date,label=label,status=o.get('status'),count=o.get('count'),sample=o.get('result',[])[:1]),ensure_ascii=True),flush=True)
