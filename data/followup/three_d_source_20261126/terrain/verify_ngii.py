"""Verify the user-downloaded NGII IMG and export its unchanged grid as GeoTIFF."""

import hashlib
import json
import zipfile
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import geometry_mask
from shapely.geometry import Point, box, mapping, shape
from shapely.ops import transform, unary_union


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
DEST = HERE / "ngii_37616_2025"
ZIP = next(DATA.glob("*37616*2025.zip"))


def main():
    DEST.mkdir(exist_ok=True)
    with zipfile.ZipFile(ZIP) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError(f"Corrupt ZIP member {bad}")
        member = "37616/37616.img"
        contents = archive.read(member)
    image = DEST / "37616.img"
    image.write_bytes(contents)

    boundary_file = DATA / "geography/manse_gu_boundary_2026-10-01.geojson"
    boundary = unary_union([shape(f["geometry"]) for f in json.loads(boundary_file.read_bytes())["features"]])
    with rasterio.open(image) as raster:
        project = Transformer.from_crs("EPSG:4326", raster.crs, always_xy=True).transform
        district = transform(project, boundary)
        coverage = box(*raster.bounds)
        values = raster.read(1, masked=True)
        inside = geometry_mask([mapping(district)], out_shape=values.shape, transform=raster.transform, invert=True)
        valid = ~np.ma.getmaskarray(values)
        sites = {}
        for station, lon, lat in [("60023", 126.7652333, 37.17245), ("60022", 126.7653333, 37.17265)]:
            x, y = project(lon, lat)
            included = coverage.covers(Point(x, y))
            value = next(raster.sample([(x, y)], masked=True))[0] if included else np.ma.masked
            sites[station] = {
                "longitude": lon, "latitude": lat,
                "inside_raster": included,
                "elevation_value": None if np.ma.is_masked(value) else float(value),
            }
        geotiff = DEST / "37616_ngii_dem_2025_90m.tif"
        with rasterio.open(geotiff, "w", driver="GTiff", width=raster.width, height=raster.height,
                           count=1, dtype=raster.dtypes[0], crs=raster.crs,
                           transform=raster.transform, nodata=raster.nodata, compress="deflate") as output:
            output.write(raster.read())
        with rasterio.open(geotiff) as output:
            assert output.crs == raster.crs and output.transform == raster.transform
            assert np.array_equal(output.read(), raster.read())
        report = {
            "checked_on": "2026-11-26",
            "source_zip": ZIP.relative_to(DATA).as_posix(),
            "source_zip_bytes": ZIP.stat().st_size,
            "source_zip_sha256": hashlib.file_digest(ZIP.open("rb"), "sha256").hexdigest(),
            "zip_crc_passed": True,
            "source_member": member,
            "source_member_sha256": hashlib.sha256(contents).hexdigest(),
            "driver": raster.driver,
            "crs": raster.crs.to_string(),
            "resolution_metres": list(raster.res),
            "width": raster.width, "height": raster.height,
            "bounds_projected": list(raster.bounds),
            "nodata": raster.nodata,
            "valid_cells": int(valid.sum()),
            "district_cell_centres_in_raster": int(inside.sum()),
            "valid_district_cells": int((inside & valid).sum()),
            "district_projected_area_km2": district.area / 1e6,
            "district_area_intersecting_raster_km2": district.intersection(coverage).area / 1e6,
            "district_area_coverage_fraction": district.intersection(coverage).area / district.area,
            "full_district_covered": coverage.covers(district),
            "bio_valley_stations": sites,
            "vertical_datum": "not specified in IMG metadata or ZIP",
            "geotiff_grid_and_values_equal_to_source": True,
            "geotiff_sha256": hashlib.file_digest(geotiff.open("rb"), "sha256").hexdigest(),
        }
    (DEST / "validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
