"""Fill remaining district cells with nearest original elevation constraints.

Existing interpolated values stay bit-identical. A byte support raster identifies
outside pixels (0), interpolated pixels (1), and nearest-constraint edge fills (2).
The interpolation-only raster is retained to make retries recoverable.
"""

import argparse
import copy
import hashlib
import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from rasterio.features import geometry_mask
from rasterio.windows import Window
from scipy.spatial import cKDTree
from shapely.geometry import mapping

from build_manse_dem import (
    BOUNDARY, CRS_NAME, GRID_METRES, HERE, NODATA,
    combine_constraints, contour_samples, district_geometry,
    file_hash, log, preview, read_layer, write_json,
)


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=HERE / "manse_dem_5m")
    parser.add_argument("--chunk-rows", type=int, default=128)
    args = parser.parse_args()
    if args.chunk_rows < 1:
        parser.error("Chunk rows must be positive")
    return args


def validate_completed(dem_path, mask_path, report, district, chunk_rows):
    expected = report["edge_completion"]
    if file_hash(dem_path) != report["output_sha256"]:
        raise ValueError("Completed DEM checksum differs from validation.json")
    if file_hash(mask_path) != expected["support_mask_sha256"]:
        raise ValueError("Support-mask checksum differs from validation.json")
    original_hash = hashlib.sha256()
    totals = {"inside_cells": 0, "valid_inside_cells": 0, "interpolated_cells": 0, "nearest_filled_cells": 0}
    with rasterio.open(dem_path) as dem, rasterio.open(mask_path) as support:
        if dem.transform != support.transform or dem.crs != support.crs or dem.shape != support.shape:
            raise ValueError("Support-mask grid differs from DEM")
        for row in range(0, dem.height, chunk_rows):
            count = min(chunk_rows, dem.height - row)
            window = Window(0, row, dem.width, count)
            values = dem.read(1, window=window)
            flags = support.read(1, window=window)
            affine = dem.transform * Affine.translation(0, row)
            inside = geometry_mask([mapping(district)], out_shape=values.shape, transform=affine, invert=True)
            valid = np.isfinite(values) & (values != dem.nodata)
            if not np.array_equal(valid, inside):
                raise ValueError("Completed DEM contains district gaps or values outside the boundary")
            if not np.all(flags[~inside] == 0) or not np.isin(flags[inside], [1, 2]).all():
                raise ValueError("Support-mask classes disagree with district geometry")
            original_hash.update(np.ascontiguousarray(values[flags == 1]).tobytes())
            totals["inside_cells"] += int(inside.sum())
            totals["valid_inside_cells"] += int(valid.sum())
            totals["interpolated_cells"] += int((flags == 1).sum())
            totals["nearest_filled_cells"] += int((flags == 2).sum())
    if original_hash.hexdigest() != expected["original_valid_values_sha256"]:
        raise ValueError("Originally valid interpolated values changed")
    if totals["nearest_filled_cells"] != expected["filled_inside_cells"]:
        raise ValueError("Support-mask extrapolated pixel count differs from report")
    return totals


def build_source_tree(source, report, district):
    support = district.buffer(report["source_support_buffer_metres"])
    contours = read_layer(source, "contours", support)
    spots = read_layer(source, "spot_heights", support)
    spacing = report["contour_sample_maximum_spacing_metres"]
    tolerance = report["contour_preparation"]["horizontal_simplification_tolerance_metres"]
    contour_xy, contour_z, sampling = contour_samples(contours, spacing, tolerance)
    spot_xy = np.column_stack([spots.geometry.x, spots.geometry.y])
    spot_z = np.asarray(spots.elevation_m, dtype=np.float64)
    xy, z, conflicts = combine_constraints(contour_xy, contour_z, spot_xy, spot_z)
    if len(xy) != report["coincident_constraints"]["unique_coordinates"]:
        raise ValueError("Reconstructed source-constraint count differs from DEM generation")
    if sampling != report["contour_preparation"]:
        raise ValueError("Reconstructed contour sampling differs from DEM generation")
    log(f"Nearest-source tree: {len(xy):,} original contour/spot constraints")
    return cKDTree(xy), z


