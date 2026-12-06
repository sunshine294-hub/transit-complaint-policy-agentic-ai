"""Verify Manse-gu route coverage using the GBIS workbook and official mobile responses."""

import argparse
import csv
import hashlib
import json
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import sleep
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from shapely.geometry import Point


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
BASE = DATA / "transit/gbis"
API = "https://m.gbis.go.kr/api/"
KST = timezone(timedelta(hours=9))
RAW = HERE / "gbis_manse_route_registry.source.jsonl"
DETAIL, STATIONS = "routeDetail", "routeStations"
DETAIL_FIELDS = (
    "routeName", "routeTypeCd", "routeTypeName", "adminName", "companyName", "regionName",
    "operAreaTypeCd", "startStationId", "startStationName", "endStationId", "endStationName",
    "upFirstTime", "upLastTime", "downFirstTime", "downLastTime", "peekAlloc", "nPeekAlloc",
    "weUpFirstTime", "weUpLastTime", "weDownFirstTime", "weDownLastTime", "wePeekAlloc", "weNPeekAlloc",
    "satUpFirstTime", "satUpLastTime", "satDownFirstTime", "satDownLastTime", "satPeekAlloc", "satNPeekAlloc",
    "sunUpFirstTime", "sunUpLastTime", "sunDownFirstTime", "sunDownLastTime", "sunPeekAlloc", "sunNPeekAlloc",
)
STATION_FIELDS = (
    "stationSeq", "stationId", "stationName", "mobileNo", "x", "y", "turnSeq", "turnYn",
    "regionName", "adminName",
)

sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(DATA.parent / "vulnerability_map"))
from build import excluded, workbook_rows
from build_ktdb_stop_hours import town_at, towns_lookup


