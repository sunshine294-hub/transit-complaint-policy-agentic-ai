"""Build a 5 m Manse-gu DEM from NGII contour and spot-height source layers.

The source GeoPackage must expose ``contours`` and ``spot_heights`` layers with
an ``elevation_m`` attribute. Cross-validation measures reconstruction of held-out
map spot heights while contour constraints remain available.
"""

import argparse
import csv
import gc
import hashlib
import json
import math
import os
import platform
import time
import warnings
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pyogrio
import rasterio
import scipy
import shapely
from affine import Affine
from pyproj import CRS, Transformer
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.windows import Window
from scipy.interpolate import CloughTocher2DInterpolator, LinearNDInterpolator
from scipy.spatial import Delaunay, cKDTree
from shapely.geometry import mapping, shape
from shapely.ops import transform, unary_union


HERE = Path(__file__).resolve().parent
DATA = HERE.parents[2]
BOUNDARY = DATA / "geography/manse_gu_boundary_2026-10-01.geojson"
CRS_NAME = "EPSG:5186"
GRID_METRES = 5.0
NODATA = -9999.0
METHODS = ("linear", "clough_tocher")
STARTED = time.perf_counter()


def log(message):
    timestamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    print(f"[{timestamp}; +{time.perf_counter() - STARTED:.1f}s] {message}", flush=True)


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="Normalized elevation GeoPackage")
    parser.add_argument("--output-dir", type=Path, default=HERE / "manse_dem_5m")
    parser.add_argument("--contour-spacing", type=float, default=10.0,
                        help="Maximum spacing between sampled contour vertices, metres (default 10)")
    parser.add_argument("--contour-simplify", type=float, default=0.5,
                        help="Horizontal contour simplification tolerance, metres (default 0.5; 0 disables)")
    parser.add_argument("--buffer-metres", type=float, default=1000.0,
                        help="Source support beyond the district boundary (default 1000)")
    parser.add_argument("--chunk-rows", type=int, default=128)
    args = parser.parse_args()
    if args.contour_spacing <= 0 or args.buffer_metres < 0 or args.contour_simplify < 0 or args.chunk_rows <= 0:
        parser.error("Spacing and chunk rows must be positive; buffer and simplification must be nonnegative")
    return args


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def district_geometry():
    document = json.loads(BOUNDARY.read_bytes())
    geographic = unary_union([shape(feature["geometry"]) for feature in document["features"]])
    project = Transformer.from_crs("EPSG:4326", CRS_NAME, always_xy=True).transform
    district = transform(project, geographic)
    if district.is_empty or not district.is_valid:
        raise ValueError("District boundary is empty or invalid")
    return district


