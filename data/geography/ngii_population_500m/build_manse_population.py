"""Join official NGII 2024-10 population layers to the existing Manse-gu grids."""

import csv
import hashlib
import io
import json
import sys
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

import shapefile
from pyproj import CRS
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DATA = ROOT / "data"
MAP = ROOT / "vulnerability_map"
sys.path.insert(0, str(MAP))
from build import BOUNDARY, TO_METRES, grid_geometry, read_json

MONTH = "2024-10"
GRID_SIZE = 500
SOURCES = {
    "total": DATA / "원본_격자인구" / "(B100)국토통계_인구정보-총 인구 수(전체)-(격자) 500M_경기도 화성시_202410.zip",
    "age65_plus": DATA / "원본_격자인구" / "(B100)국토통계_인구정보-고령 인구 수(전체)-(격자) 500M_경기도 화성시_202410.zip",
}
CSV_NAME = "manse_gu_ngii_population_age65_500m_202410.csv"
GEOJSON_NAME = "manse_gu_ngii_population_age65_500m_202410.geojson"


@dataclass
class GridRecord:
    geometry: BaseGeometry
    label: str
    count: int | None
    status: str


def parse_count(label, value):
    if label == "N/A" and value == 0:
        return None, "suppressed"
    if label == "" and value is None:
        return None, "blank_in_source"
    number = Decimal(label)
    if number < 0 or number != number.to_integral_value() or number != value:
        raise ValueError(f"Invalid published population value: {label!r}, {value!r}")
    return int(number), "published"


def load_layer(path):
    with ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError(f"ZIP integrity check failed: {path.name}")
        crs = CRS.from_wkt(archive.read("vl_blk.prj").decode("ascii"))
        # The supplied WKT wraps the projected CRS in a zero datum transform.
        projected = crs.source_crs if crs.is_bound else crs
        epsg = CRS.from_epsg(5179)
        actual = {param.code: param.value for param in projected.coordinate_operation.params}
        expected = {param.code: param.value for param in epsg.coordinate_operation.params}
        if (projected.to_json_dict().get("id") != {"authority": "EPSG", "code": 5179}
                or actual != expected):
            raise ValueError(f"Unexpected coordinate system: {crs}")
        with shapefile.Reader(
            **{suffix: io.BytesIO(archive.read(f"vl_blk.{suffix}"))
               for suffix in ("shp", "shx", "dbf")},
            encoding="utf-8",
        ) as reader:
            layer = {}
            for item in reader.iterShapeRecords():
                attrs = item.record.as_dict()
                grid = attrs["gid"]
                geometry = shape(item.shape.__geo_interface__)
                x1, y1, x2, y2 = geometry.bounds
                if (grid in layer or not geometry.is_valid
                        or (x2 - x1, y2 - y1, geometry.area) != (500, 500, 250000)):
                    raise ValueError(f"Unexpected grid shape or duplicate in {path.name}: {grid}")
                label = attrs["lbl"].strip()
                count, status = parse_count(label, attrs["val"])
                layer[grid] = GridRecord(geometry, label, count, status)
    return layer


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def make_output(target, full_grid, total_layer, age_layer):
    grid_id = target["properties"]["grid_id"]
    original = full_grid[grid_id]
    total_record, age_record = total_layer.get(grid_id), age_layer.get(grid_id)
    for record in (total_record, age_record):
        if record and not original.equals(record.geometry):
            raise ValueError(f"SGIS and NGII geometries disagree for {grid_id}")
    total = total_record.count if total_record else None
    age = age_record.count if age_record else None
    if total is not None and age is not None and age > total:
        raise ValueError(f"Older population exceeds total at {grid_id}")
    age_share = round(100 * age / total, 6) if total and age is not None else None
    props = target["properties"]
    return {
        "grid_id": grid_id,
        "town": props["town"],
        "boundary_overlap_share": props["overlap_share"],
        "grid_size_m": GRID_SIZE,
        "ngii_population_month": MONTH,
        "ngii_population_total": total,
        "ngii_population_age65_plus": age,
        "ngii_age65_plus_share_pct": age_share,
        "ngii_total_status": total_record.status if total_record else "grid_not_in_source",
        "ngii_age65_plus_status": age_record.status if age_record else "grid_not_in_source",
        "ngii_total_source_label": total_record.label if total_record else None,
        "ngii_age65_plus_source_label": age_record.label if age_record else None,
        "sgis_population_total_2024": props["population"],
    }


def main():
    total_layer, age_layer = (load_layer(path) for path in SOURCES.values())
    if total_layer.keys() != age_layer.keys() or any(
        not record.geometry.equals(age_layer[grid].geometry)
        for grid, record in total_layer.items()
    ):
        raise ValueError("The two NGII population layers do not have identical grid geometry")

    existing_path = MAP / "output/cells.geojson"
    targets = read_json(existing_path)["features"]
    target_ids = {f["properties"]["grid_id"] for f in targets}
    if len(targets) != len(target_ids):
        raise ValueError("Duplicate grid in the existing Manse-gu map")
    boundary = shape(read_json(BOUNDARY)["features"][0]["geometry"])
    bounds = transform(TO_METRES.transform, boundary).bounds
    full_grid = {grid: geometry for grid, geometry in grid_geometry(bounds) if grid in target_ids}
    rows = [make_output(f, full_grid, total_layer, age_layer) for f in targets]

    with (HERE / CSV_NAME).open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    output_features = [
        {"type": "Feature", "geometry": feature["geometry"], "properties": row}
        for feature, row in zip(targets, rows, strict=True)
    ]
    (HERE / GEOJSON_NAME).write_text(
        json.dumps({"type": "FeatureCollection", "features": output_features},
                   ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    report = {
        "population_month": MONTH,
        "ngii_source_grid_crs": "EPSG:5179",
        "geojson_crs": "EPSG:4326",
        "grid_size_metres": GRID_SIZE,
        "district_boundary_date": "2026-10-01",
        "same_geometry_between_two_ngii_layers": len(total_layer),
        "target_grids": len(rows),
        "exact_geometry_matches_between_ngii_and_sgis": len(target_ids & total_layer.keys()),
        "ngii_total_statuses": Counter(row["ngii_total_status"] for row in rows),
        "ngii_age65_plus_statuses": Counter(row["ngii_age65_plus_status"] for row in rows),
        "grids_with_valid_age65_plus_share": sum(
            row["ngii_age65_plus_share_pct"] is not None for row in rows
        ),
        "grids_with_both_sgis_and_ngii_total_published": sum(
            row["sgis_population_total_2024"] is not None
            and row["ngii_population_total"] is not None for row in rows
        ),
        "source_sha256": {path.name: digest(path) for path in SOURCES.values()},
        "existing_mansegu_map_sha256": digest(existing_path),
        "output_sha256": {filename: digest(HERE / filename)
                          for filename in (CSV_NAME, GEOJSON_NAME)},
    }
    (HERE / "verification.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
