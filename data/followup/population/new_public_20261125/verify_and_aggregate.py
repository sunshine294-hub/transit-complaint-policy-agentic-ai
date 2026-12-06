"""Verify Gyeonggi source archives and summarize the latest Manse-gu months."""

import calendar
import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile


HERE = Path(__file__).resolve().parent
TOWNS_FILE = HERE.parents[2] / "geography/manse_gu_town_registered_population_2026-10.csv"
CATALOG_FILE = HERE / "gyeonggi_file_catalog_20261125.json"
PROFILE_FILE = HERE / "manse_gu_floating_population_weekday_hour_202606_08.csv"
LATEST_MONTHS = {"202606", "202607", "202608"}
WEEKDAYS = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
AGE_COLUMNS = tuple(
    f"{sex}_{age}_CNT" for sex in ("M", "F") for age in range(10, 75, 5)
)


def load_towns():
    with TOWNS_FILE.open(encoding="utf-8-sig", newline="") as source:
        towns = {
            row["boundary_adm_cd2"][:8]: row["town_name"] for row in csv.DictReader(source)
        }
    if len(towns) != 10 or any(not key.startswith("41591") for key in towns):
        raise ValueError("Unexpected current Manse-gu town codes")
    return towns


def inspect_archive(path, catalog, towns, profile_values):
    ident, month = path.name.split("_")[1:3]
    month = month.split(".", 1)[0]
    listing = catalog[ident]
    candidates = [
        item for item in listing["files"] if item["viewFileNm"].endswith("_" + month)
    ]
    if len(candidates) != 1 or path.stat().st_size != candidates[0]["fileSize"]:
        raise ValueError(f"Archive size or catalog mismatch: {path.name}")

    city_dates = set()
    manse_dates = set()
    hours = set()
    manse_codes = Counter()
    origin_groups = Counter()
    row_count = 0
    with ZipFile(path) as archive:
        if bad_member := archive.testzip():
            raise ValueError(f"ZIP CRC failure: {path.name} / {bad_member}")
        city_members = [name for name in archive.namelist() if name.endswith("_화성시.csv")]
        if len(city_members) != 1:
            raise ValueError(f"Expected one Hwaseong CSV: {path.name}, {city_members}")
        with archive.open(city_members[0]) as source:
            hwaseong_sha256 = hashlib.file_digest(source, "sha256").hexdigest()
        with archive.open(city_members[0]) as source:
            reader = csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig", newline=""))
            for row in reader:
                row_count += 1
                if None in row or None in row.values():
                    raise ValueError(f"CSV row width mismatch: {path.name} / {row_count}")
                observation_date = date.fromisoformat(row["ETL_YMD"])
                city_dates.add(observation_date)
                hour = int(row["TIME_CD"])
                if hour not in range(24):
                    raise ValueError(f"Invalid hour {hour}: {path.name}")
                if ident == "15128451":
                    code = row["CTY_CD"]
                    if code != "41591":
                        continue
                else:
                    code = row["ADMI_CD"]
                    if code not in towns:
                        continue
                    if row["ADMI_NM"] != towns[code]:
                        raise ValueError(f"Town name does not match code: {path.name} / {code}")
                manse_dates.add(observation_date)
                manse_codes[code] += 1
                hours.add(hour)
                if "FORN_GB" in row:
                    origin_groups[row["FORN_GB"]] += 1
                if (
                    ident == "15128449"
                    and month in LATEST_MONTHS
                    and observation_date.strftime("%Y%m") == month
                ):
                    group = row["FORN_GB"]
                    key = (month, code, observation_date, hour)
                    if group not in {"N", "F"} or group in profile_values[key]:
                        raise ValueError(f"Unexpected or duplicate origin group: {key} / {group}")
                    values = [Decimal(row[column]) for column in AGE_COLUMNS]
                    if any(not value.is_finite() or value < 0 for value in values):
                        raise ValueError(f"Invalid age-group value: {key} / {group}")
                    profile_values[key][group] = sum(values)
        archive_member_count = len(archive.namelist())

    first_day = date.fromisoformat(month + "01")
    expected_dates = {
        first_day + timedelta(days=offset)
        for offset in range(calendar.monthrange(first_day.year, first_day.month)[1])
    }
    expected_codes = {"41591"} if ident == "15128451" else set(towns)

    raw_file = candidates[0]
    params = listing["list_url"].split("?", 1)[1]
    with path.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    return {
        "source_zip": path.name,
        "catalog_id": ident,
        "provider_file_name": raw_file["viewFileNm"] + ".zip",
        "download_url": (
            "https://data.gg.go.kr/portal/data/file/downloadFileData.do"
            f"?{params}&fileSeq={raw_file['fileSeq']}"
        ),
        "bytes": path.stat().st_size,
        "sha256": checksum,
        "archive_members": archive_member_count,
        "zip_crc": "passed",
        "hwaseong_member": city_members[0],
        "hwaseong_member_sha256": hwaseong_sha256,
        "hwaseong_rows": row_count,
        "hwaseong_columns": reader.fieldnames,
        "hwaseong_first_day": min(city_dates).isoformat(),
        "hwaseong_last_day": max(city_dates).isoformat(),
        "hwaseong_missing_days": sorted(day.isoformat() for day in expected_dates - city_dates),
        "hwaseong_days_outside_catalog_month": sorted(
            day.isoformat() for day in city_dates - expected_dates
        ),
        "manse_rows_current_codes": sum(manse_codes.values()),
        "manse_days_current_codes": len(manse_dates),
        "manse_missing_days_current_codes": sorted(
            day.isoformat() for day in expected_dates - manse_dates
        ),
        "manse_missing_current_codes": sorted(expected_codes - set(manse_codes)),
        "manse_hours_current_codes": sorted(hours),
        "manse_rows_by_source_code": dict(sorted(manse_codes.items())),
        "manse_origin_group_counts": dict(sorted(origin_groups.items())),
    }


