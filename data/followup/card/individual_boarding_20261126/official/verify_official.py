"""Read-only public GET probes. Run with Python 3; no credentials or application submission."""
from __future__ import annotations
import datetime as dt
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parents[4]
OUTPUT = ROOT / "network_recheck" if "--network-recheck" in sys.argv else ROOT
ENDPOINTS = {
    "kts_001": "https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_001",
    "kts_007": "https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_007",
    "apply_guide": "https://dsz.kdata.or.kr/svc/page/apply/add/index.do",
    "apply_path": "https://dsz.kdata.or.kr/member/apply/add/data_index.do",
    "data_search": "https://dsz.kdata.or.kr/svc/data/search.do",
    "official_2025_notice": "https://gits.gg.go.kr/web/newboard/3386.do?idx=196662793&mode=view",
}

def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat()

def inspect_body(body):
    text = body.decode("utf-8", errors="replace")
    try:
        obj = json.loads(text)
        return {"format": "json", "data_id": obj.get("data", {}).get("dataId") if isinstance(obj, dict) else None,
                "column_count": len(obj.get("columns", [])) if isinstance(obj, dict) else None,
                "catalogue_schema_confirmed": isinstance(obj, dict) and isinstance(obj.get("columns"), list)}
    except (ValueError, TypeError):
        html = bool(re.search(r"<!doctype html|<html", text, re.I))
        return {"format": "html" if html else "other", "has_password_input": bool(re.search(r'type=[\"\']password', text, re.I)),
                "login_related_text_present": bool(re.search(r"로그인|login|signin", text, re.I)),
                "catalogue_schema_confirmed": False,
                "note": "Login-related navigation alone does not prove a login wall; no catalogue schema is confirmed from HTML."}

def probe(key, url):
    attempts = []
    for n in range(1, 3):
        record = {"attempt": n, "requested_url": url, "started_utc": utc(), "method": "GET"}
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (public-catalogue-verification)", "Accept": "application/json,text/html;q=0.9,*/*;q=0.8"})
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                body = response.read()
                record.update(http_status=response.status, final_url=response.url,
                              response_headers={k: v for k, v in response.headers.items() if k.lower() not in ("cookie", "set-cookie", "authorization", "proxy-authorization")}, inspection=inspect_body(body))
            path = OUTPUT / f"{key}.attempt{n}.response.bin"
            path.write_bytes(body)
            record.update(raw_response_file=path.name, bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), success=True)
        except urllib.error.HTTPError as exc:
            body = exc.read()
            path = OUTPUT / f"{key}.attempt{n}.error-response.bin"
            path.write_bytes(body)
            record.update(http_status=exc.code, final_url=exc.url, success=False, error_type=type(exc).__name__, error=str(exc),
                          raw_response_file=path.name, bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), inspection=inspect_body(body))
        except Exception as exc:
            record.update(http_status=None, success=False, error_type=type(exc).__name__, error=str(exc),
                          raw_response_file=None, sha256=None)
        record["completed_utc"] = utc()
        attempts.append(record)
        if record["success"]:
            break
    return attempts

def catalogue_schema(path, basis):
    raw = path.read_bytes()
    obj = json.loads(raw.decode("utf-8-sig"))
    samples = obj.get("sampleData", [])
    return {
        "file": path.relative_to(PROJECT).as_posix(), "sha256": hashlib.sha256(raw).hexdigest(),
        "basis": basis,
        "data_id": obj["data"]["dataId"], "catalogue_updated": obj["data"].get("fmtUpdatedDt"),
        "period_description": obj["data"].get("introducionDetail"),
        "columns": [{k: col.get(k) for k in ("physicalNm", "logicalNm", "type", "size")} for col in obj["columns"]],
        "column_count": len(obj["columns"]), "masked_sample_rows": len(samples),
        "sample_missing_alighting_time": sum(not row.get("GFF_DT") for row in samples) if obj["data"]["dataId"] == "KTS_001" else None,
        "sample_missing_alighting_stop": sum(not row.get("TCBO_GFF_STTN_ID") for row in samples) if obj["data"]["dataId"] == "KTS_001" else None,
        "is_h404_operational_microdata": False,
    }

def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    if "--summarize-existing" in sys.argv:
        result = json.loads((OUTPUT / "evidence.json").read_text(encoding="utf-8"))
    else:
        result = {"run_started_utc": utc(), "scope": "Public read-only GET; no login, contact or application", "endpoints": {}}
        for key, url in ENDPOINTS.items():
            result["endpoints"][key] = probe(key, url)
        result["run_completed_utc"] = utc()
    result["historical_catalogues"] = [catalogue_schema(PROJECT / "data" / "ridership" / name, "Previously saved 2026-11-25 catalogue response; not current live confirmation") for name in ("dsz_kts_001_metropolitan_card_catalog_20261125.json", "dsz_kts_007_route_stop_catalog_20261125.json")]
    result["live_catalogues"] = []
    for key in ("kts_001", "kts_007"):
        for response in result["endpoints"][key]:
            if response.get("inspection", {}).get("catalogue_schema_confirmed"):
                result["live_catalogues"].append(catalogue_schema(OUTPUT / response["raw_response_file"], "Live public GET catalogue JSON; metadata and masked preview only"))
    for responses in result["endpoints"].values():
        for response in responses:
            if response.get("response_headers"):
                response["response_headers"] = {k: v for k, v in response["response_headers"].items() if k.lower() not in ("cookie", "set-cookie", "authorization", "proxy-authorization")}
    result["guide_findings"] = {"basis": "unconfirmed"}
    guide_response = next((x for x in result["endpoints"]["apply_guide"] if x.get("success")), None)
    if guide_response:
        text = (OUTPUT / guide_response["raw_response_file"]).read_text(encoding="utf-8")
        text = re.sub(r"<script\b.*?</script>|<style\b.*?</style>", "", text, flags=re.S | re.I)
        lines = [x.strip() for x in html.unescape(re.sub(r"<[^>]+>", "\n", text)).splitlines() if x.strip()]
        result["guide_findings"] = {"basis": guide_response["raw_response_file"], "lines": [x for x in lines if any(k in x for k in ("최대 28일", "최대 10일", "다른 이용자 예약", "한국교통안전공단"))], "warning": "General safe-zone and linked-agency routes differ; route-specific applicability to KTS_001/007 and actual reservation availability remain unconfirmed."}
    result["assessment"] = {
        "h404_2026_11_14_actual_boarding_alighting_microdata_acquired": False,
        "h404_2026_11_21_actual_boarding_alighting_microdata_acquired": False,
        "current_latest_available_operating_date": "unconfirmed",
        "raw_tag_vs_imputed_alighting_definition": "unconfirmed; no explicit provenance flag in the saved 19 columns",
        "virtual_card_key_scope_and_rotation": "unconfirmed",
        "user_cnt_multi_passenger_payment_definition": "unconfirmed",
        "current_application_availability_and_review_schedule": "unconfirmed",
        "current_export_conditions": "unconfirmed; historical 2025 announcement supports approval and results-only export",
        "missing_sample_warning": "Masked preview is not a population sample; do not estimate population missingness from it.",
    }
    result["assessment_completed_utc"] = utc()
    (OUTPUT / "evidence.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"endpoints": {k: [{"attempt": r["attempt"], "success": r["success"], "http_status": r["http_status"], "error": r.get("error"), "inspection": r.get("inspection")} for r in v] for k, v in result["endpoints"].items()}, "schema_counts": [x["column_count"] for x in result["historical_catalogues"]]}, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
