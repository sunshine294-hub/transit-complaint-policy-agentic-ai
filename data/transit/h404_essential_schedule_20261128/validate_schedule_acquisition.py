"""Verify newly acquired 27 November records and keep schedule gaps explicit."""
import csv,hashlib,json
from collections import Counter,defaultdict
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
HERE=Path(__file__).resolve().parent;REPO=HERE.parents[2]
def read(path):
    with path.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def write(name,rows):
    with (HERE/name).open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def token(x):return 'vehicle_'+hashlib.sha256(('H404-public-research-v1|'+str(x)).encode()).hexdigest()[:16] if x else ''
raw=[json.loads(line) for line in (HERE/'gbis_h404_2026-11-27.source.jsonl').read_text(encoding='utf-8').splitlines()]
rows=read(HERE/'gbis_h404_2026-11-27.csv');coverage=read(HERE/'gbis_h404_2026-11-27_coverage.csv')
assert len(raw)==len(coverage)==124
assert {int(r['staOrder']) for r in raw}==set(range(1,125))
assert all(r['sDay']=='2026-11-27' and r['routeId']=='233000378' and r['http_status']==200 and not r.get('error') for r in raw)
expected=[];source_fields=set()
for r in raw:
    query={k:v[0] for k,v in parse_qs(urlsplit(r['url']).query).items()}
    assert all(query[k]==r[k] for k in ('routeId','stationId','staOrder','sDay'))
    response=r['payload']['response'];assert response['msgHeader']['resultCode']==0
    events=response['msgBody']['pastArrivalList'];events=[events] if isinstance(events,dict) else events
    for e in events:
        source_fields.update(e)
        assert (str(e['routeId']),str(e['stationId']),str(e['staOrder']),str(e['infotm']))==('233000378',r['stationId'],r['staOrder'],'20261127')
        expected.append((str(e['routeId']),str(e['stationId']),str(e['staOrder']),token(e['vehId']),str(e['routeSeq']),str(e.get('arrivalDate') or ''),str(e.get('depatureDate') or '')))
actual=[(r['routeId'],r['stationId'],r['staOrder'],r['vehId'],r['routeSeq'],r['arrivalDate'],r['depatureDate']) for r in rows]
assert Counter(expected)==Counter(actual) and len(rows)==2729
assert all(r['vehId'].startswith('vehicle_') for r in rows)
assert not any(any(s in k.lower() for s in ('plateno','vehicleno','license','registrationno')) for k in source_fields)
groups=defaultdict(list)
for r in rows:groups[int(r['staOrder'])].append(r)
supply=[]
for sequence,events in sorted(groups.items()):
    departures=sorted(e['depatureDate'] for e in events if e['depatureDate']);arrivals=sorted(e['arrivalDate'] for e in events if e['arrivalDate'])
    supply.append({'service_date':'2026-11-27','data_kind':'historical_observed_not_scheduled','route_id':'233000378','station_id':events[0]['stationId'],'stop_sequence':sequence,'station_name':events[0]['station_name'],
        'direction':'toward_suwon' if sequence<=61 else 'toward_biovalley','query_status':'events_returned','event_rows':len(events),
        'observed_arrival_count':len(arrivals),'observed_departure_count':len(departures),'first_observed_departure':departures[0] if departures else None,
        'last_observed_departure':departures[-1] if departures else None,'scheduled_trip_count':None,'current_waiting_people':None})
write('observed_supply_by_stop_20261127.csv',supply)
old={r['route_id']:r for r in read(REPO/'data/followup/service/manse_route_registry_20261125/manse_route_terminal_service.csv')}
new=read(HERE/'published_terminal_summary_by_day.csv');changes=[]
for r in new:
    prefix={'weekday':'','saturday':'sat','sunday':'sun','weekend_combined':'we'}[r['day_type']]
    for field in ('upFirstTime','upLastTime','downFirstTime','downLastTime','peekAlloc','nPeekAlloc'):
        oldkey=prefix+field[0].upper()+field[1:] if prefix else field
        a,b=old[r['route_id']].get(oldkey,''),r[field]
        changes.append({'route_id':r['route_id'],'route_name':r['route_name'],'day_type':r['day_type'],'field':field,'previous_20261125':a,'refreshed_20261128':b,'changed':a!=b,'effective_date_verified':False})
write('terminal_summary_field_comparison.csv',changes)
legacy_paths=[REPO/'data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv',REPO/'data/transit/schedule_alternatives_20261128/gbis_h404_2026-11-25_to_2026-11-26.csv']
legacy_hashes=[hashlib.sha256(p.read_bytes()).hexdigest() for p in legacy_paths]
assert legacy_hashes==['b14e1fcd73da07258d94dac510dfa69564dae4a5f10b333f28c1984a58acdf39','8432b27e1370d7ae4530e3df67fab140cce3053d871297e417bc5f6538345b6f']
source_status=json.loads((HERE/'official_source_acquisition.json').read_text(encoding='utf-8'))
report={'status':'verified_new_historical_day_current_trip_schedule_still_missing','new_unique_stop_queries':124,'new_service_date':'2026-11-27','new_historical_event_rows':len(rows),
    'all_queries_http_200_result_0':True,'all_event_metadata_validated':True,'all_event_rows_match_csv':True,'stable_vehicle_pseudonyms_exported':True,'license_plate_fields_absent':True,
    'supply_stop_rows':len(supply),'terminal_observed_departures':{str(r['stop_sequence']):r['observed_departure_count'] for r in supply if r['stop_sequence'] in (1,61,124)},
    'official_discovery_pages_downloaded':sum(r['status']=='downloaded' for r in source_status['web_sources']),'gbis_route_details_refreshed':5,'published_summary_day_type_rows':len(new),
    'terminal_summary_fields_compared':len(changes),'terminal_summary_fields_changed':sum(r['changed'] for r in changes),
    'current_h404_full_124_stop_trip_timetable_acquired':False,'current_trip_vehicle_assignment_acquired':False,'current_service_calendar_with_exceptions_acquired':False,
    'explicit_official_nonpublication_or_confidentiality_statement_found':False,
    'absence_scope':'No full current stop-level trip timetable was found in the operator returned timetable list, city returned transit overview, KD returned route guide, GBIS routeDetail 5 responses and route-info specification, or the checked KTDB GTFS notice/catalog. This is not proof that the data does not exist or is confidential.',
    'preexisting_19_days_not_counted_as_new':True,'preexisting_inputs_hashes_unchanged':legacy_hashes,
    'initial_timeout_stop_58_resolved':True,'checkpoint_retains_failed_attempt':True,
    'historical_and_current_scheduled_data_kept_separate':True,'output_hashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (HERE/'gbis_h404_2026-11-27.source.jsonl',HERE/'gbis_h404_2026-11-27.csv',HERE/'gbis_h404_2026-11-27_coverage.csv',HERE/'observed_supply_by_stop_20261127.csv',HERE/'terminal_summary_field_comparison.csv')}}
(HERE/'essential_schedule_verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=True))
