import csv
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SERVICE = ROOT / "service"
REGISTRY = SERVICE / "manse_route_registry_20261125"
OPERATIONS = SERVICE / "manse_all_routes_20261125"
SCHEDULES = SERVICE / "manse_public_schedules_20261125"
SEATS = SERVICE / "manse_seat_history_20261125"
CARD = ROOT / "card" / "manse_all_routes_20261125"


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)


def main():
    registry = list(rows(REGISTRY / "manse_route_coverage.csv"))
    query_count, pass_count, event_count, no_records = (Counter() for _ in range(4))
    query_keys = set()
    for name in ("gbis_district", "gbis_mobile_delta"):
        for row in rows(OPERATIONS / f"{name}_2026-11-24_coverage.csv"):
            assert row["service_date"] == "2026-11-24"
            route_id = row["route_id"]
            key = (route_id, row["station_id"], row["stop_sequence"])
            assert key not in query_keys
            query_keys.add(key)
            query_count[route_id] += 1
            pass_count[route_id] += name == "gbis_mobile_delta"
            event_count[route_id] += int(row["event_count"])
            no_records[route_id] += row["status"] == "no_records_returned"

    gits = {
        row["route_id"]: row
        for row in rows(CARD / "gits_route_month_coverage.csv")
        if row["year_month"] == "2026-11"
    }
    card_rows = Counter(
        row["route_id"] for row in rows(CARD / "gits_route_hour_2026-10_to_11.csv")
        if row["year_month"] == "2026-11" and row["route_id"]
    )
    schedule_refs = {
        row["route_id"]: row["workspace_file"]
        for row in rows(SCHEDULES / "operator_latest_timetable_by_route.csv")
        if row["workspace_file"]
    }
    schedule_refs["241003980"] = (OPERATIONS / "hwaseong_airport_8822_official.pdf").relative_to(ROOT.parents[1]).as_posix()
    schedule_refs["241003550"] = (OPERATIONS / "hwaseong_airport_8835_official.pdf").relative_to(ROOT.parents[1]).as_posix()
    seat_rows = {
        row["route_id"]: int(row["matched_source_rows"])
        for row in rows(SEATS / "manse_seated_route_coverage.csv")
    }
    ledger_files = Counter(row["route_id"] for row in rows(SEATS / "manse_seated_bus_ledger_member_index.csv"))
    result = []
    for row in sorted(registry, key=lambda record: record["route_id"]):
        route_id = row["route_id"]
        result.append({
            "route_id": route_id,
            "route_name": row["route_name"],
            "gbis_route_admin": row["route_admin_name"],
            "full_route_stop_sequences": row["mobile_counts"],
            "gbis_district_queried_20261124": query_count[route_id],
            "gbis_district_pass_point_queries_20261124": pass_count[route_id],
            "gbis_events_20261124": event_count[route_id],
            "gbis_no_records_responses_20261124": no_records[route_id],
            "gits_202611_mapped_hour_rows": card_rows[route_id],
            "gits_202611_query_status": gits.get(route_id, {}).get("query_status", "outside_gits_scope"),
            "gits_202611_identity_status": gits.get(route_id, {}).get("identity_status", ""),
            "latest_verified_operator_pdf": schedule_refs.get(route_id, ""),
            "seated_bus_history_rows_202601_to_10": seat_rows[route_id],
            "seated_bus_ledger_files_202601_to_10": ledger_files[route_id],
        })

    assert len(result) == len({row["route_id"] for row in result}) == 157
    assert len(query_keys) == 8051 and sum(pass_count.values()) == 78
    assert sum(event_count.values()) == 109366 and len(card_rows) == 145
    assert sum(card_rows.values()) == 3995 and sum(ledger_files.values()) == 3648
    assert sum(seat_rows.values()) == 2912845
    assert {r for r, count in seat_rows.items() if count} == set(ledger_files)
    with (ROOT / "manse_all_route_data_coverage_20261125.csv").open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=result[0])
        writer.writeheader()
        writer.writerows(result)


if __name__ == "__main__":
    main()
