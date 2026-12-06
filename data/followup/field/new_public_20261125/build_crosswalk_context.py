import csv
import hashlib
import json
import zipfile
from collections import Counter
from pathlib import Path

from pyproj import Geod


HERE = Path(__file__).resolve().parent
NEARBY_LIMIT_METERS = 500
SITE_KEYS = ("site_id", "station_id", "station_name")


def read_table(path, encoding="utf-8-sig"):
    with path.open(encoding=encoding, newline="") as file:
        return list(csv.DictReader(file))


def write_table(name, columns, rows):
    with (HERE / name).open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def main():
    crosswalks = read_table(HERE / "gyeonggi_crosswalks.source.csv", "cp949")
    zones = read_table(HERE / "hwaseong_child_protection_zones_20260801.source.csv", "cp949")
    sites = read_table(HERE.parent / "field_survey_sites.csv")
    assert len(crosswalks) == 16980 and len(zones) == 194 and len(sites) == 14
    assert all(row["시도명"] == "경기도" for row in crosswalks)
    suwon = [row for row in crosswalks if row["시군구명"] == "수원시청"]
    assert len(suwon) == 2062
    points = [
        (float(row["경도"]), float(row["위도"]), row)
        for row in crosswalks
        if row["경도"] and row["위도"]
    ]
    geod = Geod(ellps="WGS84")
    coverage, matches = [], []
    for site in sites:
        key = {name: site[name] for name in SITE_KEYS}
        lon, lat = float(site["station_lon"]), float(site["station_lat"])
        distances = [
            (geod.inv(lon, lat, x, y)[2], row)
            for x, y, row in points
            if abs(x - lon) < 0.01 and abs(y - lat) < 0.01
        ]
        nearby = sorted(
            ((distance, row) for distance, row in distances if distance <= NEARBY_LIMIT_METERS),
            key=lambda item: item[0],
        )
        distance, nearest = nearby[0] if nearby else (None, {})
        coverage.append({
            **key,
            "crosswalk_rows_within_200m": sum(d <= 200 for d, _ in nearby),
            "crosswalk_rows_within_500m": len(nearby),
            "nearest_crosswalk_id": nearest.get("횡단보도관리번호", ""),
            "nearest_distance_m": round(distance, 1) if distance is not None else "",
        })
        matches.extend({**key, "straight_distance_m": round(d, 1), **row} for d, row in nearby)

    write_table("suwon_crosswalks.csv", list(crosswalks[0]), suwon)
    write_table("survey_site_crosswalk_coverage.csv", list(coverage[0]), coverage)
    write_table("survey_sites_crosswalks_within_500m.csv", [*SITE_KEYS, "straight_distance_m", *crosswalks[0]], matches)

    with zipfile.ZipFile(HERE / "hwaseong_gis_tables_202308.source.zip") as archive:
        assert archive.testzip() is None
        zip_members = len(archive.namelist())
    hashes = {}
    for path in sorted(HERE.glob("*.source.*")):
        with path.open("rb") as file:
            hashes[path.name] = hashlib.file_digest(file, "sha256").hexdigest()

    stats = {
        "gyeonggi_crosswalk_rows": len(crosswalks),
        "registered_jurisdictions": dict(Counter(row["시군구명"] for row in crosswalks)),
        "rows_with_coordinates": len(points),
        "suwon_rows": len(suwon),
        "suwon_distinct_nonblank_crosswalk_ids": len({r["횡단보도관리번호"] for r in suwon if r["횡단보도관리번호"]}),
        "suwon_data_dates": sorted({row["데이터기준일자"] for row in suwon}),
        "hwaseong_registered_rows": sum("화성" in row["시군구명"] for row in crosswalks),
        "survey_candidates": len(sites),
        "survey_crosswalk_row_pairs_within_200m": sum(row["crosswalk_rows_within_200m"] for row in coverage),
        "survey_crosswalk_row_pairs_within_500m": len(matches),
        "suwon_transfer_center_crosswalk_rows_within_500m": sum(row["site_id"] == "H404-61" for row in matches),
        "hwaseong_child_protection_zones": len(zones),
        "manse_gu_child_protection_zones": sum(row["권역"] == "만세구" for row in zones),
        "hwaseong_gis_zip_members_checked": zip_members,
        "direct_field_observations": len(read_table(HERE.parent / "field_observations_template.csv")),
        "source_file_sha256": hashes,
    }
    (HERE / "validation.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
