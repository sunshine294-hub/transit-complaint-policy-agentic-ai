"""Extract observed crowding and published passenger counts at their source grain."""

from collections import Counter, defaultdict
from datetime import datetime
from hashlib import sha256
from pathlib import Path
import csv
import json
import re

from bs4 import BeautifulSoup
from openpyxl import load_workbook


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[3]
FOLLOWUP = DATA / "followup"
CARD = FOLLOWUP / "card" / "new_public_20261125"
GBIS = FOLLOWUP / "service" / "new_public_20261125"
DAYS = ("2026-11-14", "2026-11-21")
HOURS = [f"{hour:02d}" for hour in range(24)]
SITES = {
    "1": ("60023", "233000297"),
    "28": ("55840", "233000614"),
    "61": ("02985", "201000592"),
    "95": ("55841", "233000615"),
    "124": ("60022", "233000295"),
}


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def write_csv(name, fields, rows):
    with (HERE / name).open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def read_gits_saturday(path, month):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook["PassengersByRoute"]
        sheet.reset_dimensions()
        rows = list(sheet.values)
    finally:
        workbook.close()
    assert rows[2][:7] == (
        "년도", "월", "지역", "노선", "시•종점 (출발•도착지점)", "일시", "시간",
    )
    result = {}
    for year, source_month, _, route, _, day_type, band, *counts in rows[3:]:
        if route != "H404" or day_type != "주말":
            continue
        assert f"{int(year):04d}-{int(source_month):02d}" == month
        start, end = re.fullmatch(r"(\d{2})시~(\d{2})시", band).groups()
        assert int(end) == int(start) + 1
        assert all(value is not None and int(value) == float(value) and int(value) >= 0
                   for value in counts)
        (single_board, single_alight, single_total, transfer_board, transfer_alight,
         transfer_total, board, alight, total) = map(int, counts)
        assert (single_total, transfer_total, board, alight, total) == (
            single_board + single_alight, transfer_board + transfer_alight,
            single_board + transfer_board, single_alight + transfer_alight, board + alight,
        )
        assert start not in result
        result[start] = {"boardings": board, "alightings": alight,
                         "transfer_boardings": transfer_board}
    assert result
    return result


def build_gits():
    sources = {
        "2026-10": DATA / "ridership/gits_2026-10_h404_400_400a_route_hourly.xlsx",
        "2026-11": CARD / "gits_2026-11_h404_400_400a_route_hourly.source.xlsx",
    }
    records = {month: read_gits_saturday(path, month) for month, path in sources.items()}
    rows = []
    summaries = {}
    for month, data in records.items():
        for hour in HOURS:
            values = data.get(hour)
            rows.append(dict(year_month=month, day_type="representative_saturday",
                             hour_start_kst=hour, published=values is not None,
                             **(values or {}), source_file=sources[month].relative_to(DATA).as_posix()))
        summaries[month] = {
            "published_hours": len(data),
            "totals": {field: sum(values[field] for values in data.values())
                       for field in ("boardings", "alightings", "transfer_boardings")},
            "top_boarding_hours": sorted(data.items(), key=lambda item: -item[1]["boardings"])[:5],
        }
    write_csv("gits_h404_saturday_hour_202610_11.csv",
              ("year_month", "day_type", "hour_start_kst", "published", "boardings",
               "alightings", "transfer_boardings", "source_file"), rows)
    return summaries


