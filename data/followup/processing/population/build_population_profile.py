"""Audit scale and compute a calendar-weighted weekday population profile."""

import calendar
import csv
import gzip
import json
from collections import defaultdict
from decimal import Decimal
from pathlib import Path


HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent.parent / "population"
DAY_CODES = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
ROUNDING_LIMIT = Decimal("0.2")


def day_profile():
    source = SOURCE / "manse_gu_floating_population_weekdays.csv"
    values = defaultdict(dict)
    with source.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            key = (row["기준년월"], row["manse_town_code_2026"], row["town_name"])
            day = row["요일코드"]
            if day in values[key]:
                raise ValueError(f"Repeated day key: {key}, {day}")
            values[key][day] = Decimal(row["유동인구수"])

    month = max(key[0] for key in values)
    year, month_number = int(month[:4]), int(month[4:])
    day_counts = {day: 0 for day in DAY_CODES}
    for week in calendar.monthcalendar(year, month_number):
        for code, date in zip(DAY_CODES, week, strict=True):
            day_counts[code] += bool(date)

    results = []
    for (period, code, name), group in sorted(values.items()):
        if period != month:
            continue
        if set(group) != {*DAY_CODES, "TOT"}:
            raise ValueError(f"Missing or unexpected days in {period}, {name}")
        weighted = {day: group[day] * day_counts[day] for day in DAY_CODES}
        total_difference = sum(weighted.values()) - group["TOT"]
        if abs(total_difference) > ROUNDING_LIMIT:
            raise ValueError(f"Monthly total differs in {period}, {name}")
        weekdays = DAY_CODES[:5]
        weekday_mean = sum(weighted[day] for day in weekdays) / sum(day_counts[day] for day in weekdays)
        if weekday_mean <= 0:
            raise ValueError(f"Nonpositive weekday denominator in {period}, {name}")

        results.append({
            "month": month,
            "manse_town_code_2026": code,
            "town_name": name,
            **{day.lower(): group[day] for day in DAY_CODES},
            "mon_fri_calendar_weighted_mean": f"{weekday_mean:.3f}",
            "sat_to_mon_fri_pct": f"{group['SAT'] * 100 / weekday_mean:.2f}",
            "sun_to_mon_fri_pct": f"{group['SUN'] * 100 / weekday_mean:.2f}",
            "source_month_total": group["TOT"],
            "reconstructed_month_total": sum(weighted.values()),
            "reconstruction_minus_source": total_difference,
        })

    expected_towns = {key[1] for key in values}
    if {row["manse_town_code_2026"] for row in results} != expected_towns:
        raise ValueError(f"Latest month does not contain all source towns: {month}")
    return results, day_counts


def audit_hour_bands():
    city = defaultdict(list)
    raw_path = SOURCE / "gyeonggi_15151641.source.csv.gz"
    with gzip.open(raw_path, "rt", encoding="cp949", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["행정동코드"].startswith("41590"):
                key = (row["기준년월"], row["시간대코드"])
                city[key].append(row["유동인구수"])

    district = defaultdict(set)
    district_path = SOURCE / "manse_gu_floating_population_hour_bands.csv"
    with district_path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            key = (row["기준년월"], row["시간대코드"])
            values = tuple(value for column, value in row.items() if "인구수" in column or "증감" in column)
            district[key].add(values)

    latest = max(key[0] for key in city)
    return {
        "earliest_month": min(key[0] for key in city),
        "latest_month": latest,
        "hwaseong_41590_month_band_keys": len(city),
        "hwaseong_41590_latest_TOT_rows": len(city[(latest, "TOT")]),
        "hwaseong_41590_keys_with_one_population_value": sum(len(set(values)) == 1 for values in city.values()),
        "manse_month_band_keys": len(district),
        "manse_keys_with_one_value_tuple_for_population_percent_and_changes": sum(len(values) == 1 for values in district.values()),
        "action": "Exclude from between-town time-band comparison pending source clarification",
    }


if __name__ == "__main__":
    profile, day_counts = day_profile()
    audit = audit_hour_bands()
    with (HERE / "manse_gu_floating_population_day_profile.csv").open(
        "w", encoding="utf-8-sig", newline=""
    ) as stream:
        writer = csv.DictWriter(stream, fieldnames=list(profile[0]))
        writer.writeheader()
        writer.writerows(profile)
    report = {
        "latest_weekday_profile_month": profile[0]["month"],
        "profile_rows": len(profile),
        "calendar_day_counts": day_counts,
        "maximum_month_total_absolute_reconstruction_error": str(
            max(abs(row["reconstruction_minus_source"]) for row in profile)
        ),
        "time_band_audit": audit,
    }
    (HERE / "verification.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