def read_layer(path, layer, support):
    info = pyogrio.read_info(path, layer=layer)
    if not info["crs"]:
        raise ValueError(f"Source CRS missing in {layer}")
    source_crs = CRS.from_user_input(info["crs"])
    project = Transformer.from_crs(CRS_NAME, source_crs, always_xy=True)
    bounds = project.transform_bounds(*support.bounds, densify_pts=21)
    field_names = {str(name).lower(): str(name) for name in info["fields"]}
    identifier = field_names.get("ufid")
    columns = ["elevation_m"] + ([identifier] if identifier else [])
    frame = pyogrio.read_dataframe(path, layer=layer, columns=columns, bbox=bounds)
    frame = frame.to_crs(CRS_NAME)
    frame = frame.loc[frame.geometry.intersects(support)].copy()
    values = np.asarray(frame["elevation_m"], dtype=np.float64)
    if frame.empty or not np.isfinite(values).all():
        raise ValueError(f"Empty layer or nonfinite elevation in {layer}")
    if frame.geometry.is_empty.any() or not frame.geometry.is_valid.all():
        raise ValueError(f"Empty or invalid source geometry in {layer}")
    duplicates_removed = 0
    if identifier:
        identifiers = frame[identifier]
        present = identifiers.notna() & identifiers.astype(str).str.strip().ne("")
        repeated = frame.loc[present & identifiers.duplicated(keep=False)]
        for value, group in repeated.groupby(identifier, sort=False):
            if not np.allclose(group.elevation_m, group.elevation_m.iloc[0], atol=1e-9, rtol=0):
                raise ValueError(f"Conflicting heights for source UFID {value} in {layer}")
            if not group.geometry.geom_equals_exact(group.geometry.iloc[0], tolerance=0.001).all():
                raise ValueError(f"Conflicting geometry for source UFID {value} in {layer}")
        duplicate_mask = present & identifiers.duplicated(keep="first")
        duplicates_removed = int(duplicate_mask.sum())
        frame = frame.loc[~duplicate_mask].copy()
    before_clip = len(frame)
    if layer == "contours":
        if not frame.geom_type.isin(["LineString", "MultiLineString"]).all():
            raise ValueError("Contour source contains geometry other than line strings")
        frame.geometry = shapely.intersection(frame.geometry.array, support)
        frame = frame.loc[~frame.geometry.is_empty & (frame.geometry.length > 0)].copy()
    elif not frame.geom_type.eq("Point").all():
        raise ValueError("Spot-height source contains geometry other than points")
    if frame.empty:
        raise ValueError(f"No usable features after clipping {layer}")
    frame.attrs["input_preparation"] = {
        "source_crs": source_crs.to_string(),
        "source_id_field": identifier,
        "identical_ufid_duplicates_removed": duplicates_removed,
        "features_before_contour_clip": before_clip,
        "features_after_preparation": len(frame),
        "prepared_bounds_epsg5186": frame.total_bounds.tolist(),
        "contours_clipped_to_buffered_district": layer == "contours",
    }
    return frame


def line_parts(geometry):
    if geometry.geom_type == "LineString":
        yield geometry
    elif geometry.geom_type in ("MultiLineString", "GeometryCollection"):
        for part in geometry.geoms:
            yield from line_parts(part)


def contour_samples(frame, spacing, simplify_tolerance):
    coordinates = []
    heights = []
    original_vertices = 0
    simplified_vertices = 0
    for row in frame.itertuples():
        for part in line_parts(row.geometry):
            original_vertices += len(part.coords)
            simplified = part.simplify(simplify_tolerance, preserve_topology=True)
            simplified_vertices += len(simplified.coords)
            dense = shapely.segmentize(simplified, max_segment_length=spacing)
            points = np.asarray(dense.coords, dtype=np.float64)[:, :2]
            coordinates.append(points)
            heights.append(np.full(len(points), row.elevation_m, dtype=np.float64))
    report = {
        "horizontal_simplification_tolerance_metres": simplify_tolerance,
        "preserve_topology": True,
        "vertices_before_simplification": original_vertices,
        "vertices_after_simplification": simplified_vertices,
        "maximum_sample_spacing_metres": spacing,
        "sampled_vertices": sum(map(len, coordinates)),
    }
    return np.concatenate(coordinates), np.concatenate(heights), report


def combine_constraints(contour_xy, contour_z, spot_xy, spot_z, conflict_path=None):
    xy = np.round(np.concatenate([contour_xy, spot_xy]), decimals=3)
    z = np.concatenate([contour_z, spot_z])
    is_spot = np.arange(len(z)) >= len(contour_z)
    unique, inverse, counts = np.unique(xy, axis=0, return_inverse=True, return_counts=True)
    totals = np.bincount(inverse, weights=z, minlength=len(unique))
    selected = totals / counts
    minima = np.full(len(unique), np.inf)
    maxima = np.full(len(unique), -np.inf)
    np.minimum.at(minima, inverse, z)
    np.maximum.at(maxima, inverse, z)
    order = np.argsort(inverse, kind="stable")
    starts = np.r_[0, np.cumsum(counts)]
    conflicts = []
    for group in np.flatnonzero(counts > 1):
        rows = order[starts[group]:starts[group + 1]]
        preferred = rows[is_spot[rows]]
        if not len(preferred):
            preferred = rows
        selected[group] = np.median(z[preferred])
        if maxima[group] - minima[group] > 0.1:
            conflicts.append({
                "x": unique[group, 0], "y": unique[group, 1],
                "source_rows": int(counts[group]), "spot_rows": int(is_spot[rows].sum()),
                "minimum_elevation_m": minima[group], "maximum_elevation_m": maxima[group],
                "selected_elevation_m": selected[group],
            })
    if conflict_path is not None:
        columns = ["x", "y", "source_rows", "spot_rows", "minimum_elevation_m",
                   "maximum_elevation_m", "selected_elevation_m"]
        with conflict_path.open("w", newline="", encoding="utf-8-sig") as stream:
            writer = csv.DictWriter(stream, fieldnames=columns)
            writer.writeheader()
            writer.writerows(conflicts)
    report = {
        "coordinate_rounding_metres": 0.001,
        "input_rows": len(z), "unique_coordinates": len(unique),
        "duplicate_coordinate_groups": int((counts > 1).sum()),
        "groups_with_height_range_over_0_1m": len(conflicts),
        "maximum_coincident_height_range_m": float((maxima - minima).max()),
        "policy": "Round XY to 1 mm; use spot heights when present; median within preferred source type; retain all conflicts in CSV",
    }
    return unique, selected, report