def fill_edges(original, temp_dem, temp_mask, district, tree, source_z, chunk_rows):
    before_hash = hashlib.sha256()
    after_hash = hashlib.sha256()
    distances = []
    assigned_heights = []
    totals = {"inside_cells": 0, "valid_inside_cells": 0, "missing_inside_cells": 0,
              "interpolated_cells": 0, "nearest_filled_cells": 0,
              "minimum_m": np.inf, "maximum_m": -np.inf}
    with rasterio.open(original) as source:
        if source.crs.to_string() != CRS_NAME or source.res != (GRID_METRES, GRID_METRES):
            raise ValueError("Input DEM must use EPSG:5186 and 5 m cells")
        if source.count != 1 or source.dtypes[0] != "float32" or source.nodata != NODATA:
            raise ValueError("Unexpected DEM band, datatype, or NoData value")
        mask_profile = source.profile.copy()
        mask_profile.update(dtype="uint8", nodata=0)
        with rasterio.open(temp_dem, "w", **source.profile) as output, rasterio.open(temp_mask, "w", **mask_profile) as support:
            output.update_tags(**source.tags())
            output.update_tags(edge_fill="nearest original contour/spot elevation constraint", support_mask=temp_mask.name.replace(".tmp", ""))
            output.set_band_unit(1, "m")
            output.set_band_description(1, "Source-map elevation with marked nearest-constraint edge fills")
            support.set_band_description(1, "0 outside district, 1 interpolated, 2 nearest-constraint edge fill")
            support.update_tags(class_0="outside district", class_1="originally interpolated", class_2="nearest original elevation constraint")
            for row in range(0, source.height, chunk_rows):
                count = min(chunk_rows, source.height - row)
                window = Window(0, row, source.width, count)
                values = source.read(1, window=window)
                affine = source.transform * Affine.translation(0, row)
                inside = geometry_mask([mapping(district)], out_shape=values.shape, transform=affine, invert=True)
                original_valid = np.isfinite(values) & (values != source.nodata)
                if (original_valid & ~inside).any():
                    raise ValueError("Original DEM contains valid values outside district boundary")
                missing = inside & ~original_valid
                flags = np.zeros(values.shape, dtype=np.uint8)
                flags[original_valid] = 1
                flags[missing] = 2
                before_hash.update(np.ascontiguousarray(values[original_valid]).tobytes())
                if missing.any():
                    local_rows, columns = np.nonzero(missing)
                    xy = np.column_stack([source.transform.c + (columns + 0.5) * GRID_METRES,
                                          source.transform.f - (row + local_rows + 0.5) * GRID_METRES])
                    distance, index = tree.query(xy, k=1)
                    assigned = source_z[index].astype(np.float32)
                    values[missing] = assigned
                    distances.append(distance)
                    assigned_heights.append(assigned)
                after_hash.update(np.ascontiguousarray(values[original_valid]).tobytes())
                final_valid = np.isfinite(values) & (values != source.nodata)
                if not np.array_equal(final_valid, inside):
                    raise ValueError("Boundary cells remain unfilled or outside pixels acquired data")
                totals["inside_cells"] += int(inside.sum())
                totals["valid_inside_cells"] += int(final_valid.sum())
                totals["interpolated_cells"] += int(original_valid.sum())
                totals["nearest_filled_cells"] += int(missing.sum())
                if final_valid.any():
                    totals["minimum_m"] = min(totals["minimum_m"], float(values[final_valid].min()))
                    totals["maximum_m"] = max(totals["maximum_m"], float(values[final_valid].max()))
                output.write(values, 1, window=window)
                support.write(flags, 1, window=window)
    if before_hash.digest() != after_hash.digest():
        raise ValueError("Interpolated values changed during edge completion")
    distance = np.concatenate(distances) if distances else np.empty(0)
    assigned = np.concatenate(assigned_heights) if assigned_heights else np.empty(0)
    totals["valid_inside_fraction"] = totals["valid_inside_cells"] / totals["inside_cells"]
    info = {
        "method": "Nearest original contour/spot elevation constraint, using the generator's prepared constraints",
        "filled_inside_cells": totals["nearest_filled_cells"],
        "filled_area_km2": totals["nearest_filled_cells"] * GRID_METRES ** 2 / 1e6,
        "filled_fraction_of_inside_cells": totals["nearest_filled_cells"] / totals["inside_cells"],
        "nearest_constraint_distance_maximum_m": float(distance.max()) if len(distance) else None,
        "nearest_constraint_distance_p95_m": float(np.percentile(distance, 95)) if len(distance) else None,
        "assigned_height_minimum_m": float(assigned.min()) if len(assigned) else None,
        "assigned_height_maximum_m": float(assigned.max()) if len(assigned) else None,
        "original_valid_values_sha256": before_hash.hexdigest(),
        "original_valid_values_preserved": True,
        "support_classes": {"0": "outside district", "1": "originally interpolated", "2": "nearest-constraint edge fill"},
        "limit": "Class 2 pixels extrapolate the nearest source height beyond interpolation coverage; their terrain detail is less constrained",
    }
    return totals, info


