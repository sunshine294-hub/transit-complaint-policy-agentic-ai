"""Validate the nationwide title archive and extract the Manse-gu register."""

import csv
import hashlib
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "korea_building_register_title_202610.source.zip"
OUTPUT = HERE / "manse_gu_building_register_title_202610.csv"
SOURCE_FIELDS = {
    0: "register_id",
    3: "register_type_code",
    5: "lot_address",
    6: "road_address",
    7: "building_name",
    8: "district_code",
    9: "legal_area_suffix",
    10: "land_type",
    11: "lot_main",
    12: "lot_sub",
    17: "road_code",
    18: "road_legal_area_suffix",
    19: "road_underground",
    20: "road_building_main",
    21: "road_building_sub",
    22: "building_section",
    23: "building_accessory_code",
    26: "building_area_m2",
    34: "main_use_code",
    35: "main_use",
    42: "height_m",
    43: "ground_floors",
    44: "underground_floors",
    60: "approval_date",
    74: "record_created",
}


def main():
    nationwide_rows = 0
    counts = Counter()
    known_ids = set()
    temporary = OUTPUT.with_suffix(".part")
    with ZipFile(SOURCE) as archive, temporary.open(
        "w", encoding="utf-8-sig", newline=""
    ) as target:
        member = archive.getinfo("mart_djy_03.txt")
        writer = csv.writer(target)
        writer.writerow(SOURCE_FIELDS.values())
        # Reading the member to EOF validates its CRC against the archive directory.
        with archive.open(member) as stream:
            for raw_row in stream:
                nationwide_rows += 1
                if b"|41591|" not in raw_row:
                    continue
                values = raw_row.rstrip(b"\r\n").decode("utf-8").split("|")
                if values[8] != "41591":
                    continue
                if len(values) != 77 or not values[0]:
                    raise ValueError(f"Unexpected source field layout at row {nationwide_rows}")
                if values[0] in known_ids:
                    raise ValueError(f"Duplicate building registry ID: {values[0]}")
                known_ids.add(values[0])
                writer.writerow([values[i] for i in SOURCE_FIELDS])
                counts["manse_register_rows"] += 1
                counts["positive_registered_height"] += Decimal(values[42] or "0") > 0
                counts["positive_ground_floors"] += Decimal(values[43] or "0") > 0
                counts["positive_underground_floors"] += Decimal(values[44] or "0") > 0
    if not counts["manse_register_rows"]:
        raise ValueError("No records match district 41591")
    temporary.replace(OUTPUT)
    with SOURCE.open("rb") as original, OUTPUT.open("rb") as derived:
        validation = {
            "source": "https://www.hub.go.kr/portal/opn/lps/idx-lgcpt-pvsn-srvc-list.do?opnLgcptTaskSeCd=03",
            "source_snapshot": "2026-10",
            "download_date": "2026-11-26",
            "source_zip": SOURCE.name,
            "source_sha256": hashlib.file_digest(original, "sha256").hexdigest(),
            "source_zip_bytes": SOURCE.stat().st_size,
            "source_title_member_bytes": member.file_size,
            "source_member_crc32": f"{member.CRC:08x}",
            "source_rows": nationwide_rows,
            "district_code": "41591",
            "district_csv": OUTPUT.name,
            "district_sha256": hashlib.file_digest(derived, "sha256").hexdigest(),
            **counts,
        }
    (HERE / "register_validation.json").write_text(
        json.dumps(validation, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(validation, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