def scores(observed, predicted):
    valid = np.isfinite(predicted)
    error = predicted[valid] - observed[valid]
    result = {"total": len(observed), "predicted": int(valid.sum()), "missing": int((~valid).sum())}
    if len(error):
        result.update({
            "mae_m": float(np.abs(error).mean()), "rmse_m": float(np.sqrt(np.mean(error ** 2))),
            "bias_m": float(error.mean()), "median_absolute_error_m": float(np.median(np.abs(error))),
            "p95_absolute_error_m": float(np.percentile(np.abs(error), 95)),
            "maximum_absolute_error_m": float(np.abs(error).max()),
        })
    return result


def interpolators(xy, heights):
    origin = xy.mean(axis=0)
    log(f"Building shared Delaunay triangulation from {len(xy):,} unique constraints")
    triangulation = Delaunay(xy - origin)
    log(f"Delaunay complete: {len(triangulation.simplices):,} triangles")
    linear = LinearNDInterpolator(triangulation, heights, fill_value=np.nan)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cubic = CloughTocher2DInterpolator(triangulation, heights, fill_value=np.nan, maxiter=800)
    messages = [str(item.message) for item in caught]
    log(f"Linear and Clough-Tocher models ready; cubic warnings: {len(messages)}")
    return origin, {"linear": linear, "clough_tocher": cubic}, messages


def cross_validate(contour_xy, contour_z, spot_xy, spot_z, district, output_dir):
    rounded_spot_xy = np.round(spot_xy, decimals=3)
    inside = shapely.covers(district, shapely.points(rounded_spot_xy))
    # Fold grouping uses the same 1 mm positions as final constraint deduplication.
    # Coincident spots therefore stay in the same held-out block.
    blocks = np.floor(rounded_spot_xy / 250).astype(np.int64)
    folds = ((blocks[:, 0] * 73856093) ^ (blocks[:, 1] * 19349663)) % 5
    predictions = {method: np.full(len(spot_xy), np.nan) for method in METHODS}
    fold_reports = []
    warning_messages = []
    for fold in range(5):
        held_out = inside & (folds == fold)
        training = ~held_out
        if not held_out.any():
            continue
        log(f"Cross-validation fold {fold + 1}/5: {held_out.sum():,} held-out spots")
        xy, z, conflicts = combine_constraints(contour_xy, contour_z, spot_xy[training], spot_z[training])
        origin, models, messages = interpolators(xy, z)
        warning_messages.extend(messages)
        for method, model in models.items():
            predicted = model(spot_xy[held_out] - origin)
            predictions[method][held_out] = predicted
            fold_reports.append({"fold": fold, "method": method, **scores(spot_z[held_out], predicted)})
        del models, xy, z
        gc.collect()

    with (output_dir / "heldout_spot_predictions.csv").open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(["x_epsg5186", "y_epsg5186", "fold", "observed_map_elevation_m", "linear_m", "clough_tocher_m"])
        for index in np.flatnonzero(inside):
            values = [predictions[method][index] for method in METHODS]
            writer.writerow([*spot_xy[index], int(folds[index]), spot_z[index],
                             *[float(value) if np.isfinite(value) else "" for value in values]])
    summary = {}
    for method in METHODS:
        summary[method] = {}
        for name, selection in [("all", inside), ("lowland_z_le_10m", inside & (spot_z <= 10)),
                                ("higher_z_gt_10m", inside & (spot_z > 10))]:
            summary[method][name] = scores(spot_z[selection], predictions[method][selection])
    return {
        "method": "Five spatial-block folds of map spot heights; all contours retained",
        "block_width_metres": 250, "fold_assignment": "((floor(round(x,3)/250)*73856093) XOR (floor(round(y,3)/250)*19349663)) mod 5",
        "interpretation": "Same-cartography held-out reconstruction; method-selection folds; not independent field-survey accuracy",
        "folds": fold_reports, "summary": summary, "warnings": sorted(set(warning_messages)),
    }


