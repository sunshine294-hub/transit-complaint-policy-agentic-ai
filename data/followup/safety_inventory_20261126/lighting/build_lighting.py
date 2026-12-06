"""화성시 가로등·보안등 현황(2022-11-30, 화성시 공개 파일)을 만세구 범위 GeoJSON으로 만든다.

입력: data/경기도 화성시_가로등현황_20221130.zip, data/경기도 화성시_보안등 현황_20221130.zip
     (각 ZIP 안의 cp949 CSV: 관리번호·읍면동명·주소·위도·경도·광원종류·관리기관·기준일자)
출력: manse_gu_lights_20221130.geojson, verification.json
경계: data/geography/manse_gu_boundary_2026-10-01.geojson (교차 판정, 경계 밖 50m 완충 포함 여부 별도 표시)
위치는 설치 위치이며 실제 점등·밝기·고장 여부는 담고 있지 않다.
"""
import csv, hashlib, io, json, zipfile
from pathlib import Path
from pyproj import Transformer
from shapely.geometry import shape, Point
from shapely.ops import transform

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SOURCES = {
    "street_light": ROOT / "data/경기도 화성시_가로등현황_20221130.zip",
    "security_light": ROOT / "data/경기도 화성시_보안등 현황_20221130.zip",
}
BOUNDARY = ROOT / "data/geography/manse_gu_boundary_2026-10-01.geojson"
OUT = HERE / "manse_gu_lights_20221130.geojson"
VERIFY = HERE / "verification.json"
BUFFER_M = 50


def read_csv(path):
    z = zipfile.ZipFile(path)
    member = next(i for i in z.infolist() if i.filename.lower().endswith(".csv"))
    raw = z.read(member)
    text = raw.decode("cp949")
    return list(csv.DictReader(io.StringIO(text))), hashlib.sha256(raw).hexdigest()


def main():
    to5179 = Transformer.from_crs("EPSG:4326", "EPSG:5179", always_xy=True).transform
    geom = shape(json.loads(BOUNDARY.read_text(encoding="utf-8"))["features"][0]["geometry"])
    g5179 = transform(to5179, geom)
    buffered = g5179.buffer(BUFFER_M)
    features, stats = [], {}
    for kind, path in SOURCES.items():
        rows, sha = read_csv(path)
        s = stats[kind] = {"source": str(path.relative_to(ROOT)).replace("\\", "/"), "zip_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                           "csv_sha256": sha, "rows": len(rows), "invalid_coordinates": 0, "inside_manse": 0, "within_50m_buffer_only": 0,
                           "reference_dates": sorted({r.get("기준일자", "") for r in rows})}
        for r in rows:
            try:
                lat, lon = float(r["위도"]), float(r["경도"])
            except (KeyError, ValueError):
                s["invalid_coordinates"] += 1
                continue
            if not (36.5 < lat < 38 and 126 < lon < 128):
                s["invalid_coordinates"] += 1
                continue
            p = Point(to5179(lon, lat))
            inside = g5179.contains(p)
            if not inside and not buffered.contains(p):
                continue
            s["inside_manse" if inside else "within_50m_buffer_only"] += 1
            features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 7), round(lat, 7)]},
                             "properties": {"kind": kind, "id": r.get("관리번호", ""), "town": r.get("읍면동명", ""), "lamp_type": r.get("광원종류", ""),
                                            "manager": r.get("관리기관", ""), "reference_date": r.get("기준일자", ""), "inside_manse": inside}})
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    VERIFY.write_text(json.dumps({"boundary": str(BOUNDARY.relative_to(ROOT)).replace("\\", "/"), "buffer_m": BUFFER_M, "sources": stats,
                                  "output_features": len(features), "output_sha256": hashlib.sha256(OUT.read_bytes()).hexdigest()}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False, indent=1), len(features))


if __name__ == "__main__":
    main()
