import importlib.util, json
from pathlib import Path
p=Path(__file__).with_name('collect_stcis.py');s=importlib.util.spec_from_file_location('collector',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
a=m.get('areacode',{'sdCd':'41','sggCd':'41590'},'areas_old_hwaseong')
t=[r for r in a.get('result',[]) if r['emdCd'].endswith('00')]
print(json.dumps(t,ensure_ascii=True),flush=True)
for date,s,d,label in [
('20261115','4159125300','4159125300','new_same'),
('20261115','4159025900','4159026200','old_pair'),
('20261024','4159025900','4159026200','old_pair'),
('20250115','4159025900','4159026200','old_pair'),
('20261115','1114017000','1117013000','seoul'),
('20210630','1114017000','1117013000','guide'),
('20261115','4159125300','','dest_blank')]:
 obj=m.get('quarterod',dict(opratDate=date,stgEmdCd=s,arrEmdCd=d),'probe_'+label+'_'+date)
 print(json.dumps(dict(date=date,label=label,status=obj.get('status'),count=obj.get('count'),error=obj.get('error'),sample=obj.get('result',[])[:1]),ensure_ascii=True),flush=True)
