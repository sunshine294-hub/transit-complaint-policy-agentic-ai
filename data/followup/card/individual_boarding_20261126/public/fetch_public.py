"""Fetch only small public documentation pages; no credentials or data files.

Run from any directory: python fetch_public.py
Preserves HTTP errors and transport failures. A rerun creates a dated snapshot.
"""
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import urllib.request
import urllib.error
import urllib.parse
import sys

SOURCES = [
    ("seoul_campus_card_detail", "https://bigdata.seoul.go.kr/data/selectSampleData.do?r_id=P213&sample_data_seq=13"),
    ("data_go_synthetic_api", "https://www.data.go.kr/data/15154079/openapi.do"),
    ("data_go_synthetic_file", "https://www.data.go.kr/data/15148493/fileData.do"),
    ("data_go_stop_aggregate", "https://www.data.go.kr/data/15144886/fileData.do"),
    ("seoul_campus_operations", "https://news.seoul.go.kr/gov/archives/528030"),
    ("seoul_campus_home", "https://bigdata.seoul.go.kr/"),
    ("seoul_tdata_card", "https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=20006"),
    ("tmoney_home", "https://pay.tmoney.co.kr/"),
    ("tmoney_faq", "https://pay.tmoney.co.kr/ncs/pct/cuscent/ReadFaqBscList.dev"),
    ("seoul_tmoney_history", "https://news.seoul.go.kr/traffic/archives/511325"),
    ("ezl_history_guide", "https://www.cashbee.co.kr/cb/popup/trafficUseDtl.do"),
    ("ezl_home", "https://www.cashbee.co.kr/"),
    ("samsung_wallet_official_reply", "https://community.samsung.com/kr/conversations/samsung-wallet/%EA%B5%90%ED%86%B5%EC%B9%B4%EB%93%9C-%EC%83%81%EC%84%B8-%EB%82%B4%EC%97%AD-%EC%A1%B0%ED%9A%8C/r1_31734741"),
    ("seoul_campus_main", "https://bigdata.seoul.go.kr/main.do"),
    ("seoul_campus_card_search", "https://bigdata.seoul.go.kr/data/selectPageListSampleDataSet.do?r_id=P213&sch_text=%EA%B5%90%ED%86%B5%EC%B9%B4%EB%93%9C"),
    ("tmoney_use_history_public_entry", "https://pay.tmoney.co.kr/ncs/pct/mtmn/ReadTrprInqr.dev"),
    ("ezl_use_history_public_entry", "https://www.cashbee.co.kr/cb/mycashbee/myUseList.do"),
    ("tmoney_faq_history_search", "https://pay.tmoney.co.kr/ncs/pct/cuscent/ReadFaqList.ajax", {"srcHmpgKndCd":"", "srcQstnCtt":"사용내역", "fqgrSno":"", "page":"1", "rows":"30", "bestYn":"02", "faqSno":""}),
    ("tmoney_faq_alighting_search", "https://pay.tmoney.co.kr/ncs/pct/cuscent/ReadFaqList.ajax", {"srcHmpgKndCd":"", "srcQstnCtt":"하차", "fqgrSno":"", "page":"1", "rows":"30", "bestYn":"02", "faqSno":""}),
]
MAX_BYTES = 4 * 1024 * 1024

def main():
    base = Path(__file__).resolve().parent
    run = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = base / "snapshots" / run
    out.mkdir(parents=True, exist_ok=True)
    records = []
    for source in SOURCES:
        source_id, url = source[:2]
        if len(sys.argv) > 1 and source_id not in sys.argv[1:]:
            continue
        form = source[2] if len(source) > 2 else None
        record = {"id": source_id, "url": url, "collected_utc": datetime.now(timezone.utc).isoformat()}
        record.update(method="POST" if form is not None else "GET", public_search_form=form)
        try:
            request = urllib.request.Request(url, data=urllib.parse.urlencode(form).encode() if form is not None else None, headers={"User-Agent": "Mozilla/5.0 (public documentation evidence)", "Accept": "text/html,application/json,text/plain;q=0.9"})
            try:
                response = urllib.request.urlopen(request, timeout=25)
            except urllib.error.HTTPError as exc:
                response = exc
            with response:
                record.update(status=response.status, final_url=response.url, content_type=response.headers.get("Content-Type"), headers={k:v for k,v in response.headers.items() if k.lower() not in ('set-cookie','cookie','authorization','proxy-authorization')})
                body = response.read(MAX_BYTES + 1)
                if len(body) > MAX_BYTES:
                    record["truncated"] = True
                    body = body[:MAX_BYTES]
                target = out / (source_id + ".response.bin")
                target.write_bytes(body)
                record.update(body_file=str(target.relative_to(base)), bytes=len(body), sha256=hashlib.sha256(body).hexdigest())
        except Exception as exc:
            record.update(error_type=type(exc).__name__, error=str(exc))
        records.append(record)
        print(source_id, record.get("status", record.get("error_type")))
    target = out / "fetch_manifest.json"
    target.write_text(json.dumps({"run_utc": run, "max_bytes_per_document": MAX_BYTES, "sources": records}, ensure_ascii=False, indent=2), encoding="utf-8")
    (base / "latest_fetch.json").write_text(json.dumps({"manifest": str(target.relative_to(base))}, indent=2), encoding="utf-8")

if __name__ == "__main__":
    main()
