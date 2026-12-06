"""Match each observed arrival to the next recorded departure in each direction."""
import csv
from bisect import bisect_left
from collections import Counter
from datetime import datetime
from pathlib import Path


HERE = Path(__file__).resolve().parent
DAYS = ("2026-11-21", "2026-11-24")


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def event_times(rows, day, route, stop, order, time_field):
    return sorted(
        datetime.fromisoformat(row[time_field])
        for row in rows
        if row["requested_service_date"] == day and row["routeId"] == route
        and row["stationId"] == stop and row["staOrder"] == order
        and row[time_field]
    )


def main():
    h404 = read_csv(HERE.parents[1] / "transit/schedules/"
                    "gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.csv")
    local = read_csv(HERE / "gbis_bio_valley_connections_20261121_22_24.csv")
    origin = "233000297"
    destination = "233000295"
    matches = []
    for day in DAYS:
        h404_arrivals = event_times(h404, day, "233000378", destination, "124", "arrivalDate")
        h404_departures = event_times(h404, day, "233000378", origin, "1", "depatureDate")
        for route in ("241244011", "241244012"):
            order = {"241244011": "42", "241244012": "62"}[route]
            local_arrivals = event_times(local, day, route, origin, order, "arrivalDate")
            local_departures = event_times(local, day, route, origin, order, "depatureDate")
            for in_route, out_route, from_stop, arrivals, departures in (
                ("233000378", route, destination, h404_arrivals, local_departures),
                (route, "233000378", origin, local_arrivals, h404_departures),
            ):
                for arrival in arrivals:
                    index = bisect_left(departures, arrival)
                    departure = departures[index] if index < len(departures) else None
                    minutes = (departure - arrival).total_seconds() / 60 if departure else None
                    matches.append({
                        "service_date": day,
                        "arrival_route_id": in_route,
                        "departure_route_id": out_route,
                        "arrival_station_id": from_stop,
                        "departure_station_id": origin,
                        "recorded_arrival_kst": arrival.isoformat(sep=" ", timespec="minutes"),
                        "next_recorded_departure_kst": (
                            departure.isoformat(sep=" ", timespec="minutes") if departure else ""
                        ),
                        "vehicle_event_interval_min": int(minutes) if minutes is not None else "",
                        "event_match_status": (
                            "no_later_departure_in_archive" if minutes is None else
                            "same_minute_order_unknown" if minutes == 0 else "later_departure"
                        ),
                    })
    with (HERE / "gbis_bio_valley_vehicle_connections_20261121_24.csv").open(
        "w", encoding="utf-8-sig", newline=""
    ) as handle:
        writer = csv.DictWriter(handle, fieldnames=list(matches[0]))
        writer.writeheader()
        writer.writerows(matches)
    print(Counter(row["event_match_status"] for row in matches))


if __name__ == "__main__":
    main()
