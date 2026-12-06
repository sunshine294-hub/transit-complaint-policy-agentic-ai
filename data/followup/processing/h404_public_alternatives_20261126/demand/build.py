"""Validate official source files and summarize comparable H404 Saturdays."""

from datetime import date
from hashlib import sha256
from pathlib import Path
import csv
import json

from bs4 import BeautifulSoup


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[3]
PRIOR_DEMAND = HERE.parents[1] / "h404_acquisition_20261126" / "demand"
SATURDAYS = ("2026-10-17", "2026-10-24", "2026-10-31", "2026-11-07", "2026-11-14")
HOURS = [f"{hour:02d}" for hour in (*range(4, 24), *range(4))]
HUC_SHA256 = "3bdb43cda173b59c51ba9b41580b011d04c466a7c1d090d6227d9c611c04c46b"


def rows(path, encoding="utf-8-sig"):
    with path.open(encoding=encoding, newline="") as stream:
        return list(csv.DictReader(stream))


def save(filename, result):
    with (HERE / filename).open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=tuple(result[0]))
        writer.writeheader()
        writer.writerows(result)


def onboard_new():
    results = []
    summary = {}
    registry = {
        int(row["stop_sequence"]): row for row in rows(
            DATA / "followup/service/manse_all_routes_20261125/route_station_sequences.csv"
        ) if row["route_id"] == "233000378"
    }
    assert set(registry) == set(range(1, 125))
    logs = json.loads((HERE / "stcis_additional_onboard_coverage.json").read_text(encoding="utf-8"))
    for entry in logs:
        day = entry["service_date_requested"]
        file = HERE / entry["source_file"]
        raw = file.read_bytes()
        assert sha256(raw).hexdigest() == entry["sanitized_sha256"]
        source = BeautifulSoup(raw, "html.parser", from_encoding="utf-8")
        if entry["status"] == "no_data_returned":
            assert "\uc870\ud68c\ub41c \uc870\uac74\uc5d0 \ub370\uc774\ud130\uac00 \uc5c6\uc2b5\ub2c8\ub2e4" in source.get_text(" ", strip=True)
            summary[day] = 0
            continue
        assert entry["status"] == "published" and date.fromisoformat(day).weekday() == 5
        names = [list(tag.stripped_strings) for tag in source.select("#firstcol tr")]
        hour_labels = [tag.get_text(strip=True) for tag in source.select("#divHeader .tableHeader")]
        counts = [[cell.get_text(strip=True).replace(",", "") for cell in tag.select("td")]
                  for tag in source.select("#table_div tr#firstTr")]
        assert len(names) == len(counts) == 124 and hour_labels == HOURS and names[0][0] == "H404"
        for sequence, (fields, values) in enumerate(zip(names, counts), 1):
            station = registry[sequence]
            assert fields[-2] == str(sequence - 1) and len(values) == 24
            for hour, count in zip(hour_labels, values):
                assert count.isdecimal()
                results.append(dict(
                    service_date=day, stcis_route_id=entry["stcis_route_id"], gbis_stop_sequence=sequence,
                    gbis_station_id=station["station_id"], stcis_stop_name=fields[-1],
                    gbis_station_name=station["station_name"], hour=hour,
                    onboard_reported_people=int(count), source_file=file.name,
                ))
        summary[day] = len(names) * len(hour_labels)
    assert len({(row["service_date"], row["gbis_stop_sequence"], row["hour"]) for row in results}) == len(results)
    save("stcis_h404_onboard_20261031_20261107.csv", results)
    return results, summary


def saturday_comparison(new):
    combined = list(new)
    for filename in (
        "ridership/stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv",
        "extra_transit/stcis_h404_stop_hourly_onboard_2026-10-23_to_25.csv",
    ):
        for row in rows(DATA / filename):
            if row["service_date"] in SATURDAYS:
                combined.append(dict(row, gbis_stop_sequence=int(row["stcis_stop_sequence"]) + 1,
                                     source_file=filename, onboard_reported_people=int(row["onboard_reported_people"])))
    filename = "stcis_h404_onboard_by_stop_hour_20261114_21.csv"
    for row in rows(PRIOR_DEMAND / filename):
        combined.append(dict(row, hour=row["hour_start_kst"], gbis_stop_sequence=int(row["gbis_stop_sequence"]),
                             source_file=filename, onboard_reported_people=int(row["onboard_reported_people"])))
    index = {(r["service_date"], r["gbis_stop_sequence"], r["hour"]): r for r in combined}
    assert len(index) == len(combined) == 5 * 124 * 24
    result = []
    for day in SATURDAYS:
        for direction, station_range, hours in (
            ("toward_suwon", range(6, 15), ("17", "18")),
            ("toward_bio_valley", range(110, 120), ("18", "19")),
        ):
            candidates = [index[day, sequence, hour] for sequence in station_range for hour in hours]
            peak = max(row["onboard_reported_people"] for row in candidates)
            peaks = [row for row in candidates if row["onboard_reported_people"] == peak]
            result.append(dict(
                service_date=day, direction=direction, first_gbis_stop_sequence=station_range.start,
                last_gbis_stop_sequence=station_range.stop - 1, first_hour_kst=hours[0],
                last_hour_kst=hours[-1], cells_compared=len(candidates), peak_reported_people=peak,
                peak_sequences="|".join(str(row["gbis_stop_sequence"]) for row in peaks),
                peak_stop_names="|".join(row["stcis_stop_name"] for row in peaks),
                peak_hours="|".join(row["hour"] for row in peaks), source_file=peaks[0]["source_file"],
            ))
    save("stcis_h404_evening_comparison_5_saturdays.csv", result)
    return result


def huc_monthly():
    file = HERE / "huc_public_bus_ridership_20251231.source.csv"
    assert sha256(file.read_bytes()).hexdigest() == HUC_SHA256
    raw = rows(file, encoding="cp949")
    assert len(raw) == 39 and all(len(row) == 14 for row in raw)
    header = tuple(raw[0])
    route, = (row for row in raw if row[header[2]].strip() == "H404")
    assert route[header[5]] == "2025" and route[header[12]] == "2025-12-31"
    result = []
    for month, field in zip(range(7, 13), header[6:12]):
        assert field.strip().startswith(f"{month}\uc6d4")
        result.append(dict(year_month=f"2025-{month:02d}", route_number="H404",
                           origin=route[header[3]], destination=route[header[4]],
                           published_ridership_people=int(route[field]), source_file=file.name))
    save("huc_h404_monthly_ridership_202507_12.csv", result)
    return result


if __name__ == "__main__":
    new, counts = onboard_new()
    name_differences = sorted({
        (row["service_date"], row["gbis_stop_sequence"], row["stcis_stop_name"], row["gbis_station_name"])
        for row in new if row["stcis_stop_name"] != row["gbis_station_name"]
    })
    report = dict(new_stcis_values=counts, stop_name_differences=name_differences,
                  evening_comparison=saturday_comparison(new),
                  operator_monthly=huc_monthly())
    audit = json.dumps(report, ensure_ascii=False, indent=2)
    (HERE / "verification.json").write_text(audit + "\n", encoding="utf-8")
    print(audit)
