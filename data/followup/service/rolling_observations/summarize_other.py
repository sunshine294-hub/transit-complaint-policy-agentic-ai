"""Summarize departure records at each selected point, keeping coverage explicit."""

import csv
from collections import defaultdict
from datetime import date, datetime, timedelta
from statistics import median

from collect_daily import (
    FIRST_DAY, HERE, KST, LAST_DAY, PUBLIC_LOOKBACK_DAYS, TARGET_FILES,
    archive_path, each_day, key_of, latest_completed_day, parameters, read_archive, read_targets,
    verify_response,
)
from gbis_records import observation_key, response_parts, service_timestamp


RETROSPECTIVE_START = date(2026, 11, 19)
PILOT_DAY = date(2026, 11, 24)
WEEKDAYS = ("월", "화", "수", "목", "금", "토", "일")
POINT_FIELDS = ("route_id", "route_name", "direction", "station_id", "station_name", "stop_sequence")
UNRESOLVED_STATUSES = {
    "pending", "request_error", "invalid_response", "other_source_status",
    "outside_public_retry_window",
}


def departure_metrics(response, service_day):
    status, _, events, _ = response_parts(response)
    if status != "events_returned":
        return status, [], []
    if verify_response(response).get("error"):
        return "invalid_response", [], []
    departures = []
    seen = set()
    invalid_departure = False
    for event in events:
        value = event.get("depatureDate")
        if not value:
            continue
        time = service_timestamp(value, service_day)
        if time is None:
            invalid_departure = True
            continue
        observation = observation_key(event)
        if observation is not None:
            key = observation, time
            if key in seen:
                continue
            seen.add(key)
        departures.append(time)
    if not departures:
        return "invalid_response" if invalid_departure else "events_without_departure", [], []
    departures.sort()
    gaps = [(b - a).total_seconds() / 60 for a, b in zip(departures, departures[1:])]
    return "departures_observed", departures, gaps


def write_csv(path, rows):
    pending = path.with_suffix(".writing")
    with pending.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    pending.replace(path)


def retrospective_archive(folder):
    records = read_archive(
        folder / f"gbis_other_routes_{RETROSPECTIVE_START}_to_{PILOT_DAY}.jsonl"
    )
    history = HERE.parent / "manse_all_routes_20261125"
    for scope in ("district", "mobile_delta"):
        for key, row in read_archive(history / f"gbis_{scope}_{PILOT_DAY}.jsonl").items():
            records.setdefault(key, row)
    return records


def main():
    folder = HERE / "other_routes"
    historical_records = retrospective_archive(folder)
    targets = read_targets(TARGET_FILES["other_routes"])
    now = datetime.now(KST)
    completed_day = latest_completed_day(now)
    earliest_public_day = now.date() - timedelta(days=PUBLIC_LOOKBACK_DAYS)
    daily = []
    grouped = defaultdict(list)
    days = [*each_day(RETROSPECTIVE_START, PILOT_DAY), *each_day(FIRST_DAY, LAST_DAY)]
    for day in days:
        if day <= PILOT_DAY:
            records = historical_records
            period = "retrospective"
        else:
            records = read_archive(archive_path("other_routes", day))
            period = "prospective"
        for target in targets:
            key = key_of(parameters(target, day))
            status, departures, gaps = departure_metrics(records.get(key), day)
            if status == "pending":
                if day > completed_day:
                    status = "not_due"
                elif day < earliest_public_day:
                    status = "outside_public_retry_window"
            identity = {field: target.get(field, "") for field in POINT_FIELDS}
            row = {
                **identity,
                "service_date": day.isoformat(),
                "weekday": WEEKDAYS[day.weekday()],
                "period": "pilot" if day == PILOT_DAY else period,
                "status": status,
                "recorded_departures": len(departures) if departures else "",
                "first_recorded_departure": departures[0].isoformat(sep=" ") if departures else "",
                "last_recorded_departure": departures[-1].isoformat(sep=" ") if departures else "",
                "headway_samples": len(gaps) if departures else "",
                "median_recorded_headway_minutes": round(median(gaps), 2) if gaps else "",
                "max_recorded_headway_minutes": round(max(gaps), 2) if gaps else "",
            }
            daily.append(row)
            grouped[(*identity.values(), period, row["weekday"])].append(row)

    weekday_rows = []
    for key, records in sorted(grouped.items()):
        observed = [r for r in records if r["status"] == "departures_observed"]
        available_gaps = [r["max_recorded_headway_minutes"] for r in observed if r["max_recorded_headway_minutes"] != ""]
        weekday_rows.append({
            **dict(zip((*POINT_FIELDS, "period", "weekday"), key)),
            "target_days": len(records),
            "not_due_days": sum(r["status"] == "not_due" for r in records),
            "days_with_departures": len(observed),
            "days_with_no_records_returned": sum(r["status"] == "no_records_returned" for r in records),
            "days_with_events_but_no_departure": sum(r["status"] == "events_without_departure" for r in records),
            "unresolved_due_days": sum(r["status"] in UNRESOLVED_STATUSES for r in records),
            "recorded_departures": sum(r["recorded_departures"] for r in observed) if observed else "",
            "max_recorded_headway_minutes": max(available_gaps) if available_gaps else "",
        })
    write_csv(folder / "point_day_observations.csv", daily)
    write_csv(folder / "point_weekday_observations.csv", weekday_rows)
    print(f"Other routes: {len(targets)} points, {len(daily)} calendar rows; "
          f"{sum(r['period'] == 'prospective' and r['status'] == 'departures_observed' for r in daily)} future-window point-days observed.")


if __name__ == "__main__":
    main()