def grid_definition(district):
    left, bottom, right, top = district.bounds
    left = math.floor(left / GRID_METRES) * GRID_METRES
    bottom = math.floor(bottom / GRID_METRES) * GRID_METRES
    right = math.ceil(right / GRID_METRES) * GRID_METRES
    top = math.ceil(top / GRID_METRES) * GRID_METRES
    width = int(round((right - left) / GRID_METRES))
    height = int(round((top - bottom) / GRID_METRES))
    return from_origin(left, top, GRID_METRES, GRID_METRES), width, height


def write_candidates(models, origin, district, xy, z, args):
    affine, width, height = grid_definition(district)
    profile = dict(driver="GTiff", width=width, height=height, count=1, dtype="float32",
                   crs=CRS_NAME, transform=affine, nodata=NODATA, compress="deflate",
                   tiled=True, blockxsize=256, blockysize=256, BIGTIFF="IF_SAFER")
    paths = {method: args.output_dir / f"candidate_{method}.tif" for method in METHODS}
    handles = {method: rasterio.open(path, "w", **profile) for method, path in paths.items()}
    stats = {method: {"inside_cells": 0, "valid_inside_cells": 0, "outside_source_height_range_cells": 0,
                      "minimum_m": np.inf, "maximum_m": -np.inf} for method in METHODS}
    tree = cKDTree(xy)
    maximum_nearest_source = 0.0
    distance_histogram = np.zeros(7, dtype=np.int64)
    distance_edges = np.array([0, 10, 25, 50, 100, 250, 500, np.inf])
    try:
        for row in range(0, height, args.chunk_rows):
            count = min(args.chunk_rows, height - row)
            local = affine * Affine.translation(0, row)
            mask = geometry_mask([mapping(district)], out_shape=(count, width), transform=local, invert=True)
            local_rows, columns = np.nonzero(mask)
            coordinates = np.column_stack([affine.c + (columns + 0.5) * GRID_METRES,
                                           affine.f - (row + local_rows + 0.5) * GRID_METRES])
            if len(coordinates):
                distances = tree.query(coordinates, k=1)[0]
                maximum_nearest_source = max(maximum_nearest_source, float(distances.max()))
                distance_histogram += np.histogram(distances, bins=distance_edges)[0]
            for method, model in models.items():
                values = np.asarray(model(coordinates - origin), dtype=np.float64)
                valid = np.isfinite(values)
                item = stats[method]
                item["inside_cells"] += len(values)
                item["valid_inside_cells"] += int(valid.sum())
                if valid.any():
                    item["minimum_m"] = min(item["minimum_m"], float(values[valid].min()))
                    item["maximum_m"] = max(item["maximum_m"], float(values[valid].max()))
                    item["outside_source_height_range_cells"] += int(((values[valid] < z.min() - 1e-5) | (values[valid] > z.max() + 1e-5)).sum())
                raster = np.full((count, width), NODATA, dtype=np.float32)
                raster[local_rows[valid], columns[valid]] = values[valid].astype(np.float32)
                handles[method].write(raster, 1, window=Window(0, row, width, count))
            if row % (args.chunk_rows * 10) == 0:
                log(f"Raster rows {row:,}/{height:,}")
    finally:
        for handle in handles.values():
            handle.close()
    for item in stats.values():
        item["missing_inside_cells"] = item["inside_cells"] - item["valid_inside_cells"]
        item["valid_inside_fraction"] = item["valid_inside_cells"] / max(item["inside_cells"], 1)
        item["outside_source_height_range_fraction"] = (
            item["outside_source_height_range_cells"] / max(item["valid_inside_cells"], 1)
        )
        if not item["valid_inside_cells"]:
            item["minimum_m"] = item["maximum_m"] = None
    return paths, stats, {
        "width": width, "height": height, "resolution_metres": GRID_METRES,
        "affine": list(affine)[:6], "crs": CRS_NAME,
        "maximum_nearest_constraint_distance_m": maximum_nearest_source,
        "nearest_constraint_distance_histogram_metres": {
            "edges": [0, 10, 25, 50, 100, 250, 500, "infinity"], "counts": distance_histogram.tolist(),
        },
    }


