"""Offline integration checks; never queries a service or changes original data."""
from __future__ import annotations

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def checked_path(base, relative):
    path = (base / relative).resolve()
    assert path.is_relative_to(ROOT), f"Path outside project: {relative}"
    assert path.is_file(), f"Missing evidence: {path}"
    return path


def check_module(name):
    folder = HERE / name
    summary = read_json(folder / "summary.json")
    assert summary.get("limitations"), f"Missing interpretation limits: {name}"
    input_hashes = summary.get("inputs_sha256", {})
    if not input_hashes:
        manifest = read_json(folder / "source_manifest.json")
        input_hashes = {item["path"]: item["sha256"] for item in manifest["sources"]}
    assert input_hashes, f"No input provenance: {name}"
    for relative, expected in input_hashes.items():
        path = checked_path(ROOT, relative)
        assert digest(path) == expected, f"Input changed: {relative}"
    output_hashes = summary.get("outputs_sha256", {})
    assert output_hashes, f"No declared output hashes: {name}"
    for relative, expected in output_hashes.items():
        path = checked_path(folder, relative)
        assert digest(path) == expected, f"Output changed: {relative}"
    return {"input_files_checked": len(input_hashes), "output_files_checked": len(output_hashes)}


def check_population_walking():
    folder = HERE / "population_walk"
    summary = read_json(folder / "summary.json")
    samples = rows(folder / "priority_walk_sample_audit.csv")
    grids = rows(folder / "priority_walk_grid_audit.csv")
    known_candidates = {r["grid_id"] for r in rows(ROOT / "vulnerability_map/output/priority_500m.csv")}
    assert {r["grid_id"] for r in grids} == known_candidates
    assert len(grids) == len(known_candidates) == 130
    assert Counter(r["status"] for r in samples) == summary["walking"]["sample_statuses"]
    valid = [r for r in samples if r["status"] == "ok"]
    stricter = over_15 = 0
    for sample in valid:
        regular = float(sample["walk_minutes_1_2mps"])
        slow = float(sample["walk_minutes_0_8mps"])
        assert abs(slow - regular * 1.5) < 1e-8
        strict_pass = float(sample["origin_snap_m"]) <= 20 and float(sample["stop_snap_m"]) <= 10
        assert strict_pass == (sample["stricter_snap_20m_origin_10m_stop_pass"] == "True")
        stricter += strict_pass
        over_15 += regular > 15
    assert stricter == summary["walking"]["all_valid_pass_stricter_snap_grids"]
    assert over_15 == summary["walking"]["grid_findings"]["model_all_evaluated_over_15min"]
    assert all(r["field_verified"] == "False" for r in samples)
    assert summary["population"]["sgis_cells_imputed"] == 0
    assert summary["population"]["protected_counts_inferred"] == 0
    return {"candidate_grids": len(grids), "samples": len(samples), "valid_model_samples": len(valid),
            "strict_snap_pass": stricter, "model_over_15min": over_15, "field_verified": 0}


def check_service():
    folder = HERE / "service"
    summary = read_json(folder / "summary.json")
    source_rows = rows(ROOT / "data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv")
    index = {}
    for row in source_rows:
        day = row["service_date"]
        midnight = datetime.fromisoformat(day)
        def minutes(value):
            return None if not value else (datetime.fromisoformat(value) - midnight).total_seconds() / 60
        key = (day, row["vehId"], row["routeSeq"], int(row["staOrder"]))
        value = (minutes(row["arrivalDate"]), minutes(row["depatureDate"]))
        assert key not in index or index[key] == value
        index[key] = value
    states = Counter()
    main = {}
    count = 0
    with (folder / "hospital_roundtrip_scenarios.csv").open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            count += 1
            states[row["status"]] += 1
            origin_order, final_order = (1, 124) if row["origin"] == "bio_valley" else (61, 61)
            key = (row["service_date"], row["outbound_vehicle"], row["outbound_route_sequence"])
            assert index[(*key, origin_order)][1] == float(row["outbound_departure_min"])
            assert index[(*key, int(row["arrival_stop_order"]))][0] == float(row["hospital_stop_arrival_min"])
            if row["status"] == "recorded_roundtrip_candidate":
                back = (row["service_date"], row["return_vehicle"], row["return_route_sequence"])
                assert index[(*back, int(row["return_stop_order"]))][1] == float(row["return_departure_min"])
                assert index[(*back, final_order)][0] == float(row["return_origin_arrival_min"])
                assert float(row["return_departure_min"]) >= float(row["ready_at_return_stop_min"])
            if int(row["assumed_each_walk_min"]) == 10 and int(row["assumed_visit_min"]) == 60:
                main.setdefault(row["origin"], Counter())[row["status"]] += 1
    assert count == summary["visits"]["scenario_rows"]
    assert states == summary["visits"]["scenario_status"]
    for declared in summary["visits"]["main_scenario_10min_walk_60min_visit"]:
        observed = main[declared["origin"]]
        assert sum(observed.values()) == declared["recorded_outbound_slots"]
        assert observed["recorded_roundtrip_candidate"] == declared["recorded_roundtrip_candidates"]
        assert observed["hours_unknown"] == declared["unknown_hours_slots"]
    return {"source_event_rows": len(source_rows), "scenario_rows_linked_to_actual_vehicle_events": count,
            "scenario_statuses": dict(states), "main_scenario_by_origin": {key: dict(value) for key, value in main.items()}}


