"""Verify that ID-filtered exports retain original records without join inflation."""
import csv
import hashlib
import json
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
BASE = HERE.parent


def load(path, encoding="utf-8-sig"):
    with path.open(encoding=encoding, newline="") as handle:
        return list(csv.DictReader(handle))


def main():
    raw_cctv = load(BASE / "cctv/hwaseong_gis_cctv_20230814.source.csv", "cp949")
    crosswalk = load(HERE / "cctv/manse_legal_area_id_crosswalk.csv")
    legal_ids = {r["legal_area_code_2024"] for r in crosswalk}
    selected = load(HERE / "cctv/manse_gu_gis_cctv_20230814_by_legal_area_id.csv")
    management_id = "관리번호"
    legal_id = "법정읍면동리"
    original = {r[management_id]: r for r in raw_cctv}
    assert len(original) == len(raw_cctv)
    assert {r[management_id] for r in selected} == {r[management_id] for r in raw_cctv if r[legal_id] in legal_ids}
    assert len({r[management_id] for r in selected}) == len(selected)
    for row in selected:
        assert all(row[k] == v for k, v in original[row[management_id]].items())
    boundary = unary_union([shape(f["geometry"]) for f in json.loads((ROOT / "data/geography/manse_gu_boundary_2026-10-01.geojson").read_bytes())["features"]])
    agreed = load(HERE / "cctv/manse_gu_gis_cctv_20230814_id_and_boundary_agree.csv")
    expected = {r[management_id] for r in selected if boundary.covers(Point(float(r["경도(degree)"]), float(r["위도(degree)"])))}
    assert {r[management_id] for r in agreed} == expected
    raw_signals = load(BASE / "review/road_signal_csv.source", "cp949")
    signal_audits = []
    for path in sorted((HERE / "signals").glob("*.csv")):
        rows = load(path)
        if not rows or "signal_source_row" not in rows[0]:
            continue
        ordinals = [int(r["signal_source_row"]) for r in rows]
        assert len(set(ordinals)) == len(ordinals), path
        for row in rows:
            raw = raw_signals[int(row["signal_source_row"]) - 1]
            assert all(row[k] == v for k, v in raw.items()), path
            assert int(row["route_id_normalized"]) == int(raw["노선번호"])
            assert int(row["segment_id_normalized"]) == int(raw["구간번호"])
        signal_audits.append({"file": path.name, "rows": len(rows), "source_fields_retained": True, "join_inflation": False, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    assert signal_audits
    report = {"cctv_original_rows": len(raw_cctv), "cctv_selected_by_official_legal_id": len(selected), "cctv_source_fields_retained": True, "cctv_unique_management_ids": len(selected), "cctv_legal_id_and_boundary_agree": len(agreed), "signals_original_rows": len(raw_signals), "signal_exports": signal_audits}
    (HERE / "independent_verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
