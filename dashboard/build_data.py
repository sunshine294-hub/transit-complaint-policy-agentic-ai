"""Build the offline H404 dashboard data from the checked-in source snapshots."""

import csv
import json
from datetime import date, datetime
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


DASHBOARD = Path(__file__).resolve().parent
DATA = DASHBOARD.parent / "data"
CAPSTONE = DATA / "capstone"
ROUTE_ID = "233000378"
STCIS_ROUTE_ID = "41111014"
ROUTE_NAME = "H404"
TURN_SEQUENCE = 61
PASS_THROUGH = "277103124"
HOURS = [*range(4, 24), *range(4)]
DAYS = ("weekday", "saturday", "sunday", "holiday")
SCHEDULE = DATA / "transit/schedules/h404_published_terminal_departures_20260801.csv"
ONBOARD = DATA / "ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv"
BOARDINGS = DATA / "ridership/gits_2026-10_h404_400_400a_route_hourly.xlsx"


def expect(condition, message):
    if not condition:
        raise ValueError(message)


def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        yield from csv.DictReader(source)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def find_capstone(name):
    matches = list(CAPSTONE.rglob(name))
    expect(len(matches) == 1, f"Expected one capstone file named {name}, got {matches}")
    return matches[0]


def local_link(path):
    return "../" + path.relative_to(DATA.parent).as_posix()


def day_type(day):
    return {5: "saturday", 6: "sunday"}.get(day.weekday(), "weekday")


def minutes(time):
    hour, minute = map(int, time.split(":"))
    return hour * 60 + minute


def read_route():
    source = find_capstone("route_stations.csv")
    rows = [row for row in csv_rows(source) if row["routeId"] == ROUTE_ID]
    stops = []
    for row in sorted(rows, key=lambda row: int(row["stationSeq"])):
        sequence = int(row["stationSeq"])
        expect(row["routeName"] == ROUTE_NAME, f"Incorrect route name at {sequence}")
        expect(row["turnSeq"] == str(TURN_SEQUENCE), f"Incorrect turn sequence at {sequence}")
        expect((row["turnYn"] == "Y") == (sequence == TURN_SEQUENCE), f"Incorrect turn marker at {sequence}")
        if sequence == TURN_SEQUENCE:
            direction = "turn"
        else:
            direction = "up" if sequence < TURN_SEQUENCE else "down"
        stops.append({
            "id": row["stationId"],
            "sequence": sequence,
            "name": row["stationName"],
            "lat": float(row["y"]),
            "lon": float(row["x"]),
            "boardable": row["stationId"] != PASS_THROUGH,
            "direction": direction,
        })
    expect([stop["sequence"] for stop in stops] == list(range(1, 125)), "Incomplete route sequence")
    expect(len({stop["id"] for stop in stops}) == len(stops), "Duplicate H404 route station IDs")
    expect(all(36 < stop["lat"] < 38 and 126 < stop["lon"] < 128 for stop in stops), "Invalid coordinates")
    return {
        "id": ROUTE_ID,
        "name": ROUTE_NAME,
        "turnSequence": TURN_SEQUENCE,
        "sourceFile": local_link(source),
        "stops": stops,
    }


def read_schedule(stops):
    rows = list(csv_rows(SCHEDULE))
    expect(len(rows) == 44, "Expected 44 published terminal departures")
    expect(all(row["route_id"] == ROUTE_ID and row["route_name"] == ROUTE_NAME for row in rows),
           "Unexpected route in published schedule")
    applicability = {(row["valid_from"], row["source_url"], *(row[day] for day in DAYS)) for row in rows}
    expect(len(applicability) == 1, "Inconsistent schedule applicability")
    valid_from, source_url, *service_days = applicability.pop()
    terminals = []
    for direction, stop in (("up", stops[0]), ("down", stops[TURN_SEQUENCE - 1])):
        departures = [row for row in rows if row["terminal_stop_id"] == stop["id"]]
        departures.sort(key=lambda row: int(row["source_table_row"]))
        expect([int(row["source_table_row"]) for row in departures] == list(range(1, 23)),
               f"Incomplete published departure rows for {stop['id']}")
        expect(len({(row["terminal_name"], row["toward_terminal"]) for row in departures}) == 1,
               f"Inconsistent terminal descriptions for {stop['id']}")
        times = [datetime.strptime(row["departure_time"], "%H:%M").time() for row in departures]
        expect(times == sorted(set(times)), f"Unordered published departures for {stop['id']}")
        terminal = departures[0]
        terminals.append({
            "stopId": stop["id"],
            "direction": direction,
            "name": terminal["terminal_name"],
            "toward": terminal["toward_terminal"],
            "departures": [{"time": row["departure_time"], "note": row["note"]} for row in departures],
        })
    return {
        "validFrom": valid_from,
        "sourceUrl": source_url,
        "sourceFile": local_link(SCHEDULE),
        "serviceDays": [day for day, flag in zip(DAYS, service_days) if flag == "1"],
        "terminals": terminals,
    }


