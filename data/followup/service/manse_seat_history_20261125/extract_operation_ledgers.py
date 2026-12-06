import csv
import io
import json
import re
import zipfile
from collections import Counter

from extract_route_history import HERE, target_routes


SOURCE = HERE / "gyeonggi_seated_bus_operation_ledger_2026.source.zip"
TARGET = HERE / "manse_seated_bus_operation_ledgers_2026.zip"
STOP_FILE = re.compile(r"(\d+)_(\d+)_(2026\d{4})_STOP\.csv", re.IGNORECASE)


def main():
    targets = target_routes()
    counts = Counter()
    source_dates = set()
    selected_dates = set()
    metadata = []
    source_file_count = 0
    temporary = TARGET.with_suffix(".zip.part")
    with zipfile.ZipFile(SOURCE) as source, zipfile.ZipFile(
        temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3,
    ) as target:
        for member in source.infolist():
            if member.is_dir():
                continue
            parsed = STOP_FILE.fullmatch(member.filename.rsplit("/", 1)[-1])
            assert parsed, member.filename
            route_id, card_route_id, date = parsed.groups()
            source_file_count += 1
            source_dates.add(date)
            if route_id not in targets:
                continue
            blob = source.read(member)
            header = next(csv.reader(io.StringIO(blob.split(b"\n", 1)[0].decode("cp949"))))
            assert header[0] == "운행일" and header[1] == date, member.filename
            target.writestr(member.filename, blob)
            counts[route_id] += 1
            selected_dates.add(date)
            metadata.append({
                "route_id": route_id, "route_name": targets[route_id], "source_card_route_id": card_route_id,
                "service_date": date, "zip_member": member.filename,
                "source_bytes": member.file_size, "source_crc32": f"{member.CRC:08x}",
            })
    assert metadata
    temporary.replace(TARGET)
    with zipfile.ZipFile(TARGET) as extracted:
        assert len(extracted.namelist()) == len(metadata)
        assert all(f"{extracted.getinfo(row['zip_member']).CRC:08x}" == row["source_crc32"] for row in metadata)
    with (HERE / "manse_seated_bus_ledger_member_index.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=metadata[0])
        writer.writeheader()
        writer.writerows(metadata)
    result = {
        "source_file": SOURCE.name,
        "source_file_count": source_file_count,
        "source_first_date": min(source_dates),
        "source_last_date": max(source_dates),
        "matched_file_count": len(metadata),
        "matched_route_count": len(counts),
        "matched_dates_count": len(selected_dates),
        "matched_first_date": min(selected_dates),
        "matched_last_date": max(selected_dates),
        "files_by_route_id": dict(sorted(counts.items())),
    }
    (HERE / "seated_bus_ledger_validation.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )
    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
