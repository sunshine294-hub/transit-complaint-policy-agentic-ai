"""Compare verified route IDs to the available city, GBIS and KTDB schedule sources."""

import csv
import json
import re
import unicodedata
import warnings
from collections import Counter, defaultdict
from contextlib import closing

from openpyxl import load_workbook

from collect_registry import BASE, DATA, HERE, sha256, write_csv


CITY_WORKBOOKS = {
    "city_and_regional": DATA / "transit/hwaseong/화성시_경유_버스노선정보_광역_시내_202611.xlsx",
    "village": DATA / "transit/hwaseong/화성시_경유_버스노선정보_마을_202611.xlsx",
}
GBIS_LISTS = {
    "city": BASE / "gbis_hwaseong_city_bus_20261124.source.html",
    "village": BASE / "gbis_hwaseong_village_bus_20261124.source.html",
}
KTDB_PATH = DATA / "followup/service/ktdb_manse_departures_202503_weekday.csv"
GTFS_PREFIX = "BR_TAGO_GGB"
TIME_FIELDS = (
    ("weekday", ("upFirstTime", "upLastTime", "downFirstTime", "downLastTime")),
    ("weekend", ("weUpFirstTime", "weUpLastTime", "weDownFirstTime", "weDownLastTime")),
    ("saturday", ("satUpFirstTime", "satUpLastTime", "satDownFirstTime", "satDownLastTime")),
    ("sunday", ("sunUpFirstTime", "sunUpLastTime", "sunDownFirstTime", "sunDownLastTime")),
)


def normalized(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(value or ""))).upper()


def operator_name(value):
    return normalized(value).replace("(주)", "").removeprefix("화성-")


def terminals(start, end):
    return {normalized(start), normalized(end)}


def source_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        yield from csv.DictReader(source)


def city_workbooks():
    records = defaultdict(list)
    metadata = {}
    for source, path in CITY_WORKBOOKS.items():
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore", message="Workbook contains no default style")
            workbook = load_workbook(path, read_only=True, data_only=True)
        with closing(workbook):
            sheet = workbook.active
            sheet.reset_dimensions()
            rows = iter(sheet.values)
            headings = [next(rows) for _ in range(6)]
            date = headings[1][2].date().isoformat()
            columns = headings[-1]
            count = 0
            for spreadsheet_row, values in enumerate(rows, 7):
                row = dict(zip(columns, values))
                route_name = normalized(row.get("노선번호"))
                if not route_name:
                    continue
                count += 1
                records[route_name].append({
                    "file": source, "row": spreadsheet_row,
                    "operator": operator_name(row.get("운행업체")),
                    "terminals": terminals(row.get("기점"), row.get("종점")),
                    "admin": normalized(row.get("관할관청")),
                })
        metadata[source] = {
            "path": path.relative_to(DATA).as_posix(), "basis_date": date,
            "rows": count, "columns": list(columns), "sha256": sha256(path),
        }
    return records, metadata


def ktdb_departures():
    counts = Counter()
    for row in source_csv(KTDB_PATH):
        route = row["gtfs_route_id"]
        if route.startswith(GTFS_PREFIX):
            counts[route.removeprefix(GTFS_PREFIX)] += 1
    return counts


def time_field_status(detail, fields):
    if not detail:
        return "not_returned"
    raw = [detail.get(field, "") for field in fields]
    present = [
        value for value in raw
        if re.fullmatch(r"\d{1,2}:[0-5]\d", value) and value not in ("00:00", "0:00")
    ]
    if not present:
        return "blank_or_zero_only"
    return "all_four_nonzero" if len(present) == 4 else "partly_nonzero"


def main():
    details = {row["route_id"]: row for row in source_csv(HERE / "manse_route_terminal_service.csv")}
    coverage = list(source_csv(HERE / "manse_route_coverage.csv"))
    city, city_metadata = city_workbooks()
    gbis_route_ids = {
        category: set(re.findall(
            r"busInfoView\('[^']*',\s*'([0-9]+)'\)", path.read_text(encoding="utf-8"),
        ))
        for category, path in GBIS_LISTS.items()
    }
    gtfs = ktdb_departures()
    rows = []
    for view in coverage:
        route_id = view["route_id"]
        detail = details.get(route_id, {})
        route_name = normalized(view["route_name"])
        authority = normalized(detail.get("adminName")).removeprefix("경기도")
        company = operator_name(detail.get("companyName"))
        ends = terminals(detail.get("startStationName"), detail.get("endStationName"))
        candidates = city[route_name]
        strict = [
            row for row in candidates
            if company and row["operator"] == company and row["terminals"] == ends
            and (not row["admin"] or row["admin"] == authority)
        ]
        confirmed_source_rows = "|".join(f"{row['file']}:{row['row']}" for row in strict)
        rows.append(dict(
            route_id=route_id,
            route_name=view["route_name"],
            route_jurisdiction=view["route_jurisdiction"],
            city_november_same_route_number_candidates=len(candidates),
            city_november_same_number_operator_terminal_rows=confirmed_source_rows,
            gbis_hwaseong_city_list_id=int(route_id in gbis_route_ids["city"]),
            gbis_hwaseong_village_list_id=int(route_id in gbis_route_ids["village"]),
            ktdb_202503_weekday_manse_departures=gtfs[route_id],
            **{f"gbis_{name}_terminal_fields": time_field_status(detail, fields)
               for name, fields in TIME_FIELDS},
        ))

    path = HERE / "manse_schedule_source_coverage.csv"
    write_csv(path, list(rows[0]), rows)
    output = dict(
        route_count=len(rows),
        city_workbooks=city_metadata,
        gbis_hwaseong_20261124_list_unique_ids={k: len(v) for k, v in gbis_route_ids.items()},
        gbis_self_administered_city_list_joined=sum(row["gbis_hwaseong_city_list_id"] for row in rows),
        gbis_village_list_joined=sum(row["gbis_hwaseong_village_list_id"] for row in rows),
        city_november_same_number_operator_terminal_route_count=sum(
            bool(row["city_november_same_number_operator_terminal_rows"]) for row in rows
        ),
        ktdb_202503_weekday_route_count=sum(bool(row["ktdb_202503_weekday_manse_departures"]) for row in rows),
        ktdb_202503_weekday_departure_count=sum(row["ktdb_202503_weekday_manse_departures"] for row in rows),
        gbis_terminal_field_status={
            label: dict(Counter(row[f"gbis_{label}_terminal_fields"] for row in rows))
            for label, _ in TIME_FIELDS
        },
        output_sha256=sha256(path),
    )
    (HERE / "schedule_source_validation.json").write_text(
        json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
