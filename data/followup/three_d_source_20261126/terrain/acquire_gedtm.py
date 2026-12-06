"""Extract the Manse-gu terrain window from the publisher's public global COG."""

import argparse
import json

import numpy as np
import rasterio
from pyproj import Geod
from rasterio.features import geometry_mask
from rasterio.windows import from_bounds
from shapely.geometry import box, shape
from shapely.ops import unary_union

from prepare_terrain import BOUNDARY, DIRECTORY, STOPS, align_to_grid, buffered_bounds, describe, digest


SOURCE_URL = (
    "https://opentopography.s3.sdsc.edu/raster/GEDTM30/GEDTM30_be/"
    "gedtm_rf_m_30m_s_20060101_20151231_go_epsg.4326.3855_v1.2.tif"
)
OUT = DIRECTORY / "manse_gu_gedtm30_source_window.tif"
MANIFEST = DIRECTORY / "gedtm_acquisition.json"


def acquire(district):
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT=25):
        with rasterio.open("/vsicurl/" + SOURCE_URL) as source:
            if source.crs.to_epsg() != 4326 or source.count != 1 or source.scales[0] not in (0.1, 1):
                raise ValueError(f"Unexpected source metadata: {source.crs}, {source.count}, {source.scales}")
            area = align_to_grid(buffered_bounds(district), source.transform)
            window = from_bounds(*area, transform=source.transform).round_offsets().round_lengths()
            values = source.read(window=window)
            metadata = describe(source)
            profile = source.profile.copy()
            profile.update(width=window.width, height=window.height, transform=source.window_transform(window), compress="deflate")
            with rasterio.open(OUT, "w", **profile) as output:
                output.write(values)
                output.scales = source.scales
                output.offsets = source.offsets
                output.set_band_unit(1, "m")
                output.set_band_description(1, f"GEDTM30 EGM2008 elevation, {source.scales[0]} m per stored unit")
                output.update_tags(SOURCE=SOURCE_URL, LICENSE="CC BY 4.0", VERTICAL_DATUM="EGM2008")
    metadata = {
        "source_url": SOURCE_URL, "doi": "https://doi.org/10.5069/G9BV7DT1", "license": "CC BY 4.0",
        "source_raster": metadata, "source_window": list(window.flatten()),
        "path": OUT.name, "sha256": digest(OUT), "bytes": OUT.stat().st_size,
    }
    MANIFEST.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")


def verify(district):
    metadata = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if digest(OUT) != metadata["sha256"]:
        raise ValueError("GEDTM source window hash mismatch")
    with rasterio.open(OUT) as raster:
        if not box(*raster.bounds).covers(box(*buffered_bounds(district))):
            raise ValueError("Raster extent does not cover the 1 km buffer")
        values = raster.read(1, masked=True)
        within = geometry_mask([district], values.shape, raster.transform, invert=True)
        valid = within & ~np.ma.getmaskarray(values) & np.isfinite(values.data)
        scale, offset = raster.scales[0], raster.offsets[0]
        elevations = values.data[valid] * scale + offset
        checks = {
            **metadata, "boundary": BOUNDARY.name, "boundary_sha256": digest(BOUNDARY), "buffer_m": 1000,
            "analysis_tiff": {
                **describe(raster), "scale_m": scale, "offset_m": offset,
                "district_cells_total": int(within.sum()), "valid_district_cells": int(valid.sum()),
                "nodata_district_cells": int((within & ~valid).sum()),
                "range_district_elevation_m": [float(elevations.min()), float(elevations.max())],
            },
            "bio_valley_stops": {},
        }
        geod = Geod(ellps="WGS84")
        for stop, (lon, lat) in STOPS.items():
            sample = next(raster.sample([(lon, lat)], masked=True))[0]
            if np.ma.is_masked(sample) or not np.isfinite(sample):
                raise ValueError(f"Invalid terrain value at GBIS stop {stop}")
            lon_size = geod.inv(lon, lat, lon + raster.res[0], lat)[2]
            lat_size = geod.inv(lon, lat, lon, lat + raster.res[1])[2]
            checks["bio_valley_stops"][stop] = {
                "longitude": lon, "latitude": lat, "nearest_cell_elevation_m": float(sample) * scale + offset,
                "local_pixel_size_xy_m": [round(lon_size, 3), round(lat_size, 3)],
            }
    (DIRECTORY / "gedtm_verification.json").write_text(json.dumps(checks, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    boundary = json.loads(BOUNDARY.read_text(encoding="utf-8"))
    district = unary_union([shape(feature["geometry"]) for feature in boundary["features"]])
    if not args.verify_only:
        acquire(district)
    verify(district)


if __name__ == "__main__":
    main()
