"""Independently audit the downloaded public records; makes no network requests."""
import csv
import hashlib
import io
import json
import zipfile
from collections import Counter
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
BOUNDARY = HERE.parents[1] / "geography/manse_gu_boundary_2026-10-01.geojson"


def fingerprint(row):
    return json.dumps(row, sort_keys=True, ensure_ascii=False)


def main():
    metadata = json.loads((HERE / "cctv/gg_api_acquisition.json").read_bytes())
    rows = []
    source_by_id = {}
    for page in metadata["pages"]:
        path = HERE / "cctv" / page["file"]
        raw = path.read_bytes()
        assert hashlib.sha256(raw).hexdigest() == page["sha256"], path
        payload = json.loads(raw)["CCTV"]
        assert payload[0]["head"][0]["list_total_count"] == metadata["reported_total"]
        records = payload[1]["row"]
        assert len(records) == page["rows"]
        for index, record in enumerate(records, 1):
            source_by_id[f"gg_cctv_p{page['page']:03d}_r{index:04d}"] = record
        rows.extend(records)
    assert len(rows) == metadata["reported_total"] == metadata["downloaded_rows"]
    assert len({p["page"] for p in metadata["pages"]}) == len(metadata["pages"])
    boundary_bytes = BOUNDARY.read_bytes()
    boundary = unary_union([shape(f["geometry"]) for f in json.loads(boundary_bytes)["features"]])
    assert boundary.is_valid and not boundary.is_empty
    latest_date = max(r["DATA_STD_DE"] for r in rows)
    latest = [r for r in rows if r["DATA_STD_DE"] == latest_date]
    valid, invalid, district = [], [], []
    for row in latest:
        try:
            lon, lat = float(row["REFINE_WGS84_LOGT"]), float(row["REFINE_WGS84_LAT"])
            usable = 124 < lon < 132 and 33 < lat < 39
        except (TypeError, ValueError):
            usable = False
        if not usable:
            invalid.append(row)
            continue
        valid.append(row)
        if boundary.covers(Point(lon, lat)):
            district.append(row)
    with (HERE / "cctv/manse_gu_security_cctv_20260201.csv").open(encoding="utf-8-sig", newline="") as handle:
        delivered = list(csv.DictReader(handle))
    assert len(delivered) == len(district)
    assert len({r["source_row_id"] for r in delivered}) == len(delivered)
    exported_ids = set()
    for record in delivered:
        original = source_by_id[record["source_row_id"]]
        assert original["DATA_STD_DE"] == latest_date
        assert boundary.covers(Point(original["REFINE_WGS84_LOGT"], original["REFINE_WGS84_LAT"]))
        for key, value in original.items():
            assert record[key] == ("" if value is None else str(value)), (record["source_row_id"], key)
        exported_ids.add(record["source_row_id"])
    layer = json.loads((HERE / "cctv/manse_gu_security_cctv_20260201.geojson").read_bytes())
    assert len(layer["features"]) == len(district)
    assert {f["id"] for f in layer["features"]} == exported_ids
    for feature in layer["features"]:
        original = source_by_id[feature["id"]]
        assert feature["geometry"]["coordinates"] == [original["REFINE_WGS84_LOGT"], original["REFINE_WGS84_LAT"]]
        assert all(feature["properties"][key] == value for key, value in original.items())
    groups = json.loads((HERE / "cctv/manse_gu_security_cctv_20260201_coordinate_groups.geojson").read_bytes())["features"]
    assert len(groups) == len({(r["REFINE_WGS84_LOGT"], r["REFINE_WGS84_LAT"]) for r in district})
    assert sum(f["properties"]["published_rows"] for f in groups) == len(district)
    zip_path = HERE / "signals/hwaseong_gis_20230810.source.zip"
    with zipfile.ZipFile(zip_path) as archive:
        assert archive.testzip() is None
        members = [Path(n).name for n in archive.namelist()]
        missing_signal_tables = [table for table in ["RDL_TRSN_PS", "RDL_TRSS_PS", "RDT_TRSN_ET"]
                                 if not any(n.startswith(table + "_") and n.endswith(".csv") for n in members)]
    road_path = HERE / "review/road_signal_csv.source"
    road_rows = list(csv.DictReader(io.StringIO(road_path.read_bytes().decode("cp949"))))
    report = {
        "offline_audit_passed": True,
        "cctv_pages_hashed_and_parsed": len(metadata["pages"]),
        "cctv_raw_rows": len(rows),
        "cctv_source_date_counts": dict(Counter(r["DATA_STD_DE"] for r in rows)),
        "selected_source_date": latest_date,
        "selected_rows": len(latest),
        "selected_with_valid_coordinates": len(valid),
        "selected_without_valid_coordinates": len(invalid),
        "district_boundary_sha256": hashlib.sha256(boundary_bytes).hexdigest(),
        "district_spatial_rows": len(district),
        "district_unique_coordinate_pairs": len({(r["REFINE_WGS84_LOGT"], r["REFINE_WGS84_LAT"]) for r in district}),
        "district_purpose_counts": dict(Counter(r["INSTL_PUPRS_DIV_NM"] for r in district)),
        "district_distinct_exposed_attribute_rows": len({fingerprint(r) for r in district}),
        "delivered_csv_rows_matched_to_raw_source": len(delivered),
        "delivered_geojson_features_matched_to_raw_source": len(layer["features"]),
        "coordinate_group_rows_reconciled": True,
        "camera_count_caution": "No stable camera ID is exposed. Identical attribute rows and rounded coordinates do not establish physical camera or installation-site identities.",
        "official_gis_zip_crc_passed": True,
        "official_gis_zip_sha256": hashlib.sha256(zip_path.read_bytes()).hexdigest(),
        "signal_tables_absent_from_actual_zip": missing_signal_tables,
        "province_road_signal_rows": len(road_rows),
        "province_road_signal_columns": list(road_rows[0]),
        "province_road_signal_scope": "Gyeonggi source only; no confirmed Manse-gu subset",
    }
    (HERE / "independent_verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
