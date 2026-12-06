"""Read the single-volume Hwaseong crosswalk EGG and build field-survey inputs."""
import bz2
import csv
import hashlib
import io
import json
import struct
import zlib
from pathlib import Path

import shapefile
from openpyxl import load_workbook
from pyproj import CRS, Transformer
from shapely import STRtree, make_valid
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ARCHIVE = HERE / "hwaseong_crosswalks_20230210.egg"
END = 0x08E28222


def read_archive(data):
    def signature(offset):
        return struct.unpack_from("<I", data, offset)[0]

    if data[:4] != b"EGGA" or signature(14) != END:
        raise ValueError("Expected a single-volume EGG without prefix options")
    members = {}
    offset = 18
    while signature(offset) == 0x0A8590E3:
        expected = struct.unpack_from("<Q", data, offset + 8)[0]
        offset += 16
        name = None
        while signature(offset) != END:
            tag, flags, size = struct.unpack_from("<IBH", data, offset)
            offset += 7
            if flags != 0 or tag not in (0x0A8591AC, 0x2C86950B):
                raise ValueError(f"Unsupported EGG entry {(tag, flags)}")
            if tag == 0x0A8591AC:
                name = data[offset:offset + size].decode("utf-8")
            offset += size
        offset += 4
        output = bytearray()
        while signature(offset) == 0x02B50C13:
            method, _, length, packed, crc, marker = struct.unpack_from(
                "<BBIIII", data, offset + 4
            )
            offset += 22
            if marker != END or method not in (0, 1, 2):
                raise ValueError("Unsupported EGG block")
            block = data[offset:offset + packed]
            if method == 1:
                block = zlib.decompress(block, -zlib.MAX_WBITS)
            elif method == 2:
                block = bz2.decompress(block)
            if len(block) != length or zlib.crc32(block) != crc:
                raise ValueError(f"Invalid EGG block CRC or size for {name}")
            output.extend(block)
            offset += packed
        if name is None or len(output) != expected or name in members:
            raise ValueError("Invalid EGG file entry")
        members[name] = bytes(output)
    if data[offset:] != struct.pack("<I", END):
        raise ValueError("Unexpected EGG trailer")
    return members


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def write_csv(name, rows, fields=None):
    with (HERE / name).open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields or list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def station_properties():
    path = ROOT / "data/transit/gbis/GGD_StationInfo_M.xlsx"
    result = {}
    with path.open("rb") as file:
        workbook = load_workbook(file, read_only=True, data_only=True)
        sheet = workbook.active
        sheet.reset_dimensions()
        rows = sheet.values
        columns = next(rows)
        indexes = [columns.index(key) for key in ("STATION_ID", "STATION_NM", "X", "Y")]
        for row in rows:
            sid, name, lon, lat = (row[index] for index in indexes)
            if sid is not None and lon is not None and lat is not None:
                result[str(sid)] = (name, float(lon), float(lat))
        workbook.close()
    return result


def survey_candidates(boundary, source_crossings, source_ids):
    stations = station_properties()
    priority = read_csv(ROOT / "vulnerability_map/output/priority_500m.csv")
    walk_origins = {
        row["grid_id"]: (float(row["x_5179"]), float(row["y_5179"]))
        for row in read_csv(ROOT / "vulnerability_map/output/walk_points.csv")
        if row["sample"] == "centre"
    }
    archive = read_csv(ROOT / "data/transit/schedules/"
                       "gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.csv")
    to_metric = Transformer.from_crs(4326, 5179, always_xy=True).transform
    to_geographic = Transformer.from_crs(5179, 4326, always_xy=True).transform
    tree = STRtree(source_crossings)
    candidates = []

    def add(site_id, purpose, station_id, grid=None, route_order=None):
        name, lon, lat = stations[station_id]
        point = Point(*to_metric(lon, lat))
        cross_index = int(tree.nearest(point))
        distance = point.distance(source_crossings[cross_index])
        records = [r for r in archive if r["stationId"] == station_id
                   and route_order is not None and int(r["staOrder"]) == route_order]
        origin_lon, origin_lat = "", ""
        if grid:
            x, y = walk_origins[grid["grid_id"]]
            origin_lon, origin_lat = to_geographic(x, y)
        candidates.append({
            "site_id": site_id,
            "survey_purpose": purpose,
            "grid_id": grid["grid_id"] if grid else "",
            "grid_town": grid["town"] if grid else "",
            "grid_rank": grid["rank"] if grid else "",
            "origin_lon": round(origin_lon, 7) if grid else "",
            "origin_lat": round(origin_lat, 7) if grid else "",
            "station_id": station_id,
            "station_name": name,
            "station_lon": lon,
            "station_lat": lat,
            "station_distance_outside_manse_m": round(point.distance(boundary), 1),
            "h404_stop_sequence": route_order or "",
            "h404_gbis_events_2026_11_21": sum(
                r["requested_service_date"] == "2026-11-21" for r in records
            ) if route_order else "",
            "h404_gbis_events_2026_11_24": sum(
                r["requested_service_date"] == "2026-11-24" for r in records
            ) if route_order else "",
            "nearest_municipal_crosswalk_id_within_200m": (
                source_ids[cross_index] if distance <= 200 else ""
            ),
            "crosswalk_polygon_distance_m": round(distance, 1) if distance <= 200 else "",
            "field_status": "not_observed",
        })

    for sid, order, label in (
        ("233000297", 1, "바이오단지종점 기점 승차 및 20-3·20-4 환승 동선"),
        ("233000614", 28, "양노리입구 수원 방면 횡단 및 승차"),
        ("233000615", 95, "양노리입구 바이오밸리 방면 횡단 및 승차"),
        ("201000592", 61, "수원역 6승강장 승차 및 철도·버스 환승 동선"),
        ("233000295", 124, "H404 종점 하차 지점에서 마을버스 정류장까지 보행"),
    ):
        add(f"H404-{order}", label, sid, route_order=order)

    first_in_town = {}
    for grid in priority:
        first_in_town.setdefault(grid["town"], grid)
    for grid in first_in_town.values():
        station_id = grid["walk_stop_id"] or grid["nearest_stop_id"]
        add(f"GRID-{grid['grid_id']}", "격자 대표 위치에서 정류장까지 보행 및 승차",
            station_id, grid=grid)
    return candidates


