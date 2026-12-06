"""Independently audit archived GBIS lines, map exports, and stop distances.

Run after collect_shapes.py and both map builders. Distance thresholds identify
review candidates; they do not establish that an official route is incorrect.
"""
import csv
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, Point

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
REG = HERE.parent / "manse_route_registry_20261125"


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    errors = []
    candidates = []
    stops_out = []
    checks = {}

    def check(name, condition, detail=None):
        checks[name] = bool(condition)
        if not condition:
            errors.append({"check": name, "detail": detail})

    registry = read_csv(REG / "manse_route_coverage.csv")
    terminals = read_csv(REG / "manse_route_terminal_service.csv")
    expected = {r["route_id"] for r in registry}
    check("registry_157_unique", len(registry) == len(expected) == 157)
    check("terminal_registry_ids", {r["route_id"] for r in terminals} == expected)
    shape_path = HERE / "route_shapes.json"
    payload = read_json(shape_path)
    routes = payload["routes"]
    route_ids = [r["id"] for r in routes]
    check("shape_registry_ids", len(route_ids) == len(set(route_ids)) == 157
          and set(route_ids) == expected,
          {"missing": sorted(expected - set(route_ids)), "extra": sorted(set(route_ids) - expected)})
    shapes = {r["id"]: r for r in routes}
    coverage_path = HERE / "route_shape_coverage.csv"
    coverage = read_csv(coverage_path)
    coverage_ids = [r["route_id"] for r in coverage]
    check("coverage_registry_ids", len(coverage_ids) == len(set(coverage_ids)) == 157
          and set(coverage_ids) == expected)
    coverage_by = {r["route_id"]: r for r in coverage}
    raw_ids = {p.stem for p in (HERE / "raw").glob("*.json")}
    check("raw_registry_ids", raw_ids == expected,
          {"missing": sorted(expected - raw_ids), "extra": sorted(raw_ids - expected)})
    stop_by_route = defaultdict(list)
    for row in read_csv(REG / "manse_route_stations.csv"):
        stop_by_route[row["route_id"]].append(row)
    transform = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True)
    hash_by = {}
    route_audits = []
    for meta in terminals:
        ident = meta["route_id"]
        try:
            raw_path = HERE / "raw" / f"{ident}.json"
            raw = read_json(raw_path)
            hash_by[ident] = digest(raw_path)
            cov = coverage_by[ident]
            route = shapes[ident]
            check(f"raw_hash:{ident}", cov["raw_sha256"] == hash_by[ident])
            check(f"raw_identity:{ident}", raw["route_id"] == ident and raw["http_status"] == 200
                  and raw["url"] == f"https://m.gbis.go.kr/api/busRouteLine?routeId={ident}")
            response = raw["payload"]["response"]
            check(f"api_success:{ident}", str(response["msgHeader"]["resultCode"]) == "0")
            rows = response["msgBody"]["busRouteLineList"]
            if isinstance(rows, dict):
                rows = [rows]
            rows = sorted(rows, key=lambda r: int(r["lineSeq"]))
            seq = [int(r["lineSeq"]) for r in rows]
            xy = [[float(r["x"]), float(r["y"])] for r in rows]
            check(f"raw_sequence:{ident}", len(seq) >= 2 and len(seq) == len(set(seq)))
            check(f"raw_coordinates:{ident}", all(math.isfinite(x) and math.isfinite(y)
                  and 124 < x < 132 and 33 < y < 40 for x, y in xy))
            check(f"coordinate_parity:{ident}", xy == route["coordinates"])
            check(f"sequence_parity:{ident}", seq == route["line_sequences"])
            check(f"provenance_parity:{ident}", route["source_url"] == raw["url"]
                  and route["query_time"] == response["msgHeader"]["queryTime"]
                  and cov["query_time"] == route["query_time"]
                  and cov["source_url"] == raw["url"])
            check(f"metadata_parity:{ident}", route["name"] == meta["routeName"]
                  and route["start"] == meta["startStationName"]
                  and route["end"] == meta["endStationName"])
            check(f"coverage_count:{ident}", int(cov["point_count"]) == len(rows)
                  and int(cov["first_seq"]) == seq[0] and int(cov["last_seq"]) == seq[-1]
                  and int(cov["sequence_gaps"]) == sum(b-a-1 for a, b in zip(seq, seq[1:])))
            projected = [transform.transform(x, y) for x, y in xy]
            line = LineString(projected)
            segments = [math.hypot(b[0]-a[0], b[1]-a[1])
                        for a, b in zip(projected, projected[1:])]
            jumps = [{"from_line_seq": seq[i], "to_line_seq": seq[i+1], "distance_m": round(d, 3)}
                     for i, d in enumerate(segments) if d > 1000]
            audit = {"route_id": ident, "route_name": route["name"], "point_count": len(xy),
                     "max_segment_m": round(max(segments), 3), "segments_over_1000m": jumps,
                     "first_last_gap_m": round(Point(projected[0]).distance(Point(projected[-1])), 3)}
            distances = []
            endpoint_distances = []
            for stop in stop_by_route[ident]:
                try:
                    x, y = float(stop["x"]), float(stop["y"])
                    if not (math.isfinite(x) and math.isfinite(y) and 124 < x < 132 and 33 < y < 40):
                        raise ValueError("Invalid stop coordinate")
                    point = Point(transform.transform(x, y))
                    distance = line.distance(point)
                    distances.append(distance)
                    row = {"route_id": ident, "route_name": route["name"],
                           "station_seq": stop["stationSeq"], "station_id": stop["stationId"],
                           "station_name": stop["stationName"], "inside_manse": stop["mansegu_candidate_stop"],
                           "explicit_nonboarding_label": stop["explicit_nonboarding_label"],
                           "distance_m": round(distance, 3), "over_100m": int(distance > 100),
                           "over_500m": int(distance > 500), "coordinate_status": "valid"}
                    stops_out.append(row)
                    if stop["stationId"] in (meta["startStationId"], meta["endStationId"]):
                        endpoint_distances.append({"station_id": stop["stationId"],
                            "station_seq": stop["stationSeq"], "station_name": stop["stationName"],
                            "distance_to_line_m": round(distance, 3),
                            "distance_to_first_point_m": round(point.distance(Point(projected[0])), 3),
                            "distance_to_last_point_m": round(point.distance(Point(projected[-1])), 3)})
                except (ValueError, TypeError):
                    stops_out.append({"route_id": ident, "route_name": route["name"],
                        "station_seq": stop["stationSeq"], "station_id": stop["stationId"],
                        "station_name": stop["stationName"], "inside_manse": stop["mansegu_candidate_stop"],
                        "explicit_nonboarding_label": stop["explicit_nonboarding_label"],
                        "distance_m": "", "over_100m": "", "over_500m": "", "coordinate_status": "invalid"})
            audit.update(stops_checked=len(distances), stops_over_100m=sum(d > 100 for d in distances),
                         stops_over_500m=sum(d > 500 for d in distances),
                         max_stop_distance_m=round(max(distances), 3) if distances else None,
                         terminal_station_distances=endpoint_distances,
                         source_location_ids_present=sum(bool(r.get("locationId")) for r in rows))
            route_audits.append(audit)
            if jumps or audit["stops_over_100m"]:
                candidates.append(ident)
        except (OSError, KeyError, TypeError, ValueError, IndexError) as exc:
            errors.append({"check": f"route_audit:{ident}", "detail": str(exc)})
    check("aggregate_source_hash", payload["source_sha256"] == hashlib.sha256(
        "".join(hash_by.get(r["route_id"], "") for r in terminals).encode()).hexdigest())
    two_d_path = ROOT / "vulnerability_map/output/route_shapes.json"
    check("2d_payload_parity", read_json(two_d_path) == payload)
    three_d_path = ROOT / "vulnerability_map/town3d/output/routes.js"
    script = three_d_path.read_text(encoding="utf-8-sig").strip()
    prefix = "window.MANSE_3D_ROUTES = "
    if not script.startswith(prefix) or not script.endswith(";"):
        check("3d_script_format", False)
    else:
        three_d = json.loads(script[len(prefix):-1])
        ids = [r["id"] for r in three_d["routes"]]
        check("3d_registry_ids", len(ids) == len(set(ids)) == 157 and set(ids) == expected)
        check("3d_actual_shapes_157", sum(r["basis"] == "gbis_route_line" for r in three_d["routes"]) == 157)
        check("3d_snapshot_date", three_d["shapeSnapshotDate"] == payload["snapshot_date"])
        check("3d_registry_date", three_d["date"] == "2026-11-25")
        for route in three_d["routes"]:
            check(f"3d_coordinate_parity:{route['id']}",
                  route["coordinates"] == shapes.get(route["id"], {}).get("coordinates"))
    fields = ["route_id", "route_name", "station_seq", "station_id", "station_name", "inside_manse",
              "explicit_nonboarding_label", "distance_m", "over_100m", "over_500m", "coordinate_status"]
    with (HERE / "stop_shape_distances.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(stops_out)
    report = {"passed": not errors, "checks": checks, "errors": errors,
              "distance_crs": "EPSG:5186", "distance_method": "Nearest point on full official line; planar metres",
              "threshold_note": "100m/500m stop distances and >1km segments are review candidates, not validation failures. Stop coordinates and route lines have different snapshot dates.",
              "target_routes": len(expected), "routes_audited": len(route_audits),
              "route_points": sum(r["point_count"] for r in route_audits),
              "stop_rows": len(stops_out), "stop_coordinate_status": dict(Counter(r["coordinate_status"] for r in stops_out)),
              "stops_over_100m": sum(r["over_100m"] == 1 for r in stops_out),
              "stops_over_500m": sum(r["over_500m"] == 1 for r in stops_out),
              "review_candidate_route_ids": candidates, "route_audits": route_audits,
              "input_sha256": {str(p.relative_to(ROOT)).replace("\\", "/"): digest(p)
                  for p in (shape_path, coverage_path, two_d_path, three_d_path,
                            REG / "manse_route_coverage.csv", REG / "manse_route_terminal_service.csv",
                            REG / "manse_route_stations.csv")}}
    (HERE / "independent_verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("passed", "target_routes", "routes_audited", "route_points",
                                           "stop_rows", "stops_over_100m", "stops_over_500m")}, ensure_ascii=False))
    if errors:
        raise SystemExit(f"Independent verification failed: {len(errors)} errors; see independent_verification.json")


if __name__ == "__main__":
    main()
