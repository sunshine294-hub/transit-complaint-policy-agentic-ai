import csv
import gzip
import json
import re
import zipfile
from collections import Counter
from pathlib import Path


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "gyeonggi_seated_bus_route_history_2026.source.zip"
BUFFER_BYTES = 8 * 1024**2


def target_routes():
    with (HERE.parent / "gbis_route_sample_coverage.csv").open(newline="", encoding="utf-8-sig") as file:
        routes = {row["route_id"]: row["route_name"] for row in csv.DictReader(file)}
    routes.update({"241003550": "8835", "241003980": "8822"})
    assert len(routes) == 157
    return routes


def chunks_at_line_boundaries(stream):
    remainder = b""
    while chunk := stream.read(BUFFER_BYTES):
        content = remainder + chunk
        cut = content.rfind(b"\n") + 1
        yield content[:cut]
        remainder = content[cut:]
    if remainder:
        yield remainder + b"\n"


def extract_month(archive, member, route_pattern):
    month = Path(member).stem
    day_prefix = month.encode("ascii")
    name = f"manse_seated_route_history_{month}.csv.gz"
    temporary = HERE / (name + ".part")
    route_counts = Counter()
    unique_days = set()
    rows_read = 0
    with archive.open(member) as source, gzip.open(temporary, "wb", compresslevel=3) as output:
        header = source.readline()
        columns = header.decode("utf-8-sig").strip().split("|")
        assert columns[:4] == ["운행일", "노선ID", "정류소ID", "정류소순번"], columns
        assert len(columns) == 7
        output.write(header)
        for chunk in chunks_at_line_boundaries(source):
            rows_read += chunk.count(b"\n")
            for match in route_pattern.finditer(chunk):
                record = match[0]
                values = record.rstrip(b"\r\n").split(b"|")
                assert len(values) == len(columns) and values[0].startswith(day_prefix)
                unique_days.add(values[0].decode("ascii"))
                route_counts[values[1].decode("ascii")] += 1
                output.write(record)
    temporary.replace(HERE / name)
    return {
        "source_member": member,
        "output": name,
        "source_rows": rows_read,
        "matched_rows": sum(route_counts.values()),
        "date_min": min(unique_days, default=""),
        "date_max": max(unique_days, default=""),
        "days_with_matched_rows": len(unique_days),
        "by_route_id": dict(sorted(route_counts.items())),
    }


def main():
    routes = target_routes()
    alternatives = b"|".join(route_id.encode("ascii") for route_id in sorted(routes))
    route_pattern = re.compile(rb"^[0-9]{8}\|(?:" + alternatives + rb")\|[^\n]*\n", re.MULTILINE)
    records = []
    totals = Counter()
    with zipfile.ZipFile(SOURCE) as archive:
        members = sorted(name for name in archive.namelist() if re.fullmatch(r"2026\d{2}\.csv", name))
        assert len(members) == 10
        for member in members:
            report = extract_month(archive, member, route_pattern)
            records.append(report)
            totals.update(report["by_route_id"])
            print(member, report["source_rows"], report["matched_rows"], len(report["by_route_id"]), flush=True)
    with (HERE / "manse_seated_route_coverage.csv").open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(["route_id", "route_name", "matched_source_rows", "months_with_rows"])
        for route_id, name in sorted(routes.items()):
            writer.writerow([route_id, name, totals[route_id],
                             sum(route_id in month["by_route_id"] for month in records)])
    result = {
        "source_file": SOURCE.name,
        "source_rows": sum(row["source_rows"] for row in records),
        "routes_requested": len(routes),
        "routes_matched": len(totals),
        "matched_rows": sum(totals.values()),
        "months": records,
    }
    (HERE / "seated_route_history_validation.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )
    print(len(totals), sum(totals.values()), flush=True)


if __name__ == "__main__":
    main()