def write_profile(towns, profile_values):
    grouped = defaultdict(list)
    for (month, code, day, hour), values in profile_values.items():
        if set(values) == {"N", "F"}:
            grouped[(month, code, day.weekday(), hour)].append(values["N"] + values["F"])

    fields = (
        "month", "town_code", "town_name", "weekday", "start_hour_kst",
        "observed_days_with_both_groups", "calendar_days", "mean_covered_ages_10_74",
    )
    output = []
    for month in sorted(LATEST_MONTHS):
        weeks = Counter(day.weekday() for day in calendar.Calendar().itermonthdates(
            int(month[:4]), int(month[4:])
        ) if day.month == int(month[4:]))
        for code, town in sorted(towns.items()):
            for weekday in range(7):
                for hour in range(24):
                    estimates = grouped[(month, code, weekday, hour)]
                    mean = (
                        str((sum(estimates) / len(estimates)).quantize(Decimal("0.01")))
                        if estimates else ""
                    )
                    output.append(
                        (month, code + "00", town, WEEKDAYS[weekday], hour,
                         len(estimates), weeks[weekday], mean)
                    )
    with PROFILE_FILE.open("w", encoding="utf-8-sig", newline="") as target:
        writer = csv.writer(target)
        writer.writerow(fields)
        writer.writerows(output)
    with PROFILE_FILE.open("rb") as profile:
        checksum = hashlib.file_digest(profile, "sha256").hexdigest()
    return {
        "csv": PROFILE_FILE.name,
        "sha256": checksum,
        "rows": len(output),
        "unique_month_town_weekday_hour": len({(r[0], r[1], r[3], r[4]) for r in output}),
        "complete_calendar_day_rows": sum(row[5] == row[6] for row in output),
        "rows_with_no_complete_days": sum(row[5] == 0 for row in output),
        "source_town_date_hour_keys": len(profile_values),
        "source_town_date_hour_with_both_groups": sum(
            set(groups) == {"N", "F"} for groups in profile_values.values()
        ),
        "population": "Sum of source age-group estimates for ages 10–74, N and F combined",
        "weighting": "Arithmetic mean across same-weekday days with both input groups",
    }


def main():
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))["datasets"]
    towns = load_towns()
    profile_values = defaultdict(dict)
    archives = [
        inspect_archive(path, catalog, towns, profile_values)
        for path in sorted(HERE.glob("gyeonggi_*.source.zip"))
    ]
    profile = write_profile(towns, profile_values)
    expected_rows = len(LATEST_MONTHS) * len(towns) * 7 * 24
    if profile["rows"] != expected_rows or profile["unique_month_town_weekday_hour"] != expected_rows:
        raise ValueError("Unexpected number of profile rows or keys")
    (HERE / "verification.json").write_text(
        json.dumps({"archives": archives, "profile": profile}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