def write_csv(path, fields, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def sha256(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def get_station_town(towns, index, longitude, latitude):
    if longitude is None or latitude is None:
        return None
    x, y = float(longitude), float(latitude)
    if not (126 < x < 128 and 36 < y < 39):
        return None
    return town_at(towns, index, Point(x, y))


def workbook_snapshot(folder, towns, town_index):
    stops = {}
    counts = {}
    station_path = folder / "GGD_StationInfo_M.xlsx"
    for row in workbook_rows(station_path, {"STATION_ID", "STATION_NM", "X", "Y"}):
        stop_id = row["STATION_ID"]
        if stop_id:
            town = get_station_town(towns, town_index, row["X"], row["Y"])
            stops[str(stop_id)] = (row["STATION_NM"], town)
    counts["station_ids"] = len(stops)
    counts["stations_in_manse_gu"] = sum(bool(stop[1]) for stop in stops.values())

    routes = defaultdict(list)
    route_path = folder / "GGD_RouteInfo_M.xlsx"
    route_fields = {"노선ID", "노선번호", "관할관청", "운행업체"}
    for row in workbook_rows(route_path, route_fields):
        if row["노선ID"]:
            routes[str(row["노선ID"])].append(row)
    counts["route_rows"] = sum(map(len, routes.values()))
    counts["route_ids"] = len(routes)

    candidates = defaultdict(set)
    pairs = defaultdict(set)
    workbook_names = defaultdict(set)
    seq_path = folder / "GGD_RouteStationInfo_M.xlsx"
    seq_fields = {"ROUTE_ID", "STATION_ID", "STA_ORDER", "ROUTE_NM", "STATION_NM"}
    counts["route_stop_rows"] = 0
    for row in workbook_rows(seq_path, seq_fields):
        counts["route_stop_rows"] += 1
        if not row["ROUTE_ID"] or row["STA_ORDER"] is None or not row["STATION_ID"]:
            continue
        route_id, stop_id = str(row["ROUTE_ID"]), str(row["STATION_ID"])
        order = int(row["STA_ORDER"])
        pairs[route_id].add((order, stop_id))
        stop_name, town = stops.get(stop_id, ("", None))
        if town and not excluded(row["ROUTE_NM"], row["STATION_NM"], stop_name):
            candidates[route_id].add((order, stop_id))
            workbook_names[route_id].add(str(row["ROUTE_NM"]))

    counts["mansegu_route_ids"] = len(candidates)
    counts["mansegu_route_ids_with_route_metadata"] = len(candidates.keys() & routes.keys())
    counts["mansegu_route_ids_without_route_metadata"] = sorted(candidates.keys() - routes.keys())
    counts["mansegu_route_stop_ids"] = len({
        stop_id for pairs in candidates.values() for _, stop_id in pairs
    })
    return {
        "counts": counts, "routes": routes, "stops": stops,
        "mansegu_pairs": candidates, "pairs": pairs, "names": workbook_names,
    }


def fetch(key):
    endpoint, route_id = key
    url = API + endpoint + "?" + urlencode({"routeId": route_id})
    record = {"endpoint": endpoint, "route_id": route_id, "url": url}
    sleep(0.5)
    for attempt in range(2):
        record["fetched_at_kst"] = datetime.now(KST).isoformat(timespec="seconds")
        try:
            with urlopen(Request(url, headers={"Accept": "application/json"}), timeout=15) as response:
                payload = json.load(response)
                return dict(record, http_status=response.status, payload=payload)
        except (URLError, TimeoutError, ValueError) as error:
            status = getattr(error, "code", None)
            if attempt or status in (401, 403, 429):
                return dict(record, http_status=status, error=str(error))
            sleep(1)


def load_records():
    if not RAW.exists():
        return {}
    records = {}
    with RAW.open(encoding="utf-8") as source:
        for line in source:
            row = json.loads(line)
            records[(row["endpoint"], row["route_id"])] = row
    return records


def carry_out_requests(route_ids):
    records = load_records()
    tasks = [
        (endpoint, route_id)
        for route_id in sorted(route_ids)
        for endpoint in (DETAIL, STATIONS)
        if (endpoint, route_id) not in records or records[(endpoint, route_id)].get("error")
    ]
    with ThreadPoolExecutor(max_workers=2) as executor, RAW.open("a", encoding="utf-8") as raw:
        for count, record in enumerate(executor.map(fetch, tasks), 1):
            raw.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
            if count % 20 == 0 or count == len(tasks):
                raw.flush()
                print(f"{count}/{len(tasks)} API responses", flush=True)
    return load_records()


def note(value, key):
    if value is None:
        return "not_requested"
    if value.get("error"):
        return "request_error"
    data = value.get("payload", {})
    rows = data.get(key)
    if (key == "record" and isinstance(rows, dict) and rows
            or key == "records" and isinstance(rows, list) and rows):
        return "records_returned"
    if key in data and rows in (None, [], {}):
        return "empty_response"
    return "unexpected_response"


def jurisdiction(value):
    if not value:
        return "unknown"
    return "hwaseong" if "화성시" in value.replace(" ", "") else "outside_hwaseong"


def export_routes(route_ids, snapshots, records, towns, town_index):
    previous, current = snapshots
    coverage = []
    details = []
    sequences = []
    geographies = Counter()
    route_issues = defaultdict(list)
    for route_id in sorted(route_ids):
        metadata = records.get((DETAIL, route_id))
        stations = records.get((STATIONS, route_id))
        detail_status, station_status = note(metadata, "record"), note(stations, "records")
        if detail_status == "records_returned":
            detail = metadata["payload"]["record"]
            if str(detail.get("routeId")) != route_id:
                raise ValueError(f"Unexpected route ID in a detail response: {route_id}")
            j = jurisdiction(detail.get("adminName"))
            details.append(dict(route_id=route_id, jurisdiction=j, **{
                field: detail.get(field) for field in DETAIL_FIELDS
            }))
        else:
            detail = {}
            j = "unknown"
        geographies[j] += 1

        mobile_pairs = set()
        manse_pairs = set()
        seen_orders = set()
        if station_status == "records_returned":
            for item in stations["payload"]["records"]:
                order, stop_id = int(item["stationSeq"]), str(item["stationId"])
                pair = order, stop_id
                if order in seen_orders:
                    route_issues["duplicate_mobile_order"].append([route_id, order, stop_id])
                seen_orders.add(order)
                town = get_station_town(towns, town_index, item.get("x"), item.get("y"))
                label_flag = excluded(item.get("stationName"), detail.get("routeName"))
                in_manse = bool(town) and not label_flag
                if in_manse:
                    manse_pairs.add(pair)
                mobile_pairs.add(pair)
                sequences.append(dict(
                    route_id=route_id, mansegu_candidate_stop=int(in_manse),
                    explicit_nonboarding_label=int(label_flag),
                    town_code=town[0] if town else "",
                    town_name=town[1] if town else "",
                    **{field: item.get(field) for field in STATION_FIELDS},
                ))

        bulk_pairs = current["pairs"].get(route_id, set())
        coverage.append(dict(
            route_id=route_id,
            route_name=detail.get("routeName") or "|".join(sorted(
                current["names"].get(route_id) or previous["names"].get(route_id, ())
            )),
            route_jurisdiction=j, route_admin_name=detail.get("adminName"),
            api_detail_status=detail_status, api_stop_status=station_status,
            prior_workbook_manse_count=len(previous["mansegu_pairs"].get(route_id, ())),
            current_workbook_manse_count=len(current["mansegu_pairs"].get(route_id, ())),
            previous_workbook_route_meta=int(route_id in previous["routes"]),
            current_workbook_route_meta=int(route_id in current["routes"]),
            current_workbook_ordered_pairs=len(bulk_pairs),
            mobile_counts=len(mobile_pairs) if station_status == "records_returned" else "",
            mobile_manse_count=len(manse_pairs) if station_status == "records_returned" else "",
            mobile_only_pairs=len(mobile_pairs - bulk_pairs) if station_status == "records_returned" else "",
            workbook_only_pairs=len(bulk_pairs - mobile_pairs) if station_status == "records_returned" else "",
        ))

    write_csv(HERE / "manse_route_coverage.csv", list(coverage[0]), coverage)
    write_csv(HERE / "manse_route_terminal_service.csv", ("route_id", "jurisdiction", *DETAIL_FIELDS), details)
    write_csv(HERE / "manse_route_stations.csv", (
        "route_id", "mansegu_candidate_stop", "explicit_nonboarding_label", "town_code", "town_name",
        *STATION_FIELDS,
    ), sorted(sequences, key=lambda row: (row["route_id"], int(row["stationSeq"]))))
    return {
        "api_detail_status": dict(Counter(row["api_detail_status"] for row in coverage)),
        "api_station_status": dict(Counter(row["api_stop_status"] for row in coverage)),
        "route_jurisdiction": dict(geographies),
        "api_station_rows": len(sequences),
        "api_station_rows_manse": sum(row["mansegu_candidate_stop"] for row in sequences),
        "api_routes_with_manse_candidate_stop": len({
            row["route_id"] for row in sequences if row["mansegu_candidate_stop"]
        }),
        "api_routes_with_station_pair_changes": [
            row["route_id"] for row in coverage if row["mobile_only_pairs"] or row["workbook_only_pairs"]
        ],
        "api_routes_not_returned": [
            row for row in coverage
            if row["api_detail_status"] != "records_returned" or row["api_stop_status"] != "records_returned"
        ],
        "route_issues": dict(route_issues),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Fetch missing public GBIS responses")
    parser.add_argument("--inventory-only", action="store_true", help="Only report the workbook route scope")
    args = parser.parse_args()
    towns, town_index = towns_lookup()
    previous = workbook_snapshot(BASE, towns, town_index)
    current = workbook_snapshot(HERE, towns, town_index)
    old_ids, new_ids = previous["mansegu_pairs"].keys(), current["mansegu_pairs"].keys()
    route_ids = old_ids | new_ids
    print(f"Prior: {previous['counts']}; current: {current['counts']}; queried IDs: {len(route_ids)}", flush=True)
    if args.inventory_only:
        return
    records = carry_out_requests(route_ids) if args.fetch else load_records()
    outputs = export_routes(route_ids, (previous, current), records, towns, town_index)
    input_paths = [p for folder in (BASE, HERE) for p in sorted(folder.glob("GGD_*.xlsx"))]
    output_paths = sorted(HERE.glob("manse_route_*.csv"))
    if RAW.exists():
        output_paths.append(RAW)
    result = dict(
        previous_workbook=previous["counts"], current_workbook=current["counts"],
        union_route_ids=len(route_ids), previous_only_ids=sorted(old_ids - new_ids),
        new_only_ids=sorted(new_ids - old_ids), **outputs,
        input_sha256={p.relative_to(DATA).as_posix(): sha256(p) for p in input_paths},
        output_sha256={p.name: sha256(p) for p in output_paths},
    )
    (HERE / "verification.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({key: result[key] for key in (
        "api_detail_status", "api_station_status", "route_jurisdiction", "api_station_rows",
        "api_station_rows_manse", "api_routes_with_manse_candidate_stop",
    )}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
