"""Validate downloaded NGII V2 sheets and collect elevation layers for DEM work."""

import hashlib
import json
import os
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

import geopandas as gpd
import pandas as pd
import pyogrio


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[3]
SUPPORTED_SHEETS = ("37616021", "37616022", "37616031", "37616032")
REQUIRED_SHEETS = {"37616021", "37616031"}
LAYERS = {
    "contours": ("N3L_F0010000", "등고수치"),
    "spot_heights": ("N3P_F0020000", "수치"),
}


def source_archives():
    """Require the original pair and include each downloaded eastern neighbour."""
    archives = []
    missing = []
    for sheet in SUPPORTED_SHEETS:
        matches = sorted(DATA.glob(f"*{sheet}*2025*.zip"))
        if len(matches) > 1:
            raise ValueError(f"Multiple source archives for {sheet}: {[p.name for p in matches]}")
        if not matches and sheet in REQUIRED_SHEETS:
            missing.append(sheet)
        archives.extend(matches)
    if missing:
        raise ValueError(f"Missing required source sheets: {', '.join(missing)}")
    return archives


def main():
    sources = []
    collected = {name: [] for name in LAYERS}
    source_files = source_archives()
    for archive in source_files:
        with zipfile.ZipFile(archive) as stream:
            if stream.testzip() is not None:
                raise ValueError(f"Corrupt archive {archive.name}")
        metadata = ElementTree.parse(archive.with_suffix(".xml")).getroot()
        meta = {child.tag: child.text for child in metadata}
        sheet = meta["도엽번호"]
        if sheet not in SUPPORTED_SHEETS or sheet not in archive.name:
            raise ValueError(f"Unexpected sheet metadata in {archive.name}: {sheet}")
        if meta["제작년도"] != "2025" or meta["축척코드"] != "1:5,000":
            raise ValueError(f"Expected a 2025 1:5,000 source for {sheet}")
        with archive.open("rb") as handle:
            archive_hash = hashlib.file_digest(handle, "sha256").hexdigest()
        item = {
            "zip_relative_to_data": archive.name,
            "sha256": archive_hash,
            "zip_crc_passed": True,
            "sheet": sheet,
            "sheet_name": meta["도엽명"],
            "scale": meta["축척코드"],
            "survey_year": meta["조사년도"],
            "production_year": meta["제작년도"],
            "notice_number": meta["고시번호"],
            "notice_date": meta["고시일자"],
            "layers": {},
        }
        for name, (layer, height_field) in LAYERS.items():
            uri = f"/vsizip/{archive.resolve().as_posix()}/{layer}.shp"
            frame = pyogrio.read_dataframe(uri)
            height = pd.to_numeric(frame[height_field], errors="coerce")
            if height.isna().any() or (~frame.geometry.is_valid).any() or frame.geometry.is_empty.any():
                raise ValueError(f"Invalid geometry or height in {sheet}/{layer}")
            if frame.crs.to_epsg() != 5186:
                raise ValueError(f"Unexpected CRS in {sheet}/{layer}")
            item["layers"][name] = {
                "source_layer": layer,
                "count": len(frame),
                "crs": frame.crs.to_string(),
                "source_fields": list(frame.drop(columns="geometry").columns),
                "height_field": height_field,
                "height_min": float(height.min()),
                "height_max": float(height.max()),
                "invalid_or_empty_geometries": 0,
                "missing_height_values": 0,
            }
            frame["source_sheet"] = sheet
            frame["elevation_m"] = height
            collected[name].append(frame)
        sources.append(item)

    destination = HERE / "bio_valley_2025_elevation_sources.gpkg"
    totals = {}
    by_sheet = {}
    expected_sheets = sorted(item["sheet"] for item in sources)
    with TemporaryDirectory(prefix="ngii_sources_", dir=HERE) as temporary:
        staged = Path(temporary) / destination.name
        for name, parts in collected.items():
            merged = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), crs=parts[0].crs)
            if merged["UFID"].duplicated().any():
                raise ValueError(f"Duplicate source feature ID in {name}")
            pyogrio.write_dataframe(merged, staged, layer=name, driver="GPKG", append=False)
            reopened = pyogrio.read_dataframe(staged, layer=name)
            columns = ["UFID", "source_sheet", "elevation_m"]
            if not merged[columns].equals(reopened[columns]):
                raise ValueError(f"Export validation failed in {name}")
            actual_sheets = sorted(reopened["source_sheet"].unique().tolist())
            if actual_sheets != expected_sheets:
                raise ValueError(f"Wrong source_sheet values in {name}: {actual_sheets}")
            totals[name] = len(merged)
            by_sheet[name] = {
                sheet: int((reopened["source_sheet"] == sheet).sum()) for sheet in expected_sheets
            }
        os.replace(staged, destination)

    report = {
        "checked_on": "2026-11-26",
        "source": "NGII topographic map V2.0 downloaded by user",
        "sources": sources,
        "output": destination.name,
        "output_crs": "EPSG:5186",
        "output_counts": totals,
        "source_sheet_ids": expected_sheets,
        "output_counts_by_source_sheet": by_sheet,
        "elevation_attribute_units": "metres",
        "vertical_datum": "not stated in supplied XML or PRJ",
        "coverage": "selected Bio Valley sheets; see verify_topographic_coverage.py for station-radius coverage",
        "dem_created": False,
    }
    (HERE / "elevation_sources_validation.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