def choose_method(validation, raster_stats):
    linear = validation["summary"]["linear"]["all"]
    cubic = validation["summary"]["clough_tocher"]["all"]
    eligible = (
        not validation["warnings"] and cubic.get("predicted", 0) > 0
        and cubic.get("missing", 1) <= linear.get("missing", 0)
        and cubic.get("mae_m", np.inf) < linear.get("mae_m", -np.inf)
        and cubic.get("rmse_m", np.inf) < linear.get("rmse_m", -np.inf)
        and raster_stats["clough_tocher"]["missing_inside_cells"] == 0
        and raster_stats["clough_tocher"]["outside_source_height_range_cells"] == 0
    )
    method = "clough_tocher" if eligible else "linear"
    return method, {
        "selected": method,
        "rule": "Default linear; cubic requires lower held-out MAE and RMSE, no extra missing predictions, no convergence warnings, complete target coverage, and no values beyond source range; no clamping",
        "cubic_eligible": bool(eligible),
    }


def preview(path, district, destination, edge_fraction=0.0):
    with rasterio.open(path) as raster:
        factor = min(1.0, 1500 / max(raster.width, raster.height))
        data = raster.read(1, out_shape=(max(1, round(raster.height * factor)), max(1, round(raster.width * factor))), masked=True)
        bounds = raster.bounds
    figure, axis = plt.subplots(figsize=(11, 9), constrained_layout=True)
    image = axis.imshow(data, extent=[bounds.left, bounds.right, bounds.bottom, bounds.top],
                        origin="upper", cmap="terrain", interpolation="nearest")
    gpd.GeoSeries([district], crs=CRS_NAME).boundary.plot(ax=axis, color="#262626", linewidth=0.4)
    axis.set_aspect("equal")
    axis.set_title("Manse-gu DEM, 5 m grid\nNGII 2024 contours and spot heights")
    if edge_fraction:
        axis.text(0.01, 0.01, f"Linear interpolation; {edge_fraction:.3%} nearest-source edge fill",
                  transform=axis.transAxes, fontsize=9,
                  bbox={"facecolor": "white", "alpha": 0.9, "edgecolor": "none"})
    axis.set_xlabel("Easting, EPSG:5186 (m)")
    axis.set_ylabel("Northing, EPSG:5186 (m)")
    figure.colorbar(image, ax=axis, label="Source-map elevation (m)", shrink=0.75)
    figure.savefig(destination, dpi=170)
    plt.close(figure)