def main():
    archive = ARCHIVE.read_bytes()
    members = read_archive(archive)
    prefix = "RDL_PDSR_AS"
    source_crs = CRS.from_wkt(members[prefix + ".prj"].decode("ascii"))
    reader = shapefile.Reader(
        **{suffix: io.BytesIO(members[prefix + "." + suffix])
           for suffix in ("shp", "shx", "dbf")},
        encoding="cp949",
    )
    geographic = Transformer.from_crs(source_crs, 4326, always_xy=True).transform
    metric = Transformer.from_crs(source_crs, 5179, always_xy=True).transform
    boundary_data = read_json(ROOT / "data/geography/manse_gu_boundary_2026-10-01.geojson")
    boundary = transform(
        Transformer.from_crs(4326, 5179, always_xy=True).transform,
        unary_union([shape(f["geometry"]) for f in boundary_data["features"]]),
    )
    features, crossings, crossing_ids, all_features = [], [], [], []
    for record in reader.iterShapeRecords():
        geometry = make_valid(shape(record.shape.__geo_interface__))
        if geometry.is_empty:
            continue
        projected = transform(metric, geometry)
        properties = record.record.as_dict()
        properties["in_manse_intersects"] = projected.intersects(boundary)
        crossings.append(projected)
        crossing_ids.append(properties["FTR_IDN"])
        feature = {
            "type": "Feature",
            "geometry": mapping(transform(geographic, geometry)),
            "properties": properties,
        }
        all_features.append(feature)
        if properties["in_manse_intersects"]:
            features.append(feature)
    assert len(crossings) == len(reader)
    candidates = survey_candidates(boundary, crossings, crossing_ids)
    nearby = {row["nearest_municipal_crosswalk_id_within_200m"]
              for row in candidates} - {""}
    field_crossings = [
        feature for feature in all_features
        if feature["properties"]["FTR_IDN"] in nearby
    ]
    for name, collection in (
        ("manse_gu_crosswalks_20230210.geojson", features),
        ("field_candidate_crosswalks_20230210.geojson", field_crossings),
    ):
        (HERE / name).write_text(
            json.dumps({"type": "FeatureCollection", "features": collection},
                       ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
    write_csv("field_survey_sites.csv", candidates)
    write_csv("field_observations_template.csv", [], fields=[
        "site_id", "local_date", "window_start_kst", "window_end_kst",
        "from_location", "to_location", "crossing_result", "crossing_wait_seconds",
        "sidewalk_access", "curb_condition", "route_id", "bus_arrival_kst",
        "boarding_attempted", "boarding_result", "boarding_failure_reason",
        "transfer_route_id", "transfer_alight_kst", "transfer_board_kst",
        "transfer_result", "public_evidence_ref", "notes", "walk_start_kst",
        "walk_end_kst", "crossing_ready_kst", "crossing_enter_kst",
        "crossing_exit_kst", "board_kst", "transfer_ready_kst",
    ])
    verification = {
        "archive_sha256": hashlib.sha256(archive).hexdigest(),
        "crc_checked_archive_members": sorted(members),
        "hwaseong_crosswalk_polygons": len(crossings),
        "manse_intersecting_crosswalk_polygons": len(features),
        "survey_candidates": len(candidates),
        "survey_candidates_with_official_crosswalk_within_200m": sum(
            bool(c["nearest_municipal_crosswalk_id_within_200m"]) for c in candidates
        ),
        "field_observations": 0,
    }
    (HERE / "verification.json").write_text(
        json.dumps(verification, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(verification, ensure_ascii=False))


if __name__ == "__main__":
    main()
