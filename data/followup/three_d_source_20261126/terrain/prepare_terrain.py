"""Build and verify an unresampled Manse-gu GeoTIFF with a 1 km buffer."""

import hashlib
import json
from math import ceil, floor
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Geod, Transformer
from rasterio.features import geometry_mask
from rasterio.merge import merge
from shapely.geometry import box, shape
from shapely.ops import transform, unary_union


DIRECTORY = Path(__file__).resolve().parent
BOUNDARY = DIRECTORY.parents[2] / "geography" / "manse_gu_boundary_2026-10-01.geojson"
GEOGRAPHIC = "EPSG:4326"
PROJECTED = "EPSG:5179"
STOPS = {"60022": (126.7653333, 37.1726500), "60023": (126.7652333, 37.1724500)}
COPERNICUS_TILES = [f"Copernicus_DSM_COG_10_N37_00_E{longitude}_00_DEM" for longitude in (126, 127)]
COPERNICUS_BASE = "https://copernicus-dem-30m.s3.amazonaws.com"


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def describe(dataset):
    return {
        "shape_rows_cols": [dataset.height, dataset.width],
        "bounds_lonlat": list(dataset.bounds),
        "crs": str(dataset.crs),
        "resolution_deg": list(dataset.res),
        "dtype": dataset.dtypes[0],
        "nodata": dataset.nodata,
    }


def buffered_bounds(district):
    project = Transformer.from_crs(GEOGRAPHIC, PROJECTED, always_xy=True).transform
    unproject = Transformer.from_crs(PROJECTED, GEOGRAPHIC, always_xy=True).transform
    return transform(unproject, transform(project, district).buffer(1000)).bounds


def align_to_grid(bounds, grid):
    west, south, east, north = bounds
    west_col, north_row = ~grid * (west, north)
    east_col, south_row = ~grid * (east, south)
    left, top = grid * (floor(west_col), floor(north_row))
    right, bottom = grid * (ceil(east_col), ceil(south_row))
    return left, bottom, right, top


def main():
    product = "Copernicus DEM GLO-30 DSM"
    product_url = "https://registry.opendata.aws/copernicus-dem/"
    license_name = "Copernicus DEM GLO-30 public license"
    result_path = DIRECTORY / "manse_gu_copernicus_1km.tif"
    tile_paths = [DIRECTORY / (tile + ".tif") for tile in COPERNICUS_TILES]
    boundary_json = json.loads(BOUNDARY.read_text(encoding="utf-8"))
    district = unary_union([shape(feature["geometry"]) for feature in boundary_json["features"]])
    area = buffered_bounds(district)
    source_metadata = {}
    for path in tile_paths:
        with rasterio.open(path) as tile:
            if tile.crs.to_epsg() != 4326 or tile.count != 1:
                raise ValueError(f"Unexpected source CRS or band count: {path.name}")
            source_metadata[path.name] = {
                "retrieval_url": f"{COPERNICUS_BASE}/{path.stem}/{path.name}",
                "sha256": digest(path), "bytes": path.stat().st_size, **describe(tile),
            }

    coverage = unary_union([box(*tile["bounds_lonlat"]) for tile in source_metadata.values()])
    if not coverage.covers(box(*area)):
        raise ValueError("Tile extent does not cover the 1 km buffer")
    with rasterio.open(tile_paths[0]) as first:
        profile = first.profile.copy()
        grid = first.transform
    area = align_to_grid(area, grid)
    mosaic, offset = merge(tile_paths, bounds=area, nodata=profile["nodata"])
    profile.update(width=mosaic.shape[2], height=mosaic.shape[1], transform=offset, compress="deflate")
    with rasterio.open(result_path, "w", **profile) as output:
        output.write(mosaic)
        output.set_band_description(1, f"{product} elevation above EGM2008 geoid")
        output.set_band_unit(1, "m")
        output.update_tags(
            SOURCE=product_url, LICENSE=license_name,
            PROCESSING="Native-grid mosaic and crop to bbox of Manse-gu plus 1 km",
        )

    with rasterio.open(result_path) as result:
        raster = result.read(1, masked=True)
        inside = geometry_mask([district], out_shape=raster.shape, transform=result.transform, invert=True)
        supported = inside & ~np.ma.getmaskarray(raster) & np.isfinite(raster.data)
        if not np.array_equal(inside, supported):
            raise ValueError("NoData cells occur inside Manse-gu")
        checks = {
            "product": product, "source_url": product_url, "license": license_name,
            "boundary": BOUNDARY.name,
            "boundary_sha256": digest(BOUNDARY),
            "buffer_m": 1000,
            "source_tiles": source_metadata,
            "analysis_tiff": {
                "name": result_path.name,
                "bytes": result_path.stat().st_size,
                "sha256": digest(result_path),
                **describe(result),
                "valid_district_cells": int(supported.sum()),
                "district_cells_total": int(inside.sum()),
                "range_district_elevation_m": [float(raster.data[supported].min()), float(raster.data[supported].max())],
            },
            "bio_valley_stops": {},
        }
        geod = Geod(ellps="WGS84")
        for stop, (lon, lat) in STOPS.items():
            sample = next(result.sample([(lon, lat)], masked=True))[0]
            if np.ma.is_masked(sample) or not np.isfinite(sample):
                raise ValueError(f"Invalid raster value at GBIS stop {stop}")
            lon_size = geod.inv(lon, lat, lon + result.res[0], lat)[2]
            lat_size = geod.inv(lon, lat, lon, lat + result.res[1])[2]
            checks["bio_valley_stops"][stop] = {
                "longitude": lon, "latitude": lat, "nearest_cell_elevation_m": float(sample),
                "local_pixel_size_xy_m": [round(lon_size, 3), round(lat_size, 3)],
            }
    verification = DIRECTORY / "copernicus_verification.json"
    verification.write_text(json.dumps(checks, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
