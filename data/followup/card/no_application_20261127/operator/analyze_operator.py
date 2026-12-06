"""Offline verification and extraction; no network or private passenger data."""
import csv
import datetime as dt
import hashlib
import html
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parent
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

def read(key):
    return (ROOT / "raw" / (key + ".response.bin")).read_text(encoding="utf-8")

def text(value):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()

def write_csv(name, rows, fields):
    with (ROOT / name).open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

def main():
    manifest = json.loads((ROOT / "fetch_manifest.json").read_text(encoding="utf-8"))
    checks = []
    for source in manifest["sources"]:
        if source.get("body_file"):
            raw = (ROOT / source["body_file"]).read_bytes()
            assert len(raw) == source["bytes"]
            assert hashlib.sha256(raw).hexdigest() == source["sha256"]
            checks.append(source["id"])
    guide = read("hu_route_guide")
    table_rows = re.findall(r"<tr\b[^>]*>.*?</tr>", guide, re.S | re.I)
    header = [text(x) for x in re.findall(r"<th\b[^>]*>(.*?)</th>", guide, re.S | re.I)]
    selected = []
    for row in table_rows:
        cells = [text(x) for x in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S | re.I)]
        if "H404" in cells or "H404-1" in cells:
            route_ids = re.findall(r"routeId=(\d+)", row)
            selected.append({"cells": cells, "GBIS_route_ids": route_ids})
    target = next(x for x in selected if "H404" in x["cells"])
    assert "400-4" in target["cells"] and target["GBIS_route_ids"] == ["233000378"]
    alias = [{"current_route": "H404", "former_route_as_published": "400-4", "published_transition_date": "2022-04-01",
              "origin_as_published": target["cells"][3], "destination_as_published": target["cells"][4],
              "GBIS_route_id": "233000378", "settlement_route_id": "", "source": "https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp",
              "limitation": "Former route label and GBIS correspondence only; no settlement-key or target-day card-record correspondence proven"}]
    write_csv("h404_official_route_alias.csv", alias, list(alias[0]))

    catalogue = json.loads(read("hu_public_bus_schema"))
    assert catalogue["api_id"] == "002" and len(catalogue["columns"]) == 20
    docs = read("hu_api_docs")
    sample_generated = "? 123" in docs and "sampleItem" in docs and "예시값" in docs
    assert sample_generated
    usage = text(read("hu_usage_guide"))
    assert "직접 호출 URL은 제공하지 않으며" in usage
    no_key_record = next(x for x in manifest["sources"] if x["id"] == "hu_public_bus_getlist_no_key")
    no_key_response = json.loads((ROOT / no_key_record["body_file"]).read_text(encoding="utf-8"))
    public_board = read("hu_proactive_board")
    board_transport_rows = [text(row) for row in re.findall(r"<tr\b[^>]*>.*?</tr>", public_board, re.S | re.I) if any(word in text(row) for word in ("버스", "교통", "수송", "이용객"))]

    city_path = ROOT / "raw/hwaseong_november_bus_attachment.response.bin"
    city_rows = []
    sheet_stats = []
    with zipfile.ZipFile(city_path) as archive:
        assert archive.testzip() is None
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ["".join(si.itertext()) for si in ET.fromstring(archive.read("xl/sharedStrings.xml")).findall("s:si", NS)]
        for member in archive.namelist():
            if not re.fullmatch(r"xl/worksheets/sheet\d+\.xml", member):
                continue
            rows = ET.fromstring(archive.read(member)).findall("s:sheetData/s:row", NS)
            sheet_stats.append({"member": member, "row_elements": len(rows)})
            for row in rows:
                cells = {}
                for cell in row.findall("s:c", NS):
                    value = cell.find("s:v", NS)
                    content = value.text if value is not None and value.text else ""
                    if cell.attrib.get("t") == "s":
                        content = strings[int(content)]
                    elif cell.attrib.get("t") == "inlineStr":
                        content = "".join(cell.find("s:is", NS).itertext())
                    cells[cell.attrib["r"]] = content
                if any(re.fullmatch(r"H404(?:번)?", value.strip()) for value in cells.values()):
                    city_rows.append({"sheet_member": member, "excel_row": row.attrib.get("r"), "cells": cells})
    assert city_rows

    result = {
        "verified_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "scope": "Public normal GET only, no application/contact/login; old monthly ridership CSV not redownloaded",
        "fetched_records": len(manifest["sources"]), "raw_bodies_hash_verified": len(checks), "verified_body_ids": checks,
        "route_guide_table_headers": header, "route_guide_h404_rows": selected, "route_alias_output": "h404_official_route_alias.csv",
        "route_alias_limit": "Operator-published former label 400-4 supports further search, but does not prove every historical 400-4 record equals current H404 or provide a settlement key",
        "new_public_bus_catalogue": {"api_id": catalogue["api_id"], "published_row_count": catalogue["row_count"], "updated_at": catalogue["updated_at"], "columns": catalogue["columns"],
                                     "unit": "route-year with month-level ridership fields", "actual_rows_acquired": False,
                                     "public_sample_is_synthetic": sample_generated, "sample_generation": "Browser JavaScript assigns integer 123, numeric 12.34 or text 예시값; not observations",
                                     "service_key_required_by_public_docs": True},
        "documented_API_without_key": {"http_status": no_key_record["http_status"], "response": no_key_response, "application_or_authentication_attempted": False},
        "proactive_disclosure_first_page_transport_rows": board_transport_rows,
        "proactive_disclosure_limit": "Only the fetched first-page inventory and one failed search request were checked; not a proof of complete site-wide absence",
        "city_attachment": {"format": "xlsx ZIP verified", "sheets": sheet_stats, "H404_rows": city_rows, "meaning": "November 2026 published route/service reference; not passenger records"},
        "actual_H404_paired_boarding_alighting_records_acquired": 0,
        "new_actual_H404_demand_or_OD_rows_acquired": 0,
        "meaning_of_zero": "not acquired in these sources; not zero demand and not a claim that such data do not exist",
        "settlement_operator_and_route_keys": "not confirmed by these public sources",
        "existing_2025_monthly_ridership_csv_redownloaded": False,
        "application_submitted": False,
    }
    (ROOT / "evidence.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"verified_bodies": len(checks), "route_alias": alias, "new_bus_catalogue_rows_metadata": catalogue["row_count"], "city_H404_rows": city_rows, "actual_passenger_records": 0}, ensure_ascii=True))

if __name__ == "__main__":
    main()
