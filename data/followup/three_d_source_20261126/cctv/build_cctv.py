"""Extract the Manse-gu points from Hwaseong's public traffic CCTV list."""

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import unary_union


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
SOURCE = HERE / "hwaseong_its_cctv.source.json"
BOUNDARY = DATA / "geography" / "manse_gu_boundary_2026-10-01.geojson"
SOURCE_URL = "https://its.hscity.go.kr/v1/hsits/cctvs"
SITE_POINTS = {
    "60022": (126.7653333, 37.1726500),
    "60023": (126.7652333, 37.1724500),
}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    source_bytes = SOURCE.read_bytes()
    source = json.loads(source_bytes)
    boundary_bytes = BOUNDARY.read_bytes()
    boundary = unary_union([shape(f["geometry"]) for f in json.loads(boundary_bytes)["features"]])
    if boundary.is_empty or not boundary.is_valid:
        raise ValueError("Invalid district boundary")
    if not source or len({row["cctvId"] for row in source}) != len(source):
        raise ValueError("CCTV IDs must be present and unique")

    columns = {
        "cctv_id": "cctvId",
        "facility_id": "facId",
        "location": "facLocation",
        "cctv_kind_code": "cctvKind",
        "source_division_id": "divisionId",
    }
    rows = []
    for record in source:
        lon, lat = float(record["gisPosx"]), float(record["gisPosy"])
        if not (125 < lon < 129 and 35 < lat < 39):
            raise ValueError(f"Unexpected coordinates for {record['cctvId']}")
        if boundary.covers(Point(lon, lat)):
            row = {name: record[key] for name, key in columns.items()}
            rows.append({**row, "longitude": lon, "latitude": lat})
    if not rows:
        raise ValueError("No points within the district boundary")

    with (HERE / "manse_gu_its_cctv.csv").open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=[*columns, "longitude", "latitude"])
        writer.writeheader()
        writer.writerows(rows)

    features = []
    for row in rows:
        properties = {name: row[name] for name in columns}
        geometry = {"type": "Point", "coordinates": [row["longitude"], row["latitude"]]}
        features.append({"type": "Feature", "id": row["cctv_id"], "geometry": geometry, "properties": properties})
    write_json(HERE / "manse_gu_its_cctv.geojson", {"type": "FeatureCollection", "features": features})

    project = Transformer.from_crs("EPSG:4326", "EPSG:5179", always_xy=True).transform
    points = [Point(*project(r["longitude"], r["latitude"])) for r in rows]
    sites = {}
    for site_id, coordinates in SITE_POINTS.items():
        center = Point(*project(*coordinates))
        distances = [point.distance(center) for point in points]
        sites[site_id] = {
            "within_500m": sum(distance <= 500 for distance in distances),
            "nearest_metres": round(min(distances), 1),
        }

    write_json(HERE / "validation.json", {
        "source_url": SOURCE_URL,
        "downloaded_on": "2026-11-26",
        "source_updated_on": None,
        "source_bytes": len(source_bytes),
        "source_sha256": hashlib.sha256(source_bytes).hexdigest(),
        "source_count": len(source),
        "boundary": BOUNDARY.name,
        "boundary_sha256": hashlib.sha256(boundary_bytes).hexdigest(),
        "spatial_predicate": "district covers point",
        "crs": "EPSG:4326",
        "district_points": len(rows),
        "unique_coordinates": len({(r["longitude"], r["latitude"]) for r in rows}),
        "district_by_source_kind_code": dict(sorted(Counter(r["cctv_kind_code"] for r in rows).items())),
        "bio_valley_sites": sites,
    })


if __name__ == "__main__":
    main()
