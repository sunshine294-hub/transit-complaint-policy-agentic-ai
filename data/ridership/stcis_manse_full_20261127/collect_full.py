"""Collect public STCIS town-group OD reports, with resumable page provenance.

This collector does not read .env or use an API key. Town groups include their
legal-ri codes, exactly as exposed by the public STCIS region picker.
"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

import pandas as pd
import requests
from bs4 import BeautifulSoup


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LEGACY = ROOT / "data/followup/validation_20261127/demand"
PICKERS = ROOT / "data/followup/card/no_application_20261127/stcis"
URL = "https://www.stcis.go.kr/pivotIndi/indicatorAjax.do"
REFERER = "https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&indiSel=IC0401&siteGb=P"
SESSION_PATTERN = re.compile(r";jsessionid=[^\s\"'<>?]+", re.I)


def now():
    return datetime.now(timezone.utc).isoformat()


def sha(body):
    return hashlib.sha256(body).hexdigest()


def append_json(path, record):
    with path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(record, ensure_ascii=False) + "\n")


def atomic_json(path, record):
    content = json.dumps(record, ensure_ascii=False, indent=2) + "\n"
    temp = path.with_name(f"{path.name}.{os.getpid()}.{time.time_ns()}.tmp")
    try:
        temp.write_text(content, encoding="utf-8")
        for delay in (0, 0.05, 0.1, 0.2, 0.4, 0.4):
            if delay:
                time.sleep(delay)
            try:
                temp.replace(path)
                return
            except PermissionError:
                pass
        # Windows scanners can hold rename handles while still allowing an
        # ordinary write. Keep the resumable state current via that fallback.
        for delay in (0, 0.1, 0.2):
            if delay:
                time.sleep(delay)
            try:
                path.write_text(content, encoding="utf-8")
                return
            except PermissionError:
                pass
        raise PermissionError(f"Could not update collection metadata: {path.name}")
    finally:
        try:
            temp.unlink(missing_ok=True)
        except PermissionError:
            pass


def read_jsonl(path):
    if not path.exists():
        return []
    records = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            records.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return records


def public_source_record(record):
    # No response/session headers or exception strings enter the new log.
    keep = ("retrieved_utc", "method", "url", "parameters", "selected_town",
            "direction", "file", "http_status", "bytes", "sha256", "content_type")
    return {key: record[key] for key in keep if key in record}


def sanitize(body):
    text = body.decode("utf-8")
    return SESSION_PATTERN.sub("", text).encode("utf-8")


def town_groups():
    rows = json.loads((PICKERS / "hwaseong_group_emd_picker.source.json").read_text(encoding="utf-8"))["listZoneEmd"]
    towns = [dict(row, code=row["zoneId"].split("_")[0], name=row["zoneNm"])
             for row in rows if row.get("rtryCd") == "41591"]
    assert len(towns) == 10 and len({row["code"] for row in towns}) == 10
    return towns


def parameters(town, direction, day, page):
    source = BeautifulSoup((PICKERS / "IC04_page.source.html").read_bytes(), "html.parser")
    values = {element["name"]: "" for element in source.select('form[name="frmSearch"] input[name]')}
    meta = json.loads((PICKERS / "meta_IC0401.source.json").read_text(encoding="utf-8"))["listIndiInfo"]
    values.update({key: value or "" for key, value in meta.items()})
    values.update(siteGb="P", searchDateGubun="3", searchFromDay=day,
                  searchToDay=day, searchFromDayDD=day.replace("-", ""),
                  searchODAreaGubun="3", searchODAreaGubun_2="3",
                  pgngYn="Y", pageIndex=str(page))
    selected = dict(Sd="41", Sgg="41590,41591,41593,41595,41597",
                    Emd=town["zoneId"].replace("_", ","))
    all_areas = dict(Sd="", Sgg="", Emd="AL")
    for prefix, selection in (("searchStgptZone", selected if direction == "outbound" else all_areas),
                              ("searchAlocZone", all_areas if direction == "outbound" else selected)):
        for suffix, value in selection.items():
            values[prefix + suffix] = value
    values.update(rdStgptSel="Y" if direction == "outbound" else "N",
                  rdAlocSel="N" if direction == "outbound" else "Y")
    return values


def filename(town, direction, day, page):
    relation = "to" if direction == "outbound" else "from"
    return f'od_{town["code"]}_{relation}_all_towns_page{page}_{day.replace("-", "")}.source.html'


def inspect_page(body, town, direction, day, page):
    text = body.decode("utf-8")
    soup = BeautifulSoup(text, "html.parser")
    if "조회된 조건에 데이터가 없습니다" in soup.get_text(" ", strip=True):
        return dict(status="NO_DATA_RESPONSE", rows=0, displayed_total=None,
                    expected_last_page=1)
    tables = pd.read_html(io.StringIO(text))
    if not tables or tables[0].shape[1] != 10:
        raise ValueError("OD table must have ten columns")
    table = tables[0]
    totals = table[table.iloc[:, 0].astype(str) == "합계"]
    if len(totals) != 1:
        raise ValueError("OD table must have one displayed total")
    total = int(str(totals.iloc[0, 7]).replace(",", ""))
    rows = table[table.iloc[:, 0].astype(str).str.startswith(day)]
    if rows.empty:
        raise ValueError("OD response does not contain requested date")
    if not all(str(value)[:10] == day for value in rows.iloc[:, 0]):
        raise ValueError("OD response date mismatch")
    fixed = (1, 2, 3) if direction == "outbound" else (4, 5, 6)
    for values in rows.itertuples(index=False, name=None):
        if values[fixed[0]] != "경기도" or values[fixed[1]] not in ("화성시", "화성시 만세구") or values[fixed[2]] != town["name"]:
            raise ValueError("OD response selected-town mismatch")
        int(str(values[7]).replace(",", ""))
    paging = soup.select_one(".tbl_paging")
    links = [int(value) for value in re.findall(r"paging\((\d+)\)", str(paging))]
    current = paging.select_one("li.on") if paging else None
    if current and current.get_text(strip=True).isdigit() and int(current.get_text(strip=True)) != page:
        raise ValueError("OD response page mismatch")
    return dict(status="OK", rows=len(rows), displayed_total=total,
                expected_last_page=max([page] + links))


def import_legacy(towns, day):
    records = read_jsonl(LEGACY / "requests.jsonl")
    imports = []
    for town in towns:
        for direction in ("outbound", "inbound"):
            relation = "to" if direction == "outbound" else "from"
            pattern = f'od_{town["code"]}_{relation}_all_towns_page*_{day.replace("-", "")}.source.html'
            for source in sorted(LEGACY.glob(pattern)):
                page = int(re.search(r"_page(\d+)_", source.name)[1])
                body = source.read_bytes()
                try:
                    info = inspect_page(body, town, direction, day, page)
                except (ValueError, UnicodeError, IndexError, KeyError):
                    continue
                if info["status"] != "OK":
                    continue
                source_requests = [public_source_record(record) for record in records
                                   if record.get("file") == source.name
                                   and record.get("http_status") == 200
                                   and record.get("sha256") == sha(body)]
                if not source_requests:
                    # An unidentified HTML file is not promoted to a verified cache.
                    continue
                destination = HERE / "raw" / source.name
                if destination.exists():
                    continue
                saved = sanitize(body)
                destination.write_bytes(saved)
                record = dict(retrieved_utc=now(), method="CACHE_IMPORT", url=URL,
                              parameters=parameters(town, direction, day, page),
                              selected_town=town["name"], direction=direction,
                              file=destination.relative_to(HERE).as_posix(),
                              http_status=200, bytes=len(saved), sha256=sha(saved),
                              source_kind="legacy_cache", source_file=source.relative_to(ROOT).as_posix(),
                              source_sha256=sha(body), source_requests=source_requests,
                              session_suffix_sanitized=(saved != body), **info)
                append_json(HERE / "cache_imports.jsonl", record)
                append_json(HERE / "requests.jsonl", record)
                imports.append(record)
    return imports


def invoke_builder(day):
    builder = HERE / "build_full.py"
    if not builder.exists():
        return dict(status="BUILDER_NOT_PRESENT")
    result = subprocess.run([sys.executable, "-B", str(builder), "--date", day],
                            cwd=ROOT, check=False)
    return dict(status="OK" if result.returncode == 0 else "FAILED", returncode=result.returncode)


def collect(args):
    day = date.fromisoformat(args.date).isoformat()
    (HERE / "raw").mkdir(parents=True, exist_ok=True)
    (HERE / "errors").mkdir(exist_ok=True)
    towns = town_groups()
    imports = import_legacy(towns, day)
    manifest = dict(started_utc=now(), date=day, directions=["outbound", "inbound"],
                    towns=towns, cache_imports_this_run=len(imports), network_requests_this_run=0,
                    stop_reason="offline_requested" if args.offline else None, query_groups=[])
    stopped = args.offline
    consecutive_errors = 0
    with requests.Session() as session:
        session.headers.update({"User-Agent": "Mozilla/5.0", "Referer": REFERER,
                                "X-Requested-With": "XMLHttpRequest"})
        for direction in ("outbound", "inbound"):
            for town in towns:
                group = dict(code=town["code"], name=town["name"], direction=direction,
                             expected_last_page=1, status="PENDING", pages=[])
                manifest["query_groups"].append(group)
                page = 1
                while page <= group["expected_last_page"]:
                    if page > args.max_pages:
                        group["status"] = "PAGE_LIMIT"
                        break
                    path = HERE / "raw" / filename(town, direction, day, page)
                    info = None
                    if path.exists():
                        try:
                            info = inspect_page(path.read_bytes(), town, direction, day, page)
                        except (ValueError, UnicodeError, IndexError, KeyError):
                            info = None
                    if info is None and stopped:
                        group["status"] = "INCOMPLETE_NETWORK_STOPPED"
                        break
                    if info is None:
                        values = parameters(town, direction, day, page)
                        record = dict(retrieved_utc=now(), method="POST", url=URL,
                                      parameters=values, selected_town=town["name"],
                                      direction=direction, page=page, source_kind="network")
                        server_error = False
                        try:
                            response = session.post(URL, data=values, timeout=(10, 25))
                            manifest["network_requests_this_run"] += 1
                            record.update(http_status=response.status_code,
                                          received_bytes=len(response.content),
                                          response_sha256=sha(response.content),
                                          content_type=response.headers.get("Content-Type", ""))
                            server_error = response.status_code >= 500
                            response.raise_for_status()
                            saved = sanitize(response.content)
                            info = inspect_page(saved, town, direction, day, page)
                            path.write_bytes(saved)
                            record.update(file=path.relative_to(HERE).as_posix(), bytes=len(saved),
                                          sha256=sha(saved), session_suffix_sanitized=(saved != response.content), **info)
                            consecutive_errors = 0
                        except requests.RequestException as error:
                            manifest["network_requests_this_run"] += int("http_status" not in record)
                            server_error = True
                            record.update(status="TRANSPORT_ERROR" if "http_status" not in record else "HTTP_ERROR",
                                          error_type=type(error).__name__)
                        except (ValueError, UnicodeError, IndexError, KeyError) as error:
                            record.update(status="INVALID_RESPONSE", error_type=type(error).__name__)
                            server_error = True
                        if info is None:
                            group["status"] = record["status"]
                            if "response" in locals() and response is not None and "http_status" in record:
                                try:
                                    diagnostic = sanitize(response.content)
                                    errorpath = HERE / "errors" / (path.stem + ".error.html")
                                    errorpath.write_bytes(diagnostic)
                                    record["diagnostic_file"] = errorpath.relative_to(HERE).as_posix()
                                except UnicodeError:
                                    pass
                            consecutive_errors = consecutive_errors + 1 if server_error else 0
                            if consecutive_errors >= 2:
                                stopped = True
                                manifest["stop_reason"] = "two_consecutive_transport_server_or_invalid_response_failures"
                        append_json(HERE / "requests.jsonl", record)
                        print(json.dumps({key: record[key] for key in ("selected_town", "direction", "page", "status", "http_status", "rows") if key in record}, ensure_ascii=True), flush=True)
                        atomic_json(HERE / "collection_manifest.json", manifest)
                        if info is None:
                            break
                        time.sleep(0.2)
                    group["pages"].append(dict(page=page, file=path.relative_to(HERE).as_posix(), **info))
                    group["expected_last_page"] = max(group["expected_last_page"], info["expected_last_page"])
                    if info["status"] == "NO_DATA_RESPONSE":
                        group["status"] = "NO_DATA_RESPONSE"
                        break
                    page += 1
                if group["status"] == "PENDING":
                    group["status"] = "ALL_DISCOVERED_PAGES_ACQUIRED_PENDING_TOTAL_VALIDATION"
                atomic_json(HERE / "collection_manifest.json", manifest)
    manifest["finished_utc"] = now()
    manifest["all_groups_have_discovered_pages"] = all(
        item["status"] == "ALL_DISCOVERED_PAGES_ACQUIRED_PENDING_TOTAL_VALIDATION"
        for item in manifest["query_groups"])
    atomic_json(HERE / "collection_manifest.json", manifest)
    if not args.no_build:
        manifest["build"] = invoke_builder(day)
        atomic_json(HERE / "collection_manifest.json", manifest)
    print(json.dumps({key: value for key, value in manifest.items() if key not in ("towns", "query_groups")}, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", default="2026-11-14")
    parser.add_argument("--offline", action="store_true", help="Import and inspect saved pages without network requests")
    parser.add_argument("--no-build", action="store_true")
    parser.add_argument("--max-pages", type=int, default=200)
    collect(parser.parse_args())