def read_ridership(stops):
    records = {}
    for row in csv_rows(ONBOARD):
        expect(row["stcis_route_id"] == STCIS_ROUTE_ID and row["route_number"] == ROUTE_NAME,
               "Unexpected route in STCIS data")
        service_date = row["service_date"]
        expect(row["day_type"] == day_type(date.fromisoformat(service_date)), f"Invalid weekday for {service_date}")
        sequence = int(row["stcis_stop_sequence"])
        expect(0 <= sequence < len(stops), f"Invalid STCIS stop sequence {sequence}")
        stop = stops[sequence]
        stcis_name = row["stcis_stop_name"]
        expect(stcis_name == stop["name"] or (
            stop["id"] == PASS_THROUGH and stcis_name == "벌터교차로(미정차)"
        ), f"GBIS/STCIS stop mismatch at {sequence + 1}: {stcis_name}")
        hour = int(row["hour"])
        people = int(row["onboard_reported_people"])
        key = (service_date, sequence, hour)
        expect(hour in HOURS and people >= 0 and key not in records, f"Invalid STCIS value at {key}")
        records[key] = people
    dates = sorted({key[0] for key in records})
    expect(dates == ["2026-10-16", "2026-10-17", "2026-10-18"], "Unexpected STCIS sample dates")
    expect(len(records) == len(dates) * len(stops) * len(HOURS), "Incomplete STCIS grid")
    return {
        "routeId": STCIS_ROUTE_ID,
        "sourceUrl": "https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P",
        "sourceFile": local_link(ONBOARD),
        "hours": HOURS,
        "dates": [{
            "date": service_date,
            "dayType": day_type(date.fromisoformat(service_date)),
            "sourceFile": local_link(ONBOARD.with_name(f"stcis_h404_onboard_{service_date}.source.html")),
            "values": [[records[(service_date, sequence, hour)] for hour in HOURS] for sequence in range(len(stops))],
        } for service_date in dates],
    }


def read_boardings():
    # This archived workbook has one worksheet with shared-string and numeric cells.
    ns = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with ZipFile(BOARDINGS) as workbook:
        strings = [
            "".join(node.text or "" for node in item.findall(".//x:t", ns))
            for item in ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
        ]
        sheet = ElementTree.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
    rows = {}
    for row in sheet.findall("./x:sheetData/x:row", ns):
        number = row.attrib["r"]
        cells = {}
        for cell in row.findall("./x:c", ns):
            value = cell.findtext("./x:v", namespaces=ns)
            if value is not None:
                column = cell.attrib["r"].removesuffix(number)
                cells[column] = strings[int(value)] if cell.attrib.get("t") == "s" else value
        rows[number] = cells
    expect([rows["3"].get(key) for key in ("A", "B", "D", "F", "G", "N", "O")] ==
           ["년도", "월", "노선", "일시", "시간", "승차", "하차"] and rows["2"]["N"] == "전체통행",
           "Unexpected GITS workbook header")
    samples = (
        ("weekday", "평일", "수요일"),
        ("saturday", "주말", "토요일"),
    )
    expected_days = {source_day for _, source_day, _ in samples}
    records = {}
    for row in rows.values():
        if row.get("D") != ROUTE_NAME:
            continue
        expect(float(row["A"]) == 2026 and float(row["B"]) == 10 and row["F"] in expected_days,
               "Unexpected H404 GITS period or day type")
        hour = int(row["G"][:2])
        key = (row["F"], hour)
        expect(hour in HOURS and row["G"] == f"{hour:02d}시~{hour + 1:02d}시" and key not in records,
               f"Invalid H404 GITS hour at {key}")
        boardings, alightings, total = (float(row[column]) for column in ("N", "O", "P"))
        expect(all(value.is_integer() and value >= 0 for value in (boardings, alightings))
               and boardings + alightings == total, f"Invalid H404 GITS trip counts at {key}")
        records[key] = {"boardings": int(boardings), "alightings": int(alightings)}
    expect({source_day for source_day, _ in records} == expected_days, "Incomplete GITS day types")
    return {
        "month": "2026-10",
        "sourceUrl": "https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/passengersByRoute.do",
        "sourceFile": local_link(BOARDINGS),
        "hours": HOURS,
        "days": [{
            "dayType": day,
            "sourceDay": source_day,
            "representativeDay": representative_day,
            "values": [records.get((source_day, hour)) for hour in HOURS],
        } for day, source_day, representative_day in samples],
    }