def build_gbis_and_stcis():
    history = read_csv(GBIS / "gbis_h404_2026-11-08_to_2026-11-24.csv")
    coverage = read_csv(GBIS / "gbis_h404_2026-11-08_to_2026-11-24_coverage.csv")
    card = read_csv(CARD / "stcis_h404_corridor_stop_hour_2026-11-08_to_14.csv")
    card_coverage = read_csv(CARD / "stcis_station_day_query_coverage.csv")
    card_hours = {(row["service_date"], row["ars"], row["hour"]): row for row in card}
    card_days = {(row["service_date"], row["ars"]): row["query_status"] for row in card_coverage}
    assert len(card_hours) == len(card)
    assert len(card_days) == len(card_coverage)
    query = {(row["service_date"], row["stop_sequence"]): row for row in coverage}
    assert len(query) == len(coverage)

    event_counts = defaultdict(Counter)
    density_by_day = defaultdict(Counter)
    density_by_trip = defaultdict(Counter)
    event_keys = set()
    time_bounds = {}
    for row in history:
        day = row["service_date"]
        if day not in DAYS:
            continue
        assert row["routeId"] == "233000378"
        sequence = row["staOrder"]
        key = (day, row["vehId"], row["routeSeq"], sequence)
        assert key not in event_keys
        event_keys.add(key)
        station_order = int(sequence)
        direction = (
            "toward_suwon" if station_order < 61 else
            "toward_bio_valley" if station_order > 61 else "suwon_turnaround"
        )
        code = row["density"]
        density_by_day[day][code] += 1
        trip_key = (*key[:3], direction)
        density_by_trip[trip_key][code] += 1
        timestamp = datetime.fromisoformat(row["RArrivalDate"])
        first, last = time_bounds.get(trip_key, (timestamp, timestamp))
        time_bounds[trip_key] = (min(first, timestamp), max(last, timestamp))
        if sequence in SITES:
            assert row["stationId"] == SITES[sequence][1]
            event_counts[day, sequence, f"{timestamp.hour:02d}"][code] += 1

    trip_rows = []
    for (day, vehicle, route_sequence, direction), counts in sorted(density_by_trip.items()):
        first, last = time_bounds[day, vehicle, route_sequence, direction]
        trip_rows.append(dict(service_date=day, gbis_vehicle_id=vehicle,
                              gbis_route_sequence=route_sequence, section=direction,
                              first_recorded_time_kst=first.isoformat(sep=" ", timespec="minutes"),
                              last_recorded_time_kst=last.isoformat(sep=" ", timespec="minutes"),
                              event_rows=sum(counts.values()), code_1_rows=counts["1"],
                              code_2_rows=counts["2"], code_3_rows=counts["3"],
                              code_4_rows=counts["4"],
                              other_or_blank_rows=sum(count for code, count in counts.items()
                                                      if code not in {"1", "2", "3", "4"})))
    write_csv("gbis_h404_density_by_vehicle_trip_section_20261114_21.csv", tuple(trip_rows[0]), trip_rows)

    site_rows = []
    for day in DAYS:
        for sequence, (ars, station_id) in SITES.items():
            source = query[day, sequence]
            assert source["station_id"] == station_id
            count_for_day = 0
            for hour in HOURS:
                counts = event_counts[day, sequence, hour]
                count_for_day += sum(counts.values())
                stcis = card_hours.get((day, ars, hour), {})
                assert not stcis or stcis["gbis_station_id"] == station_id
                assert bool(stcis) == (card_days[day, ars] == "published")
                site_rows.append(dict(
                    service_date=day, station_id=station_id, station_name=source["station_name"],
                    ars=ars, h404_stop_sequence=sequence, hour_start_kst=hour,
                    stcis_stop_query_status=card_days[day, ars],
                    stcis_all_routes_boardings=stcis.get("boardings"),
                    stcis_all_routes_alightings=stcis.get("alightings"),
                    gbis_station_day_query_status=source["status"],
                    gbis_h404_recorded_rows=sum(counts.values()),
                    gbis_h404_code_3_rows=counts["3"], gbis_h404_code_4_rows=counts["4"],
                ))
            assert count_for_day == int(source["event_count"])
    write_csv("h404_priority_stop_hour_evidence_20261114_21.csv", tuple(site_rows[0]), site_rows)
    assert len(site_rows) == len(DAYS) * len(SITES) * len(HOURS)
    source_scope_check = {day: {
        "all_gbis_density_rows_by_code": dict(density_by_day[day]),
        "gbis_vehicle_trip_keys": len({(row["gbis_vehicle_id"], row["gbis_route_sequence"])
                                      for row in trip_rows if row["service_date"] == day}),
        "gbis_sections_with_code_4": sum(row["code_4_rows"] > 0
                                       for row in trip_rows if row["service_date"] == day),
        "stcis_priority_stop_hour_rows": sum(row["service_date"] == day and
                                            row["stcis_stop_query_status"] == "published"
                                            for row in site_rows),
    } for day in DAYS}
    return source_scope_check


