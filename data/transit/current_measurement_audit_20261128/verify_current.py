"""Independently verify the saved current public-provider values and observation limits."""
import csv
import hashlib
import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT=Path(__file__).resolve().parent
TRANSIT=OUT.parent
KST=timezone(timedelta(hours=9))

def load(p):return json.loads(p.read_text(encoding='utf-8'))
def read(p):
    with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

capacity=TRANSIT/'current_capacity_20261128'
logs=[json.loads(line) for line in (capacity/'query_log.jsonl').read_text(encoding='utf-8').splitlines()]
sources={}
for q in logs:
    assert q['http_status']==200 and q['provider_result_code']==0
    p=capacity/q['sanitized_source'];assert sha(p)==q['sanitized_sha256']
    j=load(p);header=j['response']['msgHeader'];items=j['response']['msgBody']['busArrivalList']
    if isinstance(items,dict):items=[items]
    sources[q['sanitized_source']]=items
    requested=datetime.fromisoformat(q['requested_at_kst']);received=datetime.fromisoformat(q['response_at_kst'])
    provided=datetime.fromisoformat(header['queryTime']).replace(tzinfo=KST)
    assert requested<=received and abs((provided-received).total_seconds())<10
    assert requested.date().isoformat()=='2026-11-28'
rows=read(capacity/'current_capacity.csv');valid=[];h404=[]
for r in rows:
    i=int(r['candidate_index'])
    raw=next(x for x in sources[r['sanitized_source']] if str(x['routeId'])==r['route_id'] and str(x['staOrder'])==r['provider_stop_sequence'])
    assert str(raw['stationId'])==r['station_id']
    if r['remaining_seats']:
        assert int(raw['routeTypeCd']) in (11,12,14,16,17,21,22)
        assert raw.get(f'predictTime{i}') not in (None,'') and float(raw[f'predictTime{i}'])>=0
        assert int(r['remaining_seats'])==int(raw[f'remainSeatCnt{i}'])>=0
        valid.append(r)
    if r['route_id']=='233000378':
        assert r['remaining_seats']==''
        if r['crowding_category']:
            assert int(r['crowding_category']) in (1,2,3,4)
            assert raw.get(f'predictTime{i}') not in (None,'')
            assert int(raw[f'crowded{i}'])==int(r['crowding_category'])
            h404.append(r)
assert len(valid)==51 and len({r['route_id'] for r in valid})==12 and len(h404)==6

direct=[]
for q in load(OUT/'location_probe.json'):
    assert q['http_status']==200 and sha(OUT/q['file'])==q['sanitized_sha256']
    j=load(OUT/q['file']);h=j['response']['msgHeader'];assert h['resultCode']==0
    for n,item in enumerate(j['response']['msgBody']['busLocationList'],1):
        rid=str(item['routeId']);assert rid==q['route_id']
        supported=rid=='233000125' # Type11 independently confirmed in the dated registry.
        row=dict(route_id=rid,route_name='1008' if supported else 'H404',record_index=n,
                 source_file=q['file'],requested_at_kst=q['requested_at_kst'],response_at_kst=q['response_at_kst'],provider_query_time=h['queryTime'],
                 station_id=item['stationId'],station_sequence=item['stationSeq'],state_code=item['stateCd'],
                 raw_remaining_seats=item.get('remainSeatCnt'),remaining_seats=item.get('remainSeatCnt') if supported else None,
                 seat_status='provider_reported_integer' if supported else 'unsupported_route_type_placeholder_not_interpreted',
                 crowded_code=item.get('crowded') if not supported else None,
                 crowding_label={1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'}.get(item.get('crowded')) if not supported else None,
                 sensor_measurement_timestamp=None,observed_queue_people=None,
                 observation_kind='current_provider_response_not_independent_field_count')
        assert 'vehId' not in item and not any('plate' in k.lower() for k in item)
        direct.append(row)
with (OUT/'independent_location_snapshot.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.DictWriter(f,fieldnames=list(direct[0]));w.writeheader();w.writerows(direct)

camera=TRANSIT/'current_queue_camera_20261128'
cameraj=load(camera/'camera_queue_verification.json')
assert cameraj['current_h404_waiting_people'] is None and cameraj['zero_imputation_applied'] is False
for name,digest in cameraj['frame_file_hashes'].items():
    assert sha(camera/name)==digest
# Two agents saved exactly the same official camera list; verify its position names directly.
camera2=TRANSIT/'current_queue_sources_20261128'
assert sha(camera/'hwaseong_public_cctv.source.json')==sha(camera2/'hwaseong_cctv_list.source.json')
registry=load(camera/'hwaseong_public_cctv.source.json')
by_id={int(x['cctvId']):x for x in registry}
assert '북양교차로' in by_id[61]['facLocation']
assert '기업은행사거리' in by_id[26]['facLocation']
assert '남양LH10단지앞사거리' in by_id[31]['facLocation']
result=dict(status='PASS',collection_start=min(x['requested_at_kst'] for x in logs),collection_end=max(x['response_at_kst'] for x in logs),
            successful_public_station_queries=len(logs),valid_target_numeric_seat_records=len(valid),seat_routes=12,
            h404_station_crowding_records=len(h404),direct_location_query_time=[x['provider_query_time'] for x in direct[:1]]+[direct[-1]['provider_query_time']],
            direct_h404_vehicle_records=sum(x['route_id']=='233000378' for x in direct),
            direct_1008_reported_seats=[x['remaining_seats'] for x in direct if x['route_id']=='233000125'],
            current_h404_numeric_seats=None,current_queue_people=None,independent_field_count=None,
            queue_status='not_acquired_after_public_source_and_video_checks',
            measurement_timestamp_status='query_time_and_collection_time_available_sensor_time_unknown',
            caveat='Repeated candidate observations are not distinct bus counts. Values are historical snapshots after the recorded collection time.')
(OUT/'verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
