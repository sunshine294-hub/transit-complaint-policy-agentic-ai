"""Check public route reference and stream only aggregate diagnostics from private DX CSV."""
from pathlib import Path
from datetime import datetime, timezone
import csv, io, zipfile, json, hashlib, time
from collections import Counter
BASE=Path(__file__).resolve().parent
PRIVATE=BASE.parents[3]/'private'/'교통카드_개인승하차_서울TAIMS'/'TAIMS_20261118_20261114.zip'

def main():
    start=time.monotonic()
    ref=BASE/'tdata_20261114_route_reference.source.csv'
    with ref.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f)
        fields=reader.fieldnames
        routes=list(reader)
    keys={r['ROUTE_ID'] for r in routes if r['ROUTE_ID']}
    needles=['H404','화성도시공사','233000378','41111014']
    matches={needle:sum(needle in ','.join(r.values()) for r in routes) for needle in needles}
    result={'verified_utc':datetime.now(timezone.utc).isoformat(),'route_reference':{'file':ref.name,'sha256':hashlib.sha256(ref.read_bytes()).hexdigest(),'bytes':ref.stat().st_size,'rows':len(routes),'fields':fields,'unique_route_ids':len(keys),'unique_route_values_including_blank':len({r['ROUTE_ID'] for r in routes}),'blank_route_id_rows':sum(not r['ROUTE_ID'] for r in routes),'dates':sorted({r['STDR_DE'] for r in routes}),'text_match_rows':matches},'interpretation':'H404 identifiers not found in route reference is not proof that H404 is absent from all card rows; ID systems need validation.'}
    counts=Counter()
    direct=Counter()
    with zipfile.ZipFile(PRIVATE) as archive:
        with archive.open('VW_KSCC_DX_CARD.csv') as binary:
            with io.TextIOWrapper(binary,encoding='utf-8-sig',newline='') as text:
                reader=csv.DictReader(text)
                result['dx_fields']=reader.fieldnames
                if 'ROUTE_ID' not in reader.fieldnames: raise RuntimeError('unexpected schema; no rows inspected')
                for row in reader:
                    route=row.get('ROUTE_ID','')
                    counts['all_rows']+=1
                    counts['blank_route_rows' if not route else 'nonblank_route_rows']+=1
                    if route:
                        counts['mapped_route_rows' if route in keys else 'unmapped_route_rows']+=1
                        direct[route]+=1
    result['dx_aggregate']={'counts':dict(counts),'distinct_nonblank_route_ids':len(direct),'distinct_mapped_route_ids':sum(k in keys for k in direct),'distinct_unmapped_route_ids':sum(k not in keys for k in direct),'direct_reference_key_matches':{k:direct.get(k,0) for k in ['233000378','41111014']}}
    result['elapsed_seconds']=round(time.monotonic()-start,3)
    (BASE/'tdata_route_validation.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))
if __name__=='__main__': main()
