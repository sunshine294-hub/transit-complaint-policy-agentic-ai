"""Join historical boarding, vehicle and map evidence at field survey sites."""

import csv
import json
import sys
from collections import Counter, defaultdict
from itertools import accumulate
from pathlib import Path

from openpyxl import load_workbook
from pyproj import Transformer
from scipy.spatial import cKDTree


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
DATA = ROOT / "data"
FOLLOWUP = DATA / "followup"
PBF = DATA / "osm/manse-gu-suwon-osm-20261123.osm.pbf"
sys.path.insert(0, str(ROOT / "vulnerability_map"))
from walk import _pbf_blocks, analyze_walk


def read_csv(path, encoding="utf-8-sig"):
    with path.open(encoding=encoding, newline="") as file:
        return list(csv.DictReader(file))


def write_csv(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def ars_key(number, name):
    number = str(number).strip()
    return (number.zfill(5), str(name).strip()) if number.isdecimal() else None


def boarding_rows(sites):
    registered = {}
    key_count = Counter()
    workbook = load_workbook(DATA / "transit/gbis/GGD_StationInfo_M.xlsx",
                             read_only=True, data_only=True)
    sheet = workbook.active
    sheet.reset_dimensions()
    rows = sheet.values
    columns = next(rows)
    indices = [columns.index(name) for name in ("STATION_ID", "MOBILE_NO", "STATION_NM")]
    try:
        for row in rows:
            station, number, name = (row[index] for index in indices)
            key = ars_key(number, name)
            registered[str(station)] = key
            if key:
                key_count[key] += 1
    finally:
        workbook.close()

    keys = {registered[site["station_id"]] for site in sites} - {None}
    counts = defaultdict(list)
    national = DATA / "ridership/stcis_bus_stop_daily_average_2025_source.csv"
    with national.open(encoding="cp949", newline="") as file:
        for row in csv.DictReader(file):
            key = ars_key(row["모바일ID"], row["정류장명"])
            if key in keys and row["년도"] == "2025":
                counts[key].append(row)

    corridor = {
        (row["gbis_station_id"], row["gbis_stop_sequence"]): row
        for row in read_csv(DATA / "ridership/stcis_2025_h404_corridor_stop_daily_average.csv")
        if row["match_status"] == "matched_ars_region_name"
    }
    result = {}
    for site in sites:
        station = site["station_id"]
        h404 = corridor.get((station, site["h404_stop_sequence"]))
        key = registered[station]
        if h404:
            result[station] = (
                "ars_city_station_name", h404["stcis_station_id"],
                h404["average_daily_boardings_2025"], h404["average_daily_alightings_2025"],
            )
        elif key is not None and key_count[key] == len(counts[key]) == 1:
            row = counts[key][0]
            result[station] = (
                "ars_station_name_unique_in_both_sources", row["정류장ID"],
                row["평균승차이용량"], row["평균하차이용량"],
            )
    return result


def osm_crossings(project):
    crossings = []
    for block in _pbf_blocks(PBF):
        strings = [value.decode("utf-8") for value in block.stringtable.s]
        if "crossing" not in strings:
            continue
        scale = block.granularity if block.HasField("granularity") else 100

        def append(node_id, lon, lat, tags):
            if tags.get("highway") == "crossing":
                x, y = project((block.lon_offset + scale * lon) * 1e-9,
                               (block.lat_offset + scale * lat) * 1e-9)
                crossings.append((node_id, x, y, tags.get("crossing", "")))

        for group in block.primitivegroup:
            dense = group.dense
            tags_stream = iter(dense.keys_vals)
            for node_id, lon, lat in zip(accumulate(dense.id), accumulate(dense.lon),
                                         accumulate(dense.lat)):
                tags = {}
                while key := next(tags_stream, 0):
                    tags[strings[key]] = strings[next(tags_stream)]
                append(node_id, lon, lat, tags)
            for node in group.nodes:
                tags = {strings[key]: strings[value] for key, value in zip(node.keys, node.vals)}
                append(node.id, node.lon, node.lat, tags)
    return crossings


def main():
    sites = read_csv(FOLLOWUP / "field/field_survey_sites.csv")
    ridership = boarding_rows(sites)
    walks = {row["grid_id"]: row for row in
             read_csv(ROOT / "vulnerability_map/output/walk_points.csv")
             if row["sample"] == "centre"}
    routes = defaultdict(set)
    for row in read_csv(FOLLOWUP / "service/gbis_route_sample_coverage.csv"):
        if row["query_status"] == "events_returned":
            routes[row["station_id"]].add(row["route_id"])
    project = Transformer.from_crs("EPSG:4326", "EPSG:5179", always_xy=True).transform
    station_points = {
        site["station_id"]: project(float(site["station_lon"]), float(site["station_lat"]))
        for site in sites
    }
    crossings = osm_crossings(project)
    assert len(crossings) == len({row[0] for row in crossings}) == 2439
    tree = cKDTree([(row[1], row[2]) for row in crossings])
    output = []
    for site in sites:
        sid = site["station_id"]
        walk = walks.get(site["grid_id"], {})
        distance, index = tree.query(station_points[sid])
        osm = crossings[index] if distance <= 200 else None
        match, stcis, board, alight = ridership.get(sid, ("unmatched", "", "", ""))
        if walk.get("walk_status") == "ok":
            assert walk["walk_stop_id"] == sid
        output.append({
            **site,
            "map_walk_status_from_grid_origin": walk.get("walk_status", ""),
            "map_walk_minutes_from_grid_origin_1_2_mps": (
                round(float(walk["walk_min"]), 2) if walk.get("walk_min") else ""
            ),
            "nearest_osm_crossing_node_id_within_200m": osm[0] if osm else "",
            "distance_to_osm_crossing_m": round(float(distance), 1) if osm else "",
            "osm_crossing_tag": osm[3] if osm else "",
            "historical_stop_match": match,
            "stcis_station_id": stcis,
            "stcis_2025_daily_boardings_all_routes": board,
            "stcis_2025_daily_alightings_all_routes": alight,
            "gbis_representative_stop_routes_with_events": "|".join(sorted(routes[sid])),
        })
    assert len({row["site_id"] for row in output}) == len(output)
    write_csv(HERE / "field_site_evidence.csv", output)

    pairs = [
        ("233000614", "233000615"),
        ("233000615", "233000614"),
        ("233000295", "233000297"),
    ]
    pair_output = []
    for origin, target in pairs:
        start, end = station_points[origin], station_points[target]
        [walk], _ = analyze_walk(PBF, [end], [start])
        pair_output.append({
            "from_station_id": origin,
            "to_station_id": target,
            "walk_status": walk["walk_status"],
            "walk_distance_m": round(walk["walk_m"], 1) if walk["walk_m"] is not None else "",
            "walk_minutes_1_2_mps": round(walk["walk_min"], 2) if walk["walk_min"] is not None else "",
            "origin_snap_distance_m": walk["walk_origin_snap_m"],
            "destination_snap_distance_m": walk["walk_stop_snap_m"],
            "origin_snap_highway_type": walk["walk_origin_highway"],
            "destination_snap_highway_type": walk["walk_stop_highway"],
            "field_status": "not_observed",
        })
    write_csv(HERE / "stop_pair_walk_estimates.csv", pair_output)
    print(json.dumps({
        "sites": len(output),
        "sites_matched_to_stcis": len(ridership),
        "sites_with_positive_stcis_boardings": sum(
            bool(row["stcis_2025_daily_boardings_all_routes"])
            and int(row["stcis_2025_daily_boardings_all_routes"]) > 0 for row in output
        ),
        "sites_with_osm_crossing_within_200m": sum(
            bool(row["nearest_osm_crossing_node_id_within_200m"]) for row in output
        ),
        "walks": pair_output,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
