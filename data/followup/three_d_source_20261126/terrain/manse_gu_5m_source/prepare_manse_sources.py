"""Validate the 2024 NGII continuous topographic sources and extract Manse-gu."""

import hashlib
import json
import os
import zipfile
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
from scipy.spatial import cKDTree
from shapely.geometry import Point, box, shape
from shapely.ops import unary_union


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[3]
BOUNDARY = DATA / "geography" / "manse_gu_boundary_2026-10-01.geojson"
LAYERS = {
    "contours": ("N3L_F0010000", "CONT"),
    "spot_heights": ("N3P_F0020000", "NUME"),
}
OUTPUT = HERE / "manse_gu_elevation_sources_2024.gpkg"
BUFFER_METRES = 1000
SUPPORT_SAMPLE_SPACING = 250


def sha256(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def main():
    boundary_json = json.loads(BOUNDARY.read_bytes())
    boundary = gpd.GeoSeries(
        [unary_union([shape(f["geometry"]) for f in boundary_json["features"]])], crs=4326
    ).to_crs(5186).iloc[0]
    if boundary.is_empty or not boundary.is_valid:
        raise ValueError("Invalid Manse-gu boundary")
    buffered = boundary.buffer(BUFFER_METRES)
    report = {
        "checked_on": date.today().isoformat(),
        "source": "NGII continuous topographic map, Hwaseong-si, 2024 selected in download interface",
        "source_year_selected": 2024,
        "boundary_source": str(BOUNDARY.relative_to(DATA)),
        "boundary_sha256": sha256(BOUNDARY),
        "selection": "valid source geometry intersects the district boundary buffered by 1000 metres",
        "buffer_metres": BUFFER_METRES,
        "output_crs": "EPSG:5186",
        "boundary_bounds_epsg5186": list(boundary.bounds),
        "buffer_bounds_epsg5186": list(buffered.bounds),
        "boundary_area_km2": boundary.area / 1e6,
        "vertical_datum": "not stated in supplied source PRJ; elevation attributes are preserved in metres",
        "sources": {},
        "output": OUTPUT.name,
    }
    layers = {}
    for name, (layer, height_field) in LAYERS.items():
        matches = sorted((DATA / "원본_지형_수치지도").glob(f"(B021)*_{layer}.zip"))
        if len(matches) != 1:
            raise ValueError(f"Expected one continuous topographic archive for {layer}, found {len(matches)}")
        archive = matches[0]
        with zipfile.ZipFile(archive) as stream:
            bad_member = stream.testzip()
            if bad_member:
                raise ValueError(f"Corrupt archive member: {archive.name}/{bad_member}")
            members = [{"name": member.filename, "bytes": member.file_size} for member in stream.infolist()]
        uri = f"/vsizip/{archive.resolve().as_posix()}/{layer}.shp"
        frame = pyogrio.read_dataframe(uri)
        if frame.crs.to_epsg() != 5179:
            raise ValueError(f"Unexpected source CRS for {layer}: {frame.crs}")
        source_fields = list(frame.drop(columns="geometry").columns)
        height = pd.to_numeric(frame[height_field], errors="coerce")
        missing_geometry = frame.geometry.isna()
        empty_geometry = frame.geometry.is_empty
        invalid_geometry = ~frame.geometry.is_valid & ~missing_geometry & ~empty_geometry
        invalid_height = ~np.isfinite(height)
        rejected = missing_geometry | empty_geometry | invalid_geometry | invalid_height
        selected = frame.loc[~rejected].copy().to_crs(5186)
        source_bounds = list(frame.total_bounds)
        source_rectangle = gpd.GeoSeries([box(*source_bounds)], crs=frame.crs).to_crs(5186).iloc[0]
        selected = selected.loc[selected.geometry.intersects(buffered)].copy()
        if selected.empty:
            raise ValueError(f"No usable source geometries selected in {layer}")
        selected["elevation_m"] = pd.to_numeric(selected[height_field])
        selected["source_layer"] = layer
        selected["source_year_selected"] = 2024
        if selected["UFID"].isna().any() or selected["UFID"].duplicated().any():
            raise ValueError(f"Missing or duplicate source IDs selected in {layer}")
        layers[name] = selected
        report["sources"][name] = {
            "archive": archive.name,
            "archive_bytes": archive.stat().st_size,
            "archive_sha256": sha256(archive),
            "zip_crc_passed": True,
            "members": members,
            "source_layer": layer,
            "source_crs": frame.crs.to_string(),
            "source_count": len(frame),
            "source_fields": source_fields,
            "height_field": height_field,
            "source_bounds_epsg5179": source_bounds,
            "boundary_fraction_within_source_bbox": boundary.intersection(source_rectangle).area / boundary.area,
            "missing_geometry_count": int(missing_geometry.sum()),
            "empty_geometry_count": int(empty_geometry.sum()),
            "invalid_geometry_count": int(invalid_geometry.sum()),
            "invalid_height_count": int(invalid_height.sum()),
            "rejected_count_union": int(rejected.sum()),
            "selected_count": len(selected),
            "selected_height_min": float(selected["elevation_m"].min()),
            "selected_height_max": float(selected["elevation_m"].max()),
            "selected_intersects_district_count": int(selected.geometry.intersects(boundary).sum()),
        }
        print(f"{name}: source={len(frame)}, selected={len(selected)}, rejected={int(rejected.sum())}", flush=True)

    spots = layers["spot_heights"]
    tree = cKDTree(np.column_stack((spots.geometry.x, spots.geometry.y)))
    components = list(boundary.geoms) if hasattr(boundary, "geoms") else [boundary]
    components.sort(key=lambda polygon: polygon.area, reverse=True)
    support = []
    for index, polygon in enumerate(components, start=1):
        west, south, east, north = polygon.bounds
        xs = np.arange(west + SUPPORT_SAMPLE_SPACING / 2, east, SUPPORT_SAMPLE_SPACING)
        ys = np.arange(south + SUPPORT_SAMPLE_SPACING / 2, north, SUPPORT_SAMPLE_SPACING)
        samples = [(x, y) for y in ys for x in xs if polygon.covers(Point(x, y))]
        representative = polygon.representative_point()
        samples.append((representative.x, representative.y))
        distances, _ = tree.query(samples)
        support.append({
            "component": index,
            "area_km2": polygon.area / 1e6,
            "bounds_epsg5186": list(polygon.bounds),
            "spot_height_count_inside_component": int(spots.geometry.intersects(polygon).sum()),
            "contour_count_intersecting_component": int(layers["contours"].geometry.intersects(polygon).sum()),
            "support_sample_count": len(samples),
            "nearest_spot_distance_p95_m": float(np.percentile(distances, 95)),
            "nearest_spot_distance_max_m": float(np.max(distances)),
        })
    report["spot_support"] = {
        "sample_grid_spacing_m": SUPPORT_SAMPLE_SPACING,
        "additional_sample": "one representative interior point for each boundary polygon component",
        "components": support,
        "limits": "Distances measure proximity to observed spot heights at sampled interior locations; map-frame or bbox extent does not establish elevation support or interpolation accuracy.",
    }
    with TemporaryDirectory(prefix="manse_sources_", dir=HERE) as temporary:
        staged = Path(temporary) / OUTPUT.name
        for name, frame in layers.items():
            pyogrio.write_dataframe(frame, staged, layer=name, driver="GPKG", append=False)
            reopened = pyogrio.read_dataframe(staged, layer=name)
            columns = ["UFID", "elevation_m", "source_layer", "source_year_selected"]
            if not frame[columns].reset_index(drop=True).equals(reopened[columns]):
                raise ValueError(f"Export verification failed for {name}")
        os.replace(staged, OUTPUT)
    report["output_sha256"] = sha256(OUTPUT)
    (HERE / "sources_validation.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Saved {OUTPUT} and sources_validation.json", flush=True)


if __name__ == "__main__":
    main()
