"""Query public mobile endpoints once each; archive redacted evidence and status."""
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path
import requests

HERE = Path(__file__).resolve().parent
BASE = 'https://m.gbis.go.kr/api/'
QUERIES = [
    ('h404_live_suwon', 'busArrival', dict(routeId='233000378', stationId='201000592', stationSeq='61')),
    ('suwon_station_live', 'stationArrivals', dict(stationId='201000592')),
    ('h404_past_20261126', 'pastArrival', dict(routeId='233000378', stationId='201000592', staOrder='61', sDay='2026-11-26')),
    ('h404_past_20261124', 'pastArrival', dict(routeId='233000378', stationId='201000592', staOrder='61', sDay='2026-11-24')),
]

def clean(value):
    if isinstance(value, dict):
        return {k:clean(v) for k,v in value.items() if not any(s in k.lower() for s in ('plate', 'vehid', 'servicekey', 'apikey'))}
    if isinstance(value, list):
        return [clean(v) for v in value]
    return value

def main():
    manifest = []
    for label, endpoint, params in QUERIES:
        record = dict(label=label, endpoint=BASE+endpoint, params=params,
                      requested_at=datetime.now(timezone.utc).isoformat(), mode='public_mobile_no_key')
        try:
            r = requests.get(BASE+endpoint, params=params, timeout=20)
            record.update(http_status=r.status_code, bytes=len(r.content), original_sha256=hashlib.sha256(r.content).hexdigest())
            try:
                data = r.json()
            except ValueError:
                record['status']='non_json'
                data = None
            if data is not None:
                safe = clean(data)
                name=label+'.sanitized.json'
                encoded=json.dumps(safe, ensure_ascii=False, indent=2).encode('utf-8')
                (HERE/name).write_bytes(encoded)
                record.update(file=name, sanitized_sha256=hashlib.sha256(encoded).hexdigest())
                response=data.get('response', {})
                header=response.get('msgHeader', {})
                record.update(provider_query_time=header.get('queryTime'), provider_result_code=header.get('resultCode'))
                if endpoint=='busArrival':
                    rows=data.get('rows')
                elif endpoint=='stationArrivals':
                    rows=(response.get('msgBody') or {}).get('busArrivalList')
                else:
                    rows=(response.get('msgBody') or {}).get('pastArrivalList')
                if isinstance(rows,dict): rows=[rows]
                record['item_count']=len(rows) if isinstance(rows,list) else 0
                record['returned_fields']=sorted({k for row in rows for k in row}) if isinstance(rows,list) else []
                code=record.get('provider_result_code')
                record['status']=('items_returned' if record['item_count'] else 'no_items') if r.ok else 'http_error'
                if r.ok and code is not None and str(code) not in ('0', '00', '4', '04'):
                    record['status']='provider_error'
        except requests.RequestException as exc:
            record.update(status='network_error', error_type=type(exc).__name__)
        record['collected_at']=datetime.now(timezone.utc).isoformat()
        manifest.append(record)
        time.sleep(0.5)
    (HERE/'live_probe.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2),encoding='utf-8')
    print(json.dumps(manifest,ensure_ascii=False,indent=2))

if __name__=='__main__':
    main()
