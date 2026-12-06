"""Fetch the public MOIS-source building features made available by Esri Korea."""

import gzip
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
LAYER = "https://portal.esrikr.com/arcgis/rest/services/MOIS_KR_Buildings_v2/FeatureServer/0"
WHERE = "sig_cd = '41591'"
PAGE_SIZE = 2500
DESTINATION = HERE / "manse_gu_mois_building_footprints.source.geojson.gz"
SITE_DESTINATION = HERE / "bio_valley_mois_footprints_envelope.source.geojson"
SITE_BOUNDS = "126.7596,37.1679,126.7709,37.1770"
SITE_FIELDS = (
    "objectid,building_id,building_name,buld_nm_dc,gro_flo_co,und_flo_co,"
    "sig_cd,emd_cd,li_cd,rn_cd,street_name,house_number,lot_number"
)


def request_json(params):
    for attempt in range(3):
        try:
            response = requests.get(LAYER + "/query", params=params, timeout=(15, 50))
            response.raise_for_status()
            payload = response.json()
            if "error" not in payload:
                return payload
            raise ValueError(payload["error"])
        except (requests.RequestException, ValueError):
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def download_page(offset):
    params = {
        "f": "geojson",
        "where": WHERE,
        "outSR": "4326",
        "outFields": "*",
        "returnGeometry": "true",
        "orderByFields": "objectid",
        "resultOffset": offset,
        "resultRecordCount": PAGE_SIZE,
    }
    features = request_json(params)["features"]
    print(f"{offset}: {len(features)}", flush=True)
    return features


def download_site():
    payload = request_json({
        "f": "geojson",
        "where": "1=1",
        "geometry": SITE_BOUNDS,
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "outSR": "4326",
        "outFields": SITE_FIELDS,
        "returnGeometry": "true",
    })
    features = payload["features"]
    if not features or len({f["properties"]["objectid"] for f in features}) != len(features):
        raise ValueError("Invalid priority-site features")
    SITE_DESTINATION.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(SITE_DESTINATION, len(features), flush=True)


def main():
    if "--site-only" in sys.argv:
        download_site()
        return
    count = request_json({"f": "json", "where": WHERE, "returnCountOnly": "true"})["count"]
    if count <= 0:
        raise ValueError(f"Unexpected feature count: {count}")
    print(f"Requesting {count} buildings", flush=True)
    seen = set()
    temporary = DESTINATION.with_suffix(".part")
    with ThreadPoolExecutor(max_workers=4) as pool, gzip.open(
        temporary, "wt", encoding="utf-8", compresslevel=4
    ) as output:
        output.write('{"type":"FeatureCollection","features":[')
        for page in pool.map(download_page, range(0, count, PAGE_SIZE)):
            for feature in page:
                attributes = feature["properties"]
                object_id = attributes["objectid"]
                if object_id in seen or str(attributes["sig_cd"]) != "41591":
                    raise ValueError(f"Unexpected or duplicate record: {object_id}")
                if seen:
                    output.write(",\n")
                seen.add(object_id)
                json.dump(feature, output, ensure_ascii=False, separators=(",", ":"))
        output.write("]}\n")
    if len(seen) != count:
        raise ValueError(f"Retrieved {len(seen)} records. The source reported {count}.")
    temporary.replace(DESTINATION)
    print(DESTINATION, DESTINATION.stat().st_size, flush=True)


if __name__ == "__main__":
    main()
