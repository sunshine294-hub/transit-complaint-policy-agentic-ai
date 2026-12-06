"""Match unambiguous address-based title records and extract the priority-site view."""

import csv
import gzip
import hashlib
import json
import re
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform

HERE = Path(__file__).resolve().parent
DATA = HERE.parent.parent.parent
REGISTRY = HERE / "manse_gu_building_register_title_202610.csv"
FULL_SOURCE = HERE / "manse_gu_mois_building_footprints.source.geojson.gz"
SITE_SOURCE = HERE / "bio_valley_mois_footprints_envelope.source.geojson"
SITE_ID = "233000297"
SITE_LON_LAT = (126.7652333, 37.17245)
BOUNDARY = DATA / "geography" / "manse_gu_boundary_2026-10-01.geojson"
PROJECT_TO_METRES = Transformer.from_crs(4326, 5179, always_xy=True).transform


def address_number(value):
    match = re.fullmatch(r"(산\s*)?([0-9]+)(?:-([0-9]+))?", str(value or "").strip())
    if match:
        return ("1" if match[1] else "0", int(match[2]), int(match[3] or 0))
    return None


def ledger_indices(rows):
    by_lot = defaultdict(set)
    by_road = defaultdict(set)
    for register_id, row in rows.items():
        area = row["district_code"] + row["legal_area_suffix"]
        if row["lot_main"].isdigit():
            key = (area, row["land_type"], int(row["lot_main"]), int(row["lot_sub"] or 0))
            by_lot[key].add(register_id)
        if row["road_code"].isdigit() and row["road_building_main"].isdigit():
            key = (
                row["road_code"][-7:], row["road_underground"] or "0",
                int(row["road_building_main"]), int(row["road_building_sub"] or 0),
            )
            by_road[key].add(register_id)
    return by_lot, by_road


def feature_keys(properties):
    area = str(properties["sig_cd"]) + str(properties["emd_cd"]) + str(properties["li_cd"])
    lot_number = address_number(properties["lot_number"])
    house_number = address_number(properties["house_number"])
    parcel = (area, *lot_number) if lot_number else None
    road = (str(properties["rn_cd"]), *house_number) if house_number else None
    return parcel, road


def positive_number(value):
    number = Decimal(value or "0")
    return float(number) if number > 0 else None


def serialize(path, features):
    opener = gzip.open if path.suffix == ".gz" else Path.open
    with opener(path, "wt", encoding="utf-8") as stream:
        json.dump(
            {"type": "FeatureCollection", "features": features},
            stream, ensure_ascii=False, separators=(",", ":"),
        )
        stream.write("\n")


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    with REGISTRY.open(encoding="utf-8-sig", newline="") as stream:
        registers = {r["register_id"]: r for r in csv.DictReader(stream)}
    by_lot, by_road = ledger_indices(registers)
    raw_site = json.loads(SITE_SOURCE.read_text(encoding="utf-8"))["features"]
    features = raw_site
    if FULL_SOURCE.exists():
        with gzip.open(FULL_SOURCE, "rt", encoding="utf-8") as stream:
            features = json.load(stream)["features"]
    ids = [f["properties"]["objectid"] for f in features]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate building geometry object IDs")
    by_feature_address = Counter(feature_keys(f["properties"]) for f in features)
    candidates = {}
    candidate_geometry_counts = Counter()
    for feature in features:
        props = feature["properties"]
        pnu, road = feature_keys(props)
        lot_rows = by_lot.get(pnu, set())
        road_rows = by_road.get(road, set())
        # A road address and a legal-area/parcel address must agree on a single record.
        both = lot_rows & road_rows
        if len(both) == 1 and by_feature_address[pnu, road] == 1:
            register_id = next(iter(both))
            candidates[props["objectid"]] = register_id
            candidate_geometry_counts[register_id] += 1
    stop = transform(PROJECT_TO_METRES, Point(SITE_LON_LAT))
    boundary = shape(json.loads(BOUNDARY.read_text(encoding="utf-8"))["features"][0]["geometry"])
    site_lon, site_lat = SITE_LON_LAT
    site_features = []
    counts = Counter()
    for feature in features:
        props = feature["properties"]
        geom = shape(feature["geometry"])
        if geom.is_empty or geom.geom_type not in {"Polygon", "MultiPolygon"}:
            raise ValueError(f"Unexpected geometry at object {props['objectid']}")
        counts["gis_source_building_polygons"] += 1
        counts["invalid_source_polygon"] += not geom.is_valid
        counts["representative_point_inside_boundary"] += boundary.covers(geom.representative_point())
        counts["gis_ground_floors_positive"] += (props["gro_flo_co"] or 0) > 0
        register_id = candidates.get(props["objectid"])
        row = registers[register_id] if register_id and candidate_geometry_counts[register_id] == 1 else None
        register_floors = positive_number(row["ground_floors"]) if row else None
        gis_floors = props["gro_flo_co"] or 0
        floor_agreement = register_floors == gis_floors if register_floors and gis_floors > 0 else None
        props.update(
            register_id=row["register_id"] if row else None,
            register_height_m=positive_number(row["height_m"]) if row else None,
            register_ground_floors=register_floors,
            register_underground_floors=positive_number(row["underground_floors"]) if row else None,
            register_ground_floors_agree=floor_agreement,
            register_address_match="unique_road_and_parcel" if row else None,
        )
        counts["matched_by_road_and_parcel"] += row is not None
        counts["matched_positive_registered_height"] += props["register_height_m"] is not None
        counts["matched_ground_floor_disagreements"] += floor_agreement is False
        west, south, east, north = geom.bounds
        if west <= site_lon + 0.006 and east >= site_lon - 0.006 and (
            south <= site_lat + 0.005 and north >= site_lat - 0.005
        ):
            distance = stop.distance(transform(PROJECT_TO_METRES, geom))
            if distance <= 500:
                props["distance_to_bio_valley_terminal_m"] = round(distance, 3)
                site_features.append(feature)
                counts["bio_valley_within_500m"] += 1
                counts["bio_valley_gis_ground_floors_positive"] += (props["gro_flo_co"] or 0) > 0
                counts["bio_valley_matched_register"] += row is not None
                counts["bio_valley_matched_positive_registered_height"] += props["register_height_m"] is not None
                counts["bio_valley_ground_floor_disagreements"] += floor_agreement is False
    site_output = HERE / "bio_valley_buildings_within_500m.geojson"
    serialize(site_output, site_features)
    outputs = [site_output]
    if FULL_SOURCE.exists():
        district_output = HERE / "manse_gu_buildings_with_register.geojson.gz"
        serialize(district_output, features)
        outputs.append(district_output)
    sources = [SITE_SOURCE, REGISTRY] + ([FULL_SOURCE] if FULL_SOURCE.exists() else [])
    result = {
        "site_station_id": SITE_ID,
        "site_lon_lat": SITE_LON_LAT,
        "site_radius_m": 500,
        "site_source_envelope_features": len(raw_site),
        "full_district_geometry": FULL_SOURCE.exists(),
        **counts,
        "sha256": {p.name: sha256(p) for p in [*sources, *outputs]},
    }
    (HERE / "buildings_validation.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
