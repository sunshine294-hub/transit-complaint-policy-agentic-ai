"""Extract the three Gyeonggi floating-population CSVs for Manse-gu."""

import csv
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path


HERE = Path(__file__).resolve().parent
GEOGRAPHY = HERE.parent.parent / "geography"
SOURCE_IDS = {
    "hour_bands": ("15151641", "N9U1IT30H9BAN9DGRE3738304208"),
    "weekdays": ("15151616", "QG3PQ8O43NXGS62A95GO38124431"),
    "hourly_sample": ("15128449", "CQC4H00RD22ALSXD8J8Z34795536"),
}


def town_codes():
    from openpyxl import load_workbook

    with (GEOGRAPHY / "manse_gu_town_registered_population_2026-10.csv").open(
        encoding="utf-8-sig", newline=""
    ) as source:
        names = {
            row["town_name"]: row["boundary_adm_cd2"] for row in csv.DictReader(source)
        }

    workbook = load_workbook(
        GEOGRAPHY / "mois_hwaseong_administrative_code_changes_2026-02-01.xlsx",
        read_only=True,
        data_only=True,
    )
    sheet = workbook.active
    sheet.reset_dimensions()
    codes = {}
    for row in sheet.values:
        if len(row) < 8 or row[2] not in names or "만세구" not in str(row[4]):
            continue
        name = row[2]
        # Old/new headings contain the five-digit 읍면동 codes in parentheses.
        old = "41590" + str(row[1]).rsplit("(", 1)[1].rstrip(")")
        new = "41591" + str(row[6]).rsplit("(", 1)[1].rstrip(")")
        if new != names[name] or old in codes:
            raise ValueError(f"Invalid code crosswalk for {name}")
        codes[old] = {"town_name": name, "manse_town_code_2026": new}
    workbook.close()
    if {town["town_name"] for town in codes.values()} != set(names):
        raise ValueError("The administrative-code crosswalk is incomplete")
    return codes


def extract(label, codes):
    data_id, inf_id = SOURCE_IDS[label]
    raw_path = HERE / f"gyeonggi_{data_id}.source.csv.gz"
    with gzip.open(raw_path, "rb") as raw:
        raw_hash = hashlib.file_digest(raw, "sha256").hexdigest()
    with gzip.open(raw_path, "rt", encoding="cp949", newline="") as source:
        reader = csv.DictReader(source)
        columns = list(reader.fieldnames)
        records = []
        row_count = 0
        for row in reader:
            row_count += 1
            old_code = row["행정동코드"]
            if label == "hourly_sample":
                old_code += "00"
            if old_code not in codes:
                continue
            town = codes[old_code]
            if row.get("행정동명", town["town_name"]) != town["town_name"]:
                raise ValueError(f"Inconsistent town name for {old_code}")
            records.append({**town, **row})

    date = "기준년월일" if label == "hourly_sample" else "기준년월"
    period = {"hour_bands": "시간대코드", "weekdays": "요일코드", "hourly_sample": "시간대별"}[label]
    keys = [date, "행정동코드", period]
    if label == "hourly_sample":
        keys.append("내외국인구분")
    records.sort(key=lambda row: tuple(row[key] for key in keys))
    if not records or len({tuple(row[key] for key in keys) for row in records}) != len(records):
        raise ValueError(f"Empty or duplicate Manse-gu keys for {label}")

    output = HERE / f"manse_gu_floating_population_{label}.csv"
    with output.open("w", encoding="utf-8-sig", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=["town_name", "manse_town_code_2026", *columns])
        writer.writeheader()
        writer.writerows(records)
    with output.open("rb") as target:
        output_hash = hashlib.file_digest(target, "sha256").hexdigest()

    latest = records[-1][date]
    rows_per_town = Counter(row["town_name"] for row in records)
    return {
        "catalog": f"https://www.data.go.kr/data/{data_id}/fileData.do",
        "download": (
            "https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do"
            f"?downloadType=C&infId={inf_id}&infSeq=1"
        ),
        "raw_archive": raw_path.name,
        "raw_csv_sha256": raw_hash,
        "raw_csv_rows": row_count,
        "output": output.name,
        "output_sha256": output_hash,
        "rows": len(records),
        "earliest_period": records[0][date],
        "latest_period": latest,
        "period_count": len({row[date] for row in records}),
        "time_or_day_codes": dict(sorted(Counter(row[period] for row in records).items())),
        "rows_per_town": dict(sorted(rows_per_town.items())),
        "uncovered_towns": sorted({value["town_name"] for value in codes.values()} - rows_per_town.keys()),
        "latest_rows_per_town": dict(sorted(Counter(
            row["town_name"] for row in records if row[date] == latest
        ).items())),
    }


if __name__ == "__main__":
    crosswalk = town_codes()
    manifest = {label: extract(label, crosswalk) for label in SOURCE_IDS}
    (HERE / "verification.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