def main():
    args = arguments()
    args.source = args.source.resolve()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    district = district_geometry()
    support = district.buffer(args.buffer_metres)
    log("Reading normalized source layers")
    contours = read_layer(args.source, "contours", support)
    spots = read_layer(args.source, "spot_heights", support)
    log(f"Source preparation complete: {len(contours):,} contours, {len(spots):,} spot heights")
    contour_xy, contour_z, contour_preparation = contour_samples(
        contours, args.contour_spacing, args.contour_simplify
    )
    spot_xy = np.column_stack([spots.geometry.x, spots.geometry.y])
    spot_z = np.asarray(spots.elevation_m, dtype=np.float64)
    log(f"Constraints: {len(contour_z):,} contour samples, {len(spot_z):,} spot heights")
    validation = cross_validate(contour_xy, contour_z, spot_xy, spot_z, district, args.output_dir)
    xy, z, conflicts = combine_constraints(contour_xy, contour_z, spot_xy, spot_z,
                                          args.output_dir / "coincident_height_conflicts.csv")
    origin, models, final_warnings = interpolators(xy, z)
    validation["warnings"] = sorted(set(validation["warnings"] + final_warnings))
    candidates, raster_stats, grid = write_candidates(models, origin, district, xy, z, args)
    method, selection = choose_method(validation, raster_stats)
    final = args.output_dir / "manse_gu_contour_spot_dem_5m.tif"
    os.replace(candidates[method], final)
    for other in candidates.values():
        if other.exists():
            other.unlink()
    with rasterio.open(final, "r+") as output:
        output.set_band_unit(1, "m")
        output.set_band_description(1, "Interpolated source-map ground elevation")
        output.update_tags(
            source="NGII topographic contour and spot-height layers",
            interpolation=method, output_grid_spacing_metres="5",
            contour_maximum_vertex_spacing_metres=str(args.contour_spacing),
            vertical_datum="not established from supplied source metadata",
            validation="same-cartography spatial-block spot-height holdout",
        )
    selected_stats = raster_stats[method]
    complete = selected_stats["missing_inside_cells"] == 0
    report = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "status": "complete" if complete else "partial_source_coverage",
        "source": str(args.source), "source_sha256": file_hash(args.source),
        "district_boundary": str(BOUNDARY), "district_boundary_sha256": file_hash(BOUNDARY),
        "target": "entire Manse-gu polygon including islands", "district_area_km2": district.area / 1e6,
        "source_support_buffer_metres": args.buffer_metres,
        "source_contour_features": len(contours), "source_spot_features": len(spots),
        "input_preparation": {"contours": contours.attrs["input_preparation"],
                              "spot_heights": spots.attrs["input_preparation"]},
        "contour_preparation": contour_preparation,
        "contour_sample_maximum_spacing_metres": args.contour_spacing,
        "contour_sample_points": len(contour_z),
        "source_height_minimum_m": float(z.min()), "source_height_maximum_m": float(z.max()),
        "negative_spot_height_rows": int((spot_z < 0).sum()),
        "coincident_constraints": conflicts,
        "cross_validation": validation, "method_selection": selection,
        "grid": grid, "candidate_raster_statistics": raster_stats,
        "selected_raster_statistics": selected_stats,
        "output": final.name, "output_sha256": file_hash(final),
        "vertical_datum": "not established from supplied source metadata",
        "limits": [
            "5 m denotes raster cell spacing; field-survey vertical accuracy has not been established",
            "Delaunay interpolation uses sampled contour vertices; contour segments are not enforced as constrained-TIN breaklines",
            "Cross-validation retains contours from the same source map; performance is reconstruction consistency",
            "Outside the source convex hull, district cells remain NoData; no nearest-neighbour extrapolation is applied",
        ],
        "software": {"python": platform.python_version(), "numpy": np.__version__,
                     "scipy": scipy.__version__, "rasterio": rasterio.__version__, "shapely": shapely.__version__},
        "method_references": [
            "https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.LinearNDInterpolator.html",
            "https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.CloughTocher2DInterpolator.html",
        ],
        "elapsed_seconds": time.perf_counter() - STARTED,
    }
    write_json(args.output_dir / "validation.json", report)
    preview(final, district, args.output_dir / "dem_preview.png")
    print(json.dumps({"status": report["status"], "selected": method, **selected_stats}, indent=2), flush=True)
    if not complete:
        raise SystemExit("Partial DEM saved. Source coverage leaves district cells unfilled; inspect validation.json")


if __name__ == "__main__":
    main()