def check_demand():
    folder = HERE / "demand"
    summary = read_json(folder / "summary.json")["counts"]
    od = rows(folder / "town_od_20261114.csv")
    keys = [tuple(r[k] for k in ("service_date", "origin_province", "origin_city", "origin_town",
                                 "destination_province", "destination_city", "destination_town")) for r in od]
    assert len(keys) == len(set(keys)) == summary["od"]["OD_rows"]
    assert {r["service_date"] for r in od} == {"2026-11-14"}
    assert all(r["h404_specific"] == "False" and r["time_grain"] == "whole_day" for r in od)
    complete = set()
    for page_check in summary["od"]["page_checks"]:
        selected = [r for r in od if r["origin_town"] == page_check["selected_town"]]
        assert len(selected) == page_check["OD_rows"]
        if page_check["pages_expected"] is None:
            assert not selected and page_check["pages_acquired"] == 0
            assert page_check["reported_trips"] is None and page_check["displayed_total"] is None
            assert not page_check["complete_visible_pages"]
            continue
        total = sum(int(r["reported_trips"]) for r in selected)
        assert total == page_check["reported_trips"]
        if page_check["complete_visible_pages"]:
            assert total == page_check["displayed_total"]
            assert page_check["pages_acquired"] == page_check["pages_expected"]
            complete.add(page_check["selected_town"])
        else:
            assert page_check["pages_acquired"] < page_check["pages_expected"]
            assert total <= page_check["displayed_total"]
    ranking = rows(folder / "outbound_od_demand_ranking.csv")
    assert len(ranking) == summary["od"]["outbound_reported_OD_rows"]
    assert all(r["origin_town"] in complete for r in ranking)
    assert len(ranking) == sum(r["origin_town"] in complete for r in od)
    for town, expected in (("남양읍", 220), ("마도면", 99)):
        control = [r for r in od if r["origin_town"] == town and r["destination_city"] == "수원시" and r["destination_town"] == "서둔동"]
        assert len(control) == 1 and int(control[0]["reported_trips"]) == expected
    raw = rows(ROOT / "data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24.csv")
    vehicle_groups = defaultdict(list)
    for row in raw:
        vehicle_groups[(row["service_date"], row["vehId"], row["routeSeq"])].append(row)
    code4 = sum(any(r["density"] == "4" for r in group) for group in vehicle_groups.values())
    assert len(vehicle_groups) == summary["crowding"]["gbis_vehicle_run_groups"]
    assert code4 == summary["crowding"]["gbis_groups_with_max4"]
    return {"OD_rows": len(od), "complete_origin_towns": sorted(complete), "ranking_rows": len(ranking),
            "old_OD_positive_controls": 2, "vehicle_groups_recalculated": len(vehicle_groups),
            "groups_with_density_code4": code4, "measured_passenger_waiting_rows": 0}


def main():
    checks = {name: check_module(name) for name in ("demand", "service", "population_walk")}
    checks["population_walking_recalculated"] = check_population_walking()
    checks["service_vehicle_legs_recalculated"] = check_service()
    checks["demand_scope_and_vehicle_group_recalculated"] = check_demand()
    source = read_json(HERE / "map_source_verification.json")
    assert source["counts"]["clip_grids"] == source["population_rows_checked"] == 2137
    assert source["stops_checked"] == 1934
    assert source["ngii"]["priority_age_status"] == {"published": 41, "suppressed": 53, "blank_in_source": 36}
    checks["independent_map_source_check"] = {
        "grids": source["geometries_checked"], "stops": source["stops_checked"],
        "population_rows": source["population_rows_checked"],
        "note": "Stored result of separately executed verify_map.py; routing was not rerun by this command.",
    }
    result = {"status": "PASS", "verified_at_utc": datetime.now(timezone.utc).isoformat(), "checks": checks,
              "limits": "PASS verifies files and stated calculations. It does not verify real passenger waiting, denied boarding, field passage or policy effects."}
    (HERE / "integration_verification.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
