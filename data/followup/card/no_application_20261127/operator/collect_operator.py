"""Collect public operator sources with GET only; never authenticate or submit."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parent
SOURCES = {
    "hu_data_home": "https://data.hu.or.kr/",
    "data_go_catalogue": "https://www.data.go.kr/data/15102558/fileData.do",
    "hu_route_guide": "https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp",
    "hwaseong_route_notice": "https://www.hscity.go.kr/www/user/bbs/BD_selectBbs.do?q_bbsCode=1162&q_bbscttSn=20261110121934432",
}

def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat()

def collect(key, url):
    record = {"id": key, "url": url, "method": "GET", "started_utc": utc()}
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
        with urllib.request.urlopen(request, timeout=35) as response:
            data = response.read()
            record.update(http_status=response.status, final_url=response.url, content_type=response.headers.get("Content-Type"))
        path = ROOT / "raw" / (key + ".response.bin")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        record.update(success=True, body_file=path.relative_to(ROOT).as_posix(), bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
    except urllib.error.HTTPError as exc:
        data = exc.read()
        path = ROOT / "raw" / (key + ".error_response.bin")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        record.update(success=False, http_status=exc.code, error_type=type(exc).__name__, error=str(exc),
                      body_file=path.relative_to(ROOT).as_posix(), bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
    except Exception as exc:
        record.update(success=False, http_status=getattr(exc, "code", None), error_type=type(exc).__name__, error=str(exc))
    record["completed_utc"] = utc()
    return record

def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    sources = SOURCES
    if len(sys.argv) > 1:
        sources = json.loads((ROOT / sys.argv[1]).read_text(encoding="utf-8"))
    records = [collect(key, url) for key, url in sources.items()]
    manifest_path = ROOT / "fetch_manifest.json"
    existing = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {"scope": "Public read-only GET; no application, contact or personal login", "sources": []}
    existing["sources"].extend(records)
    manifest_path.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
    for record in records:
        print(json.dumps(record, ensure_ascii=True))

if __name__ == "__main__":
    main()