def main():
    args = arguments()
    args.source = args.source.resolve()
    directory = args.output_dir.resolve()
    validation = directory / "validation.json"
    report = json.loads(validation.read_bytes())
    if file_hash(args.source) != report["source_sha256"]:
        raise ValueError("Source checksum differs from original DEM generation; refusing edge completion")
    if file_hash(BOUNDARY) != report["district_boundary_sha256"]:
        raise ValueError("District boundary changed since original DEM generation")
    dem_path = directory / report["output"]
    mask_path = directory / "manse_gu_dem_5m_support.tif"
    district = district_geometry()
    if "edge_completion" in report:
        totals = validate_completed(dem_path, mask_path, report, district, args.chunk_rows)
        log(f"Already completed; source, output, mask and preserved values verified: {totals}")
        return

    backup = directory / f"{dem_path.stem}_interpolation_only.tif"
    original = backup if backup.exists() else dem_path
    if file_hash(original) != report["output_sha256"]:
        raise ValueError("Original interpolation-only raster differs from validation.json")
    tree, source_z = build_source_tree(args.source, report, district)
    temp_dem = directory / f"{dem_path.name}.tmp"
    temp_mask = directory / f"{mask_path.name}.tmp"
    temp_report = directory / "validation.edge_complete.tmp.json"
    temp_preview = directory / "dem_preview.edge_complete.tmp.png"
    totals, completion = fill_edges(original, temp_dem, temp_mask, district, tree, source_z, args.chunk_rows)
    completed = copy.deepcopy(report)
    completed["interpolation_raster_statistics"] = report["selected_raster_statistics"]
    completed["interpolation_output_sha256"] = report["output_sha256"]
    completed["interpolation_only_output"] = backup.name
    completed["status"] = "complete_with_edge_extrapolation" if completion["filled_inside_cells"] else "complete"
    completed["edge_completion_utc"] = datetime.now(timezone.utc).isoformat()
    completed["selected_raster_statistics"] = totals
    completed["final_raster_statistics"] = totals
    completed["output_sha256"] = file_hash(temp_dem)
    completion["support_mask"] = mask_path.name
    completion["support_mask_sha256"] = file_hash(temp_mask)
    completed["edge_completion"] = completion
    completed["limits"] = [item for item in completed.get("limits", []) if "district cells remain NoData" not in item]
    completed["limits"].append(completion["limit"])
    validate_completed(temp_dem, temp_mask, completed, district, args.chunk_rows)
    preview(temp_dem, district, temp_preview, edge_fraction=completion["filled_fraction_of_inside_cells"])
    write_json(temp_report, completed)
    if not backup.exists():
        shutil.copy2(original, backup)
        if file_hash(backup) != report["output_sha256"]:
            raise ValueError("Interpolation-only backup validation failed")
    os.replace(temp_dem, dem_path)
    os.replace(temp_mask, mask_path)
    os.replace(temp_preview, directory / "dem_preview.png")
    os.replace(temp_report, validation)
    log(json.dumps({"status": completed["status"], **completion}, ensure_ascii=False))


if __name__ == "__main__":
    main()
