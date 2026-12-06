"""Inspect actual source schemas for route-specific tariff inputs."""
import csv,hashlib,json,zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]; DATA=ROOT/'data'
NS={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
records=[]
def record(p,**kw): records.append(dict(path=p.relative_to(ROOT).as_posix(),sha256=hashlib.sha256(p.read_bytes()).hexdigest(),**kw))
terms=('fare','price','charge','distance','distmeter','요금','거리')
registry=DATA/'followup/service/manse_route_registry_20261125/gbis_manse_route_registry.source.jsonl'
detail=stations=None
for line in registry.open(encoding='utf-8-sig'):
    r=json.loads(line)
    if str(r.get('route_id'))=='233000378':
        if r.get('endpoint')=='routeDetail':detail=r['payload']['record']
        if r.get('endpoint')=='routeStations':stations=r['payload']['records']
assert detail and len(stations)==124
fields=sorted({k for r in stations for k in r})
record(registry,route_id='233000378',detail_fields=sorted(detail),station_fields=fields,candidate_fare_distance_fields=[k for k in set(detail)|set(fields) if any(t in k.lower() for t in terms)])
p=DATA/'transit/gbis/GGD_RouteStationInfo_M.xlsx'
with zipfile.ZipFile(p) as z:
    shared=[''.join(e.itertext()) for e in ET.fromstring(z.read('xl/sharedStrings.xml'))]
    sheets=[]
    for n in z.namelist():
        if not n.startswith('xl/worksheets/sheet') or not n.endswith('.xml'):continue
        root=ET.fromstring(z.read(n)); fields=[]
        for c in root.find('m:sheetData/m:row',NS):
            v=c.find('m:v',NS)
            fields.append(shared[int(v.text)] if c.get('t')=='s' and v is not None else (v.text if v is not None else ''))
        sheets.append(dict(sheet=n,declared_dimension=root.find('m:dimension',NS).get('ref'),actual_headers=fields,candidate_fare_distance_fields=[k for k in fields if any(t in k.lower() for t in terms)]))
    record(p,sheets=sheets)
p=next(DATA.glob('*GTFS/*.zip'))
with zipfile.ZipFile(p) as z:
    fares=[n for n in z.namelist() if 'fare' in Path(n).name.lower()]
    n=next(n for n in z.namelist() if n.endswith('/routes.txt'))
    rows=csv.DictReader(z.read(n).decode('utf-8-sig').splitlines());fields=rows.fieldnames
    h404=[r for r in rows if r.get('route_id')=='BR_TAGO_GGB233000378'];assert len(h404)==1
    record(p,scope='2025-03 weekday analysis feed; not current tariff',fare_files=fares,route_fields=fields,h404_route_rows=h404)
result=dict(status='COMPLETED_NO_ROUTE_FARE_DISTANCE_ACQUIRED',checked_sources=records,h404_route_charging_mode=None,h404_fare_distance_matrix=None,journey_fare=None,new_fare_rows_acquired=0,
previously_available_basic_fare_rules='data/transit/fare_rules_20261128/published_fare_rules.json',limitations=['Absence concerns the inspected files, not all agency holdings.','Road or straight-line distance is not substituted for tariff distance.','Generic distance-based terms do not establish H404 charging mode.'])
(HERE/'schema_audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
