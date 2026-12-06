"""Separate a successfully queried route record from an available arrival prediction."""
import csv
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent

def count(value, choices=None):
    if value is None or isinstance(value,bool) or not isinstance(value,(str,int,float)) or str(value).strip()=='':
        return None
    try:
        n=float(value)
    except ValueError:
        return None
    if not n.is_integer() or n<0 or (choices and n not in choices):
        return None
    return int(n)

manifest=json.loads((HERE/'live_probe.json').read_text(encoding='utf-8'))
rows=[]
for query in manifest:
    if query.get('label')!='suwon_station_live' or query.get('status')!='items_returned':
        continue
    payload=json.loads((HERE/query['file']).read_text(encoding='utf-8'))
    items=payload['response']['msgBody']['busArrivalList']
    if isinstance(items,dict): items=[items]
    for item in items:
        row=dict(data_kind='public_live_query_snapshot',requested_at=query['requested_at'],collected_at=query['collected_at'],
                 provider_query_time=query['provider_query_time'],source_file=query['file'],
                 route_id=item['routeId'],route_name=item['routeName'],route_type=item['routeTypeCd'],
                 station_id=item['stationId'],stop_sequence=item['staOrder'])
        for suffix in (1,2):
            row[f'prediction_minutes_{suffix}']=count(item.get(f'predictTime{suffix}'))
            row[f'remaining_seats_{suffix}']=count(item.get(f'remainSeatCnt{suffix}'))
            row[f'crowding_{suffix}']=count(item.get(f'crowded{suffix}'),{1,2,3,4})
        row['prediction_status']='available' if any(row[f'prediction_minutes_{s}'] is not None for s in (1,2)) else 'no_valid_prediction_in_response'
        row['observed_queue_people']=None
        rows.append(row)
if rows:
    with (HERE/'live_station_snapshot.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
summary=dict(route_records=len(rows),routes=[str(r['route_name']) for r in rows],
             records_with_prediction=sum(r['prediction_status']=='available' for r in rows),
             records_with_numeric_seats=sum(any(r[f'remaining_seats_{s}'] is not None for s in (1,2)) for r in rows),
             records_with_crowding=sum(any(r[f'crowding_{s}'] is not None for s in (1,2)) for r in rows),
             actual_queue_observations=0,
             note='HTTP/provider success does not imply an available arrival, seat or crowding prediction; blanks remain unknown.')
(HERE/'live_normalization.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary,ensure_ascii=False,indent=2))
