"""만세구 경계와 겹치는 국토지리정보원 1:5000 수치지도 도엽 번호를 계산하고, 이미 받은 도엽과 대조한다.

도엽 번호: 위도 정수(2) + 경도 끝자리(1) + 1:50000 도엽(1° 안 4x4, 북서부터 01~16) + 1:5000 도엽(15' 안 10x10, 북서부터 001~100).
검산: 받아 둔 37616032 시트의 보도 레이어 범위(TM 180013~182233, 505679~508458)가 37.150~37.175N, 126.775~126.800E와 일치.
실행: python -I "data/원본_지형_수치지도/list_required_sheets.py"
"""
import json, re
from pathlib import Path
from shapely.geometry import shape, box

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
boundary = shape(json.loads((ROOT / "data/geography/manse_gu_boundary_2026-10-01.geojson").read_text(encoding="utf-8"))["features"][0]["geometry"])


def sheet_id(lat, lon):
    lat_deg, lon_deg = int(lat), int(lon)
    r50, c50 = int(((lat_deg + 1) - lat) / 0.25), int((lon - lon_deg) / 0.25)
    top50, left50 = lat_deg + 1 - r50 * 0.25, lon_deg + c50 * 0.25
    r5, c5 = int(round((top50 - lat) / 0.025 - 0.5)), int(round((lon - left50) / 0.025 - 0.5))
    return f"{lat_deg}{lon_deg % 10}{r50 * 4 + c50 + 1:02d}{r5 * 10 + c5 + 1:03d}"


minx, miny, maxx, maxy = boundary.bounds
need = {}
lat = int(miny / 0.025) * 0.025
while lat < maxy:
    lon = int(minx / 0.025) * 0.025
    while lon < maxx:
        cell = box(lon, lat, lon + 0.025, lat + 0.025)
        if cell.intersects(boundary):
            need[sheet_id(lat + 0.0125, lon + 0.0125)] = round(cell.intersection(boundary).area / cell.area, 3)
        lon += 0.025
    lat += 0.025
have = {m.group(1) for p in HERE.glob("(B010)*.zip") if (m := re.search(r"_(\d{8})_", p.name))}
out = {"required": len(need), "have": sorted(have & need.keys()), "missing": sorted(need.keys() - have),
       "coverage_share_of_missing": {k: need[k] for k in sorted(need.keys() - have)}}
(HERE / "required_sheets_manse.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: (v if k != "coverage_share_of_missing" else len(v)) for k, v in out.items()}, ensure_ascii=False))
