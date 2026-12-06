"""Recheck public KTS_001/007 metadata and safe-zone guide; no application or login."""
import importlib.util
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DATA=Path(__file__).resolve().parent
SOURCE=DATA/'followup/card/individual_boarding_20261126/official/verify_official.py'
OUT=DATA/'ridership/kts001_review_20261128'


def main():
    OUT.mkdir(exist_ok=True)
    if '--saved' in sys.argv:
        from bs4 import BeautifulSoup
        report=json.loads((OUT/'current_review.json').read_text(encoding='utf-8'))
        record=next(r for r in report['endpoints']['apply_guide'] if r['success'])
        doc=BeautifulSoup((OUT/record['raw_response_file']).read_bytes(),'html.parser')
        for tag in doc(['script','style']):
            tag.decompose()
        lines=[s.strip() for s in doc.get_text('\n').splitlines() if s.strip()]
        selected=set()
        for i,line in enumerate(lines):
            if any(k in line for k in ('반출','승인','최대 28','최대 10','한국교통안전공단','이용료','무료','심사','원격')):
                selected.update(range(max(0,i-1),min(len(lines),i+3)))
        print('\n'.join(lines[i] for i in sorted(selected)))
        return
    spec=importlib.util.spec_from_file_location('official_review',SOURCE)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.OUTPUT=OUT
    targets={k:module.ENDPOINTS[k] for k in ('kts_001','kts_007','apply_guide')}
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=dict(zip(targets,pool.map(lambda k:module.probe(k,targets[k]),targets)))
    report=dict(checked_utc=module.utc(),scope='Official public metadata GET only; no login/application or operational microdata',endpoints=results)
    for key in ('kts_001','kts_007'):
        result=next((r for r in results[key] if r.get('inspection',{}).get('catalogue_schema_confirmed')),None)
        if result:
            obj=json.loads((OUT/result['raw_response_file']).read_bytes())
            report[key]=dict(data=obj['data'],columns=[{k:c.get(k) for k in ('physicalNm','logicalNm','type','size')} for c in obj['columns']],
                            masked_preview_rows=len(obj.get('sampleData',[])))
    (OUT/'current_review.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    for key,records in results.items():
        print(json.dumps(dict(endpoint=key,attempts=[dict(http_status=r.get('http_status'),success=r['success'],
              inspection=r.get('inspection'),error=r.get('error_type')) for r in records]),ensure_ascii=False))
    for key in ('kts_001','kts_007'):
        if key in report:
            print(json.dumps(dict(key=key,metadata=report[key]),ensure_ascii=False))


if __name__=='__main__':
    main()