def build_stcis_onboard():
    coverage = json.loads((HERE / "stcis_onboard_query_coverage.json").read_text(encoding="utf-8"))
    registry = {
        int(row["stop_sequence"]): row
        for row in read_csv(FOLLOWUP / "service/manse_all_routes_20261125/route_station_sequences.csv")
        if row["route_id"] == "233000378"
    }
    assert set(registry) == set(range(1, 125))
    old = {
        (row["stcis_stop_sequence"], row["hour"]): row["onboard_reported_people"]
        for row in read_csv(DATA / "ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv")
        if row["service_date"] == "2026-10-17"
    }
    assert len(old) == 124 * 24
    target_rows = []
    summaries = {}
    for response in coverage:
        filename = response["source_file"]
        raw = (HERE / filename).read_bytes()
        assert sha256(raw).hexdigest() == response["sanitized_sha256"]
        page = BeautifulSoup(raw, "html.parser", from_encoding="utf-8")
        day = response["service_date_requested"]
        if response["status"] == "no_data_returned":
            assert "조회된 조건에 데이터가 없습니다" in page.get_text(" ", strip=True)
            summaries[day] = {"status": "no_data_returned", "values": 0}
            continue
        assert response["status"] == "published"
        metadata_cells = [list(row.stripped_strings) for row in page.select("#firstcol tr")]
        hours = [node.get_text(strip=True) for node in page.select("#divHeader .tableHeader")]
        value_cells = [[cell.get_text(strip=True).replace(",", "") for cell in row.select("td")]
                       for row in page.select("#table_div tr#firstTr")]
        assert metadata_cells[0][0] == "H404"
        assert metadata_cells[0][1] == "바이오단지종점 - 바이오단지종점"
        assert hours == HOURS[4:] + HOURS[:4]
        assert len(metadata_cells) == len(value_cells) == 124
        data = []
        for sequence, (cells, values) in enumerate(zip(metadata_cells, value_cells)):
            assert cells[-2] == str(sequence) and len(values) == 24
            registry_row = registry[sequence + 1]
            for hour, value in zip(hours, values):
                assert value.isdecimal()
                data.append(dict(
                    service_date=day, stcis_route_id=response["stcis_route_id"],
                    stcis_stop_sequence=sequence, stcis_stop_name=cells[-1],
                    gbis_stop_sequence=sequence + 1, gbis_station_id=registry_row["station_id"],
                    gbis_station_name=registry_row["station_name"], hour_start_kst=hour,
                    onboard_reported_people=int(value), stcis_source_file=filename,
                ))
        maximum = max(row["onboard_reported_people"] for row in data)
        summaries[day] = {"status": "published", "values": len(data), "maximum": maximum,
                          "maximum_cells": [{k: r[k] for k in ("stcis_stop_name", "gbis_stop_sequence",
                                                               "hour_start_kst")}
                                            for r in data if r["onboard_reported_people"] == maximum]}
        if day == "2026-10-17":
            assert {(str(row["stcis_stop_sequence"]), row["hour_start_kst"]):
                    str(row["onboard_reported_people"]) for row in data} == old
            summaries[day]["existing_control_csv_matches"] = True
        elif day in DAYS:
            target_rows.extend(data)
    assert target_rows
    write_csv("stcis_h404_onboard_by_stop_hour_20261114_21.csv", tuple(target_rows[0]), target_rows)
    return summaries


def build_stcis_usage():
    filename = "stcis_h404_usage_2026-11-14.source.json"
    raw = (HERE / filename).read_bytes()
    source = json.loads(raw)
    assert source["request"]["searchFromDay"] == source["request"]["searchToDay"] == DAYS[0]
    assert source["response"]["ajaxResult"] == "succ"
    rows = []
    for row in sorted(source["response"]["list"], key=lambda r: r["tzonSort"]):
        assert (row["opratDate"], row["tcboId"], row["routeId"], row["routeNo"], row["tfcmnGbCd"]) == (
            "2026-11-14(토)", "08", "41111014", "H404", "B",
        )
        assert row["tzon"] in HOURS and isinstance(row["ginStf"], int) and row["ginStf"] >= 0
        rows.append(dict(service_date=DAYS[0], stcis_route_id=row["routeId"], route_number=row["routeNo"],
                         hour_start_kst=row["tzon"], stcis_route_usage=row["ginStf"]))
    assert len(rows) == len({row["hour_start_kst"] for row in rows}) == 21
    write_csv("stcis_h404_route_usage_20261114.csv", tuple(rows[0]), rows)
    return {
        "published_hours": len(rows),
        "usage_on_published_hours": sum(row["stcis_route_usage"] for row in rows),
        "highest_hours": sorted(rows, key=lambda row: -row["stcis_route_usage"])[:5],
        "sha256": sha256(raw).hexdigest(),
    }


if __name__ == "__main__":
    results = {"gits": build_gits(), "target_dates": build_gbis_and_stcis(),
               "stcis_h404_onboard": build_stcis_onboard(), "stcis_h404_route_usage": build_stcis_usage()}
    audit = json.dumps(results, ensure_ascii=False, indent=2)
    (HERE / "verification.json").write_text(audit + "\n", encoding="utf-8")
    print(audit)