def read_observation_coverage():
    dates = []
    for source in sorted(CAPSTONE.rglob("H404_위치로그_*.csv")):
        rows = list(csv_rows(source))
        start = min(datetime.fromisoformat(row["ts"]) for row in rows)
        end = max(datetime.fromisoformat(row["ts"]) for row in rows)
        expect(start.date() == end.date(), f"Unexpected date range in {source.name}")
        dates.append({
            "date": start.date().isoformat(),
            "dayType": day_type(start.date()),
            "start": start.time().isoformat(),
            "end": end.time().isoformat(),
            "rows": len(rows),
            "sources": sorted({row["source"] for row in rows}),
        })
    expect(len(dates) == 9, "Expected nine H404 position log days")
    return {"dates": dates, "rows": sum(day["rows"] for day in dates)}


def read_connections(stops):
    source = find_capstone("H404_정류소별_경유노선_긴형식.csv")
    stop_ids = {stop["id"] for stop in stops if stop["boardable"]}
    routes = {}
    for row in csv_rows(source):
        stop_id = row["stationId"]
        route_id = row["경유노선ID"]
        order = row["해당노선내순번"].strip()
        if stop_id not in stop_ids or route_id == ROUTE_ID or not order.isdigit():
            continue
        route = routes.setdefault(route_id, {"name": row["노선명"], "stops": {}})
        route["stops"].setdefault(stop_id, set()).add(int(order))
    for route in routes.values():
        route["stops"] = {stop: sorted(order) for stop, order in route["stops"].items()}
    return {
        "routes": list(routes.values()),
        "sourceFile": local_link(source),
    }


def read_model(schedule):
    ui = read_json(find_capstone("ui_data.json"))
    runtime = ui["runtime"]
    baseline = ui["scen"]["S0"]
    candidate = read_json(find_capstone("scn_S4.json"))
    minimal_change = read_json(find_capstone("scn_S6.json"))
    scheduled_up, scheduled_down = schedule["terminals"]
    expect([minutes(time) for time in baseline["up"]] == [
        minutes(row["time"]) for row in scheduled_up["departures"]
    ], "Historical baseline no longer matches outbound published departures")
    terminal_turn = candidate["rules"]["turn"]
    down_minutes = list(candidate["rules"]["morning_dn"])
    # The capstone's build() ends the last two outbound runs at Suwon so that
    # those vehicles can start the next morning there. Published notes differ.
    morning_vehicles = candidate["rules"]["n_suwon_start"]
    for time in baseline["up"][:-morning_vehicles]:
        departure = minutes(time)
        down_minutes.append(round(departure + runtime["up"]["median"][str(departure // 60)] + terminal_turn))
    built_down = [f"{time // 60}:{time % 60:02d}" for time in sorted(down_minutes)]
    return {
        "runtime": runtime,
        "simulation": {"demand": ui["demand"], "cal": ui["cal"]},
        "scenarios": {
            "S0": {**baseline, "dn": built_down, "dnPublished": [row["time"] for row in scheduled_down["departures"]]},
            "S4": candidate,
            "S6": minimal_change,
        },
        "discomfort": read_json(find_capstone("불편지수_결과.json")),
        "hourlyDiscomfort": read_json(find_capstone("시간대별_불편지수.json")),
        "validation": read_json(find_capstone("검증결과.json")),
        "reportFile": local_link(DASHBOARD.parent / "plan/H404_최종보고서 (1).pdf"),
    }


def build():
    route = read_route()
    schedule = read_schedule(route["stops"])
    return {
        "route": route,
        "schedule": schedule,
        "ridership": read_ridership(route["stops"]),
        "boardings": read_boardings(),
        "observations": read_observation_coverage(),
        "connections": read_connections(route["stops"]),
        "model": read_model(schedule),
        "sources": {
            "route": "../data/capstone/README.md",
            "schedule": "../data/transit/schedules/README.md",
            "ridership": "../data/ridership/README.md",
            "observations": "../data/capstone/README.md",
        },
    }


if __name__ == "__main__":
    data = build()
    content = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (DASHBOARD / "h404-data.js").write_text(
        "// Generated by build_data.py from the local H404 source snapshots.\n"
        f"globalThis.H404_DATA = {content};\n"
        'if (typeof module === "object" && module.exports) module.exports = globalThis.H404_DATA;\n',
        encoding="utf-8", newline="\n",
    )
