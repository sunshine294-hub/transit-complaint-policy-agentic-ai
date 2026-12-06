"""Verify actual NGII map-frame coverage around the two Bio Valley stations."""

import argparse
import json
from datetime import date
from xml.etree import ElementTree

import pyogrio
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform, unary_union

from prepare_topographic_sources import HERE, SUPPORTED_SHEETS, source_archives


STATIONS = {
    "60023": ("233000297", 126.7652333, 37.1724500),
    "60022": ("233000295", 126.7653333, 37.1726500),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-only", action="store_true", help="Print results without replacing the coverage JSON")
    args = parser.parse_args()
    project = Transformer.from_crs(4326, 5179, always_xy=True).transform
    to_wgs84 = Transformer.from_crs(5179, 4326, always_xy=True).transform
    map_frames = []
    geometries = []
    for archive in source_archives():
        metadata = {child.tag: child.text for child in ElementTree.parse(archive.with_suffix(".xml")).getroot()}
        sheet = metadata["도엽번호"]
        if sheet not in SUPPORTED_SHEETS or sheet not in archive.name:
            raise ValueError(f"Unexpected source sheet: {archive.name}")
        uri = f"/vsizip/{archive.resolve().as_posix()}/N3A_H0010000.shp"
        frames = pyogrio.read_dataframe(uri)
        if frames.crs.to_epsg() != 5186 or len(frames) != 1:
            raise ValueError(f"Expected one EPSG:5186 map frame in {sheet}")
        if frames.geometry.is_empty.any() or (~frames.geometry.is_valid).any():
            raise ValueError(f"Invalid map frame in {sheet}")
        if frames["도엽코드"].astype(str).tolist() != [sheet]:
            raise ValueError(f"Map-frame code does not match XML for {sheet}")
        geometries.extend(frames.to_crs(5179).geometry)
        map_frames.append({
            "sheet_id": sheet,
            "name": metadata["도엽명"],
            "features": len(frames),
            "bounds_epsg5186": frames.total_bounds.tolist(),
            "source_zip": archive.name,
        })
    union = unary_union(geometries)
    candidates = json.loads((HERE / "derived_ngii_5000_sheet_candidates.geojson").read_bytes())["features"]
    candidate_frames = {
        feature["properties"]["sheet_5000"]: transform(project, shape(feature["geometry"]))
        for feature in candidates
    }
    loaded = {item["sheet_id"] for item in map_frames}
    stations = {}
    missing_sheet_candidates = set()
    for stop, (station_id, longitude, latitude) in STATIONS.items():
        center = Point(*project(longitude, latitude))
        item = {
            "gbis_station_id": station_id,
            "longitude": longitude,
            "latitude": latitude,
            "point_inside_frames": union.covers(center),
            "distance_to_frame_union_boundary_m": center.distance(union.boundary),
        }
        for radius in (500, 1000):
            circle = center.buffer(radius, quad_segs=128)
            uncovered = circle.difference(union)
            coverage = {
                "coverage_fraction": 1 - uncovered.area / circle.area,
                "uncovered_area_km2": uncovered.area / 1e6,
                "uncovered_bounds_wgs84": None if uncovered.is_empty else list(transform(to_wgs84, uncovered).bounds),
            }
            item[f"radius_{radius}m"] = coverage
            if radius == 1000:
                for code, frame in candidate_frames.items():
                    if code not in loaded and frame.intersection(uncovered).area > 1:
                        missing_sheet_candidates.add(code)
        stations[stop] = item
    report = {
        "verified_on": date.today().isoformat(),
        "source_layer": "N3A_H0010000.shp",
        "source_layer_crs": "EPSG:5186",
        "area_distance_crs": "EPSG:5179",
        "coverage_method": "Union of actual source map-frame polygons intersected with station buffers using 128 segments per quadrant",
        "map_frames": map_frames,
        "stations": stations,
        "both_stations_1000m_fully_covered": all(s["radius_1000m"]["uncovered_area_km2"] < 1e-6 for s in stations.values()),
        "additional_sheets_for_1000m_circle_candidates": sorted(missing_sheet_candidates),
        "additional_sheet_availability_confirmed": False,
        "limits": "Map-frame coverage establishes extent. Interpolation support and elevation accuracy require separate verification.",
    }
    text = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if not args.verify_only:
        (HERE / "bio_valley_sheet_coverage.json").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
