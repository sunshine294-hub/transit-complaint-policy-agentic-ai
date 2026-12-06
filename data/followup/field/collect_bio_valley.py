"""Download GBIS archive records for 20-3 and 20-4 at the H404 Bio Valley terminal."""
import csv
import json
from pathlib import Path

import requests
import truststore


HERE = Path(__file__).resolve().parent
BASE = "https://m.gbis.go.kr/api/"
ROUTES = {"241244011": "20-3", "241244012": "20-4"}
STATION = "233000297"
DAYS = ("2026-11-21", "2026-11-22", "2026-11-24")
EVENT_FIELDS = ("routeId", "stationId", "staOrder", "infotm", "runSeq", "routeSeq",
                "arrivalDate", "depatureDate", "RArrivalDate")


def fetch(session, endpoint, **params):
    response = session.get(BASE + endpoint, params=params, timeout=18)
    response.raise_for_status()
    return response.url, response.json()


def main():
    truststore.inject_into_ssl()
    responses, records = [], []
    with requests.Session() as session:
        for route_id, route_name in ROUTES.items():
            url, payload = fetch(session, "routeStations", routeId=route_id)
            responses.append({"url": url, "payload": payload})
            stops = payload["records"]
            selected = [s for s in stops if str(s["stationId"]) == STATION]
            if not selected:
                print(f"{route_name}: no exact station ID in route inventory")
            for stop in selected:
                sequence = str(stop["stationSeq"])
                for date in DAYS:
                    url, payload = fetch(session, "pastArrival", routeId=route_id,
                                         stationId=STATION, staOrder=sequence, sDay=date)
                    responses.append({"url": url, "payload": payload})
                    response = payload["response"]
                    events = (response.get("msgBody") or {}).get("pastArrivalList") or []
                    print(route_name, date, sequence, response["msgHeader"], len(events))
                    for event in events:
                        assert str(event["stationId"]) == STATION
                        assert str(event["staOrder"]) == sequence
                        assert str(event["routeId"]) == route_id
                        assert str(event["infotm"]) == date.replace("-", "")
                        records.append({"requested_service_date": date, "route_name": route_name,
                                        **{key: event.get(key) for key in EVENT_FIELDS}})
    with (HERE / "gbis_bio_valley_connections_20261121_22_24.jsonl").open(
        "w", encoding="utf-8", newline="\n"
    ) as file:
        for response in responses:
            file.write(json.dumps(response, ensure_ascii=False) + "\n")
    with (HERE / "gbis_bio_valley_connections_20261121_22_24.csv").open(
        "w", encoding="utf-8-sig", newline=""
    ) as file:
        writer = csv.DictWriter(file, fieldnames=("requested_service_date", "route_name", *EVENT_FIELDS))
        writer.writeheader()
        writer.writerows(records)


if __name__ == "__main__":
    main()
