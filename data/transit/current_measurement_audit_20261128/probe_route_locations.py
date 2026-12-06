"""Bounded independent current vehicle-location query; redact identifiers."""
import hashlib
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests
import truststore

truststore.inject_into_ssl()
HERE=Path(__file__).resolve().parent
KST=timezone(timedelta(hours=9))

def clean(x):
    if isinstance(x,dict):
        return {k:clean(v) for k,v in x.items() if not any(s in k.lower() for s in ('plate','vehid','vehicleid','vehicleno','servicekey','apikey'))}
    return [clean(v) for v in x] if isinstance(x,list) else x

manifest=[]
for rid in ('233000378','233000125'):
    rec=dict(endpoint='https://m.gbis.go.kr/api/busLocationsOfRoute',route_id=rid,requested_at_kst=datetime.now(KST).isoformat())
    try:
        r=requests.get(rec['endpoint'],params={'routeId':rid},timeout=(6,15))
        rec.update(http_status=r.status_code,original_sha256=hashlib.sha256(r.content).hexdigest())
        if r.ok:
            safe=clean(r.json());name=f'route_{rid}.sanitized.json'
            encoded=json.dumps(safe,ensure_ascii=False,indent=2).encode('utf-8');(HERE/name).write_bytes(encoded)
            rec.update(file=name,sanitized_sha256=hashlib.sha256(encoded).hexdigest(),top_level_keys=list(safe))
    except (requests.RequestException,ValueError) as exc:
        rec['error_type']=type(exc).__name__
    rec['response_at_kst']=datetime.now(KST).isoformat()
    manifest.append(rec)
(HERE/'location_probe.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(manifest,ensure_ascii=False,indent=2))
