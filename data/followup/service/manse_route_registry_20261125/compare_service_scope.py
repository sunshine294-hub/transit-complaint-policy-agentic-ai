"""Audit the district-membership difference between mobile and workbook route stops."""

import csv
import json
from collections import Counter

from collect_registry import BASE, HERE, get_station_town, towns_lookup, workbook_rows, write_csv


PREVIOUS = HERE.parent / "manse_all_routes_20261125/route_station_sequences.csv"
MOBILE = HERE / "manse_route_stations.csv"


def indexed_rows(path, station_column, sequence_column):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        records = {}
        for row in reader:
            key = (row["route_id"], row[station_column], int(row[sequence_column]))
            if key in records:
                raise ValueError(f"Duplicate stop sequence: {path.name} / {key}")
            records[key] = row
    return records


def main():
    previous = indexed_rows(PREVIOUS, "station_id", "stop_sequence")
    mobile = indexed_rows(MOBILE, "stationId", "stationSeq")
    previous_manse = {key for key, row in previous.items() if row["in_manse"] == "1"}
    mobile_manse = {key for key, row in mobile.items() if row["mansegu_candidate_stop"] == "1"}
    differences = previous_manse ^ mobile_manse
    station_ids = {station_id for _, station_id, _ in differences}
    previous_stops = {
        str(row["STATION_ID"]): row
        for row in workbook_rows(BASE / "GGD_StationInfo_M.xlsx", {"STATION_ID", "X", "Y"})
        if str(row["STATION_ID"]) in station_ids
    }
    towns, town_index = towns_lookup()
    rows = []
    for route_id, station_id, sequence in sorted(differences):
        key = route_id, station_id, sequence
        old = previous.get(key, {})
        new = mobile.get(key, {})
        stop = previous_stops.get(station_id, {})
        old_town = get_station_town(towns, town_index, stop.get("X"), stop.get("Y"))
        new_town = get_station_town(towns, town_index, new.get("x") or None, new.get("y") or None)
        if not old or not new:
            reason = "route_station_key_absent_from_one_source"
        elif new_town and new["explicit_nonboarding_label"] == "1":
            reason = "mobile_excludes_explicit_nonboarding_label"
        elif not stop or not stop.get("X") or not stop.get("Y"):
            reason = "no_station_coordinate_in_workbook"
        elif bool(old_town) != bool(new_town):
            reason = "workbook_and_mobile_coordinates_different_boundary_membership"
        else:
            reason = "other_previous_scope_filter"
        rows.append(dict(
            route_id=route_id, station_id=station_id, stop_sequence=sequence,
            previous_station_name=old.get("station_name"), mobile_station_name=new.get("stationName"),
            previous_in_manse=int(key in previous_manse), mobile_in_manse=int(key in mobile_manse),
            workbook_stop_longitude=stop.get("X"), workbook_stop_latitude=stop.get("Y"),
            mobile_stop_longitude=new.get("x"), mobile_stop_latitude=new.get("y"),
            workbook_coordinate_town=old_town[1] if old_town else "",
            mobile_coordinate_town=new_town[1] if new_town else "",
            previous_label_excluded=old.get("stop_label_excluded"),
            mobile_label_excluded=new.get("explicit_nonboarding_label"),
            reason=reason,
        ))

    write_csv(HERE / "manse_district_scope_differences.csv", list(rows[0]), rows)
    summary = {
        "previous_full_keys": len(previous),
        "mobile_full_keys": len(mobile),
        "full_keys_both_sources": len(previous.keys() & mobile.keys()),
        "previous_district_keys": len(previous_manse),
        "mobile_district_keys": len(mobile_manse),
        "district_keys_both_sources": len(previous_manse & mobile_manse),
        "mobile_only": len(mobile_manse - previous_manse),
        "previous_only": len(previous_manse - mobile_manse),
        "mobile_only_by_reason": dict(Counter(row["reason"] for row in rows if row["mobile_in_manse"])),
        "previous_only_by_reason": dict(Counter(row["reason"] for row in rows if row["previous_in_manse"])),
    }
    (HERE / "district_scope_validation.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
