"""Audit public population alternatives and walking evidence without imputing protected cells."""
import csv
import hashlib
import io
import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

import shapefile
from pyproj import CRS, Transformer
from shapely.geometry import shape, Point
from shapely.ops import transform
from shapely.strtree import STRtree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TO_M = Transformer.from_crs(4326, 5179, always_xy=True).transform
URLS = {
    "ngii_population": "https://www.data.go.kr/data/15059921/fileData.do",
    "crosswalk_catalog": "https://www.data.go.kr/data/15112306/fileData.do",
    "sgis_resolution": "https://link.mods.go.kr/view/map/interactiveMap/userDataView",
}


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(name, obj):
    (HERE / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


def write_csv(name, rows):
    if not rows:
        return
    with (HERE / name).open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def layer(path):
    """Read raw labels; raw val=0 with N/A is never a population observation."""
    with ZipFile(path) as z:
        assert z.testzip() is None
        crs = CRS.from_wkt(z.read("vl_blk.prj").decode("ascii"))
        crs = crs.source_crs if crs.is_bound else crs
        # Source has a bound-CRS wrapper; authority and projection parameters are authoritative.
        assert crs.to_json_dict().get("id") == {"authority": "EPSG", "code": 5179}
        assert {p.code:p.value for p in crs.coordinate_operation.params} == {p.code:p.value for p in CRS.from_epsg(5179).coordinate_operation.params}
        with shapefile.Reader(**{x: io.BytesIO(z.read("vl_blk." + x)) for x in ("shp", "shx", "dbf")}, encoding="utf8") as f:
            out = {}
            for item in f.iterShapeRecords():
                a = item.record.as_dict()
                label, val, gid = a["lbl"].strip(), a["val"], a["gid"]
                if label == "N/A":
                    assert val == 0
                    status, count = "suppressed", None
                elif label == "":
                    assert val is None
                    status, count = "blank_in_source", None
                else:
                    assert float(label) == val and val >= 0 and int(val) == val
                    status, count = "published", int(val)
                geom = shape(item.shape.__geo_interface__)
                assert geom.is_valid and geom.area == 250000 and gid not in out
                out[gid] = dict(status=status, count=count, geometry=geom)
    return out


def acquire_metadata():
    results = []
    for key, url in URLS.items():
        try:
            with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=18) as r:
                body, status = r.read(), r.status
                name = key + ".source.html"
                (HERE / name).write_bytes(body)
                results.append(dict(url=url, status=status, bytes=len(body), path=name, sha256=digest(HERE/name)))
        except Exception as e:
            results.append(dict(url=url, status="request_failed", error=str(e)))
    write_json("metadata_acquisition.json", dict(retrieved_at=datetime.now(timezone.utc).isoformat(), requests=results))


def main():
    inputs = []
    def source(rel):
        p = ROOT / rel
        inputs.append(p)
        return p
    cells = json.loads(source("vulnerability_map/output/cells.geojson").read_text(encoding="utf8"))["features"]
    priority = read_csv(source("vulnerability_map/output/priority_500m.csv"))
    priority_ids = {r["grid_id"] for r in priority}
    old = read_csv(source("data/geography/ngii_population_500m/manse_gu_ngii_population_age65_500m_202410.csv"))
    old = {r["grid_id"]: r for r in old}
    rawdir = ROOT / "data/원본_격자인구"
    total24p = source(next(rawdir.glob("*총 인구*202410.zip")).relative_to(ROOT))
    age24p = source(next(rawdir.glob("*고령 인구*202410.zip")).relative_to(ROOT))
    total26p = source(next(rawdir.glob("*202604.zip")).relative_to(ROOT))
    total24, age24, total26 = layer(total24p), layer(age24p), layer(total26p)
    population_rows, mismatches = [], []
    for f in cells:
        p, gid = f["properties"], f["properties"]["grid_id"]
        r = dict(grid_id=gid, town=p["town"], overlap_share=p["overlap_share"], sgis_2024_total=p["population"],
                 sgis_2024_status="published" if p["population"] is not None else "not_published",
                 whole_grid_outside_500m=p["status_500"] == "outside", original_priority=gid in priority_ids)
        for key, data in (("ngii_202410_total", total24), ("ngii_202410_age65", age24), ("ngii_202604_total", total26)):
            entry = data.get(gid)
            r[key] = entry["count"] if entry else None
            r[key + "_status"] = entry["status"] if entry else "grid_not_in_source"
        if gid in total24 and gid in total26:
            assert total24[gid]["geometry"].equals(total26[gid]["geometry"]), gid
        # Recheck the old processed results directly against original DBF attributes.
        for key, field in (("ngii_202410_total", "ngii_population_total"), ("ngii_202410_age65", "ngii_population_age65_plus")):
            expected = int(old[gid][field]) if old[gid][field] else None
            if r[key] != expected:
                mismatches.append(gid + ":" + key)
        r["ngii_202410_age65_share_pct"] = 100*r["ngii_202410_age65"]/r["ngii_202410_total"] if r["ngii_202410_total"] and r["ngii_202410_age65"] is not None else None
        r["sgis_missing_has_distinct_202604_resident_population"] = p["population"] is None and r["ngii_202604_total"] is not None
        population_rows.append(r)
    assert not mismatches, mismatches
    write_csv("population_source_comparison.csv", population_rows)
    missing = [r for r in population_rows if r["sgis_2024_total"] is None]
    pri = [r for r in population_rows if r["original_priority"]]
    same_period_pri = {r["grid_id"] for r in population_rows if r["whole_grid_outside_500m"] and (r["ngii_202410_total"] or 0)>0}
    newer_pri = {r["grid_id"] for r in population_rows if r["whole_grid_outside_500m"] and (r["ngii_202604_total"] or 0)>0}
    crosswalk = read_csv(source("data/geography/ngii_population_500m/manse_priority_age65_gaps_parent_crosswalk_202410.csv"))
    parents = read_csv(source("data/geography/ngii_population_500m/manse_priority_parent_population_1km_202410.csv"))
    parent_index = {r["grid_id_1km"]: r for r in parents}
    parent_rows = []
    for r in crosswalk:
        p = parent_index[r["grid_id_1km"]]
        parent_rows.append(dict(grid_id_500m=r["grid_id_500m"], grid_id_1km=r["grid_id_1km"], town=r["town_500m"],
                                context_age65_share_pct=p["ngii_age65_plus_share_pct"], context_only=True,
                                child_value_inferred=False, child_missing_status=r["ngii_age65_plus_status_500m"]))
    write_csv("age65_parent_context.csv", parent_rows)
    # Rank sensitivity: known values only. This is not a claim about missing cells' ranks.
    common = [r for r in pri if r["ngii_202410_total"] is not None]
    rank_rows = []
    for k in (10, 20, 30):
        sg = sorted(common, key=lambda r: (-r["sgis_2024_total"],r["grid_id"]))[:k]
        ng = sorted(common, key=lambda r: (-r["ngii_202410_total"],r["grid_id"]))[:k]
        rank_rows.append(dict(top_k=k, comparable_candidate_grids=len(common), overlap=len({r["grid_id"] for r in sg}&{r["grid_id"] for r in ng}),
                              excluded_missing_candidate_grids=len(pri)-len(common), tie_breaker="grid_id"))
    write_csv("population_priority_sensitivity.csv", rank_rows)
    details = json.loads(source("vulnerability_map/output/walk_details.json").read_text(encoding="utf8"))
    crosspath = source("data/followup/field/manse_gu_crosswalks_20230210.geojson")
    crossfeatures = json.loads(crosspath.read_text(encoding="utf8"))["features"]
    crossgeoms = [transform(TO_M, shape(f["geometry"])) for f in crossfeatures]
    tree = STRtree(crossgeoms)
    walk_rows, sample_rows = [], []
    for pr in priority:
        gid = pr["grid_id"]
        index = details["grids"][gid]
        path = source("vulnerability_map/"+index["detail_url"])
        assert digest(path) == index["detail_sha256"]
        d = json.loads(path.read_text(encoding="utf8"))
        samples = d["samples"]
        valid, sensitive = [], []
        for s in samples:
            c = s["candidates"][0] if s["candidates"] else None
            row = dict(grid_id=gid, sample_id=s["id"], status=s["status"], stop_id=c["stop_id"] if c else None,
                       origin_snap_m=c["origin_snap_m"] if c else s.get("origin_snap_m"), stop_snap_m=c["stop_snap_m"] if c else None,
                       walk_minutes_1_2mps=c["walk_minutes"] if c else None, walk_minutes_0_8mps=c["walk_minutes_slow"] if c else None,
                       road_highway_origin=c["origin_highway"] if c else s.get("origin_highway"), road_highway_stop=c["stop_highway"] if c else None,
                       crosswalk_polygons_within_3m_of_model_route=None, min_model_route_to_crosswalk_m=None,
                       stricter_snap_20m_origin_10m_stop_pass=None, field_verified=False)
            if c:
                valid.append(c)
                strict = c["origin_snap_m"] <= 20 and c["stop_snap_m"] <= 10
                sensitive.append(not strict)
                row["stricter_snap_20m_origin_10m_stop_pass"] = strict
                geoms = [transform(TO_M,shape(g)) for g in c["geometry"].values() if g]
                # Spatial co-location only; neither a crossing requirement nor field validation.
                hits = set()
                distances=[]
                for g in geoms:
                    for ix in tree.query(g, predicate="dwithin", distance=3):
                        hits.add(int(ix))
                    ix = tree.nearest(g)
                    distances.append(g.distance(crossgeoms[ix]))
                row["crosswalk_polygons_within_3m_of_model_route"] = len(hits)
                row["min_model_route_to_crosswalk_m"] = round(min(distances),3)
            sample_rows.append(row)
        valid_rows=[r for r in sample_rows if r["grid_id"]==gid and r["status"]=="ok"]
        row=dict(grid_id=gid, town=pr["town"], original_population_rank=int(pr["rank"]), sample_count=len(samples), valid_sample_count=len(valid),
                 unknown_sample_count=len(samples)-len(valid), single_sample=len(samples)==1,
                 samples_failing_stricter_snap=sum(sensitive), all_valid_pass_stricter_snap=bool(valid) and not any(sensitive),
                 samples_over_15min_regular=sum(c["walk_minutes"]>15 for c in valid), samples_over_15min_slow=sum(c["walk_minutes_slow"]>15 for c in valid),
                 samples_model_route_near_registered_crosswalk=sum((r["crosswalk_polygons_within_3m_of_model_route"] or 0)>0 for r in valid_rows),
                 possible_model_walk_min=min((c["walk_minutes"] for c in valid), default=None),
                 possible_model_walk_max=max((c["walk_minutes"] for c in valid), default=None),
                 walk_finding="model_unresolved" if not valid else "model_all_evaluated_over_15min" if all(c["walk_minutes"]>15 for c in valid) else "model_some_within_15min",
                 field_priority_reason="model_unresolved" if not valid else "partial_samples_unresolved" if len(valid)<len(samples) else "single_origin_only" if len(samples)==1 else "snap_sensitive" if any(sensitive) else "all_routes_field_unverified",
                 field_verified=False)
        walk_rows.append(row)
    write_csv("priority_walk_sample_audit.csv", sample_rows)
    write_csv("priority_walk_grid_audit.csv", sorted(walk_rows,key=lambda r:r["original_population_rank"]))
    walk_sensitivity=[]
    evaluable=[r for r in sample_rows if r["status"]=="ok"]
    for speed in (1.2, 0.8):
        for extra in (0, 30, 60, 120):
            field_name="walk_minutes_1_2mps" if speed==1.2 else "walk_minutes_0_8mps"
            walk_sensitivity.append(dict(speed_mps=speed, hypothetical_additional_delay_seconds=extra,
                                         evaluable_model_samples=len(evaluable), unevaluable_samples=len(sample_rows)-len(evaluable),
                                         samples_within_15min=sum(r[field_name]+extra/60<=15 for r in evaluable),
                                         samples_over_15min=sum(r[field_name]+extra/60>15 for r in evaluable),
                                         delay_is_measured=False))
    write_csv("walk_speed_delay_sensitivity.csv",walk_sensitivity)
    field = read_csv(source("data/followup/field/field_observations_template.csv"))
    field_nonempty=[r for r in field if any(r.values())]
    summary = dict(
        population=dict(grids=len(population_rows), sgis_missing=len(missing),
                        missing_sgis_with_published_ngii_202410=sum(r["ngii_202410_total"] is not None for r in missing),
                        missing_sgis_with_published_ngii_202604=sum(r["ngii_202604_total"] is not None for r in missing),
                        ngii_202604_raw_grids=len(total26), ngii_202604_in_target_statuses=Counter(r["ngii_202604_total_status"] for r in population_rows),
                        original_500m_candidates=len(pri), original_candidates_with_published_age65=sum(r["ngii_202410_age65_share_pct"] is not None for r in pri),
                        missing_age65_statuses=Counter(r["ngii_202410_age65_status"] for r in pri if r["ngii_202410_age65_share_pct"] is None),
                        published_age65_share_at_least_20pct=sum((r["ngii_202410_age65_share_pct"] or 0)>=20 for r in pri),
                        missing_age65_with_1km_context=sum(bool(r["context_age65_share_pct"]) for r in parent_rows),
                        distinct_1km_contexts=len({r["grid_id_1km"] for r in parent_rows if r["context_age65_share_pct"]}),
                        ngii_202410_500m_candidates=len(same_period_pri), ngii_202604_500m_candidates=len(newer_pri),
                        original_and_ngii_202410_overlap=len(priority_ids&same_period_pri), original_and_ngii_202604_overlap=len(priority_ids&newer_pri),
                        additional_ngii_202604_candidates_with_missing_sgis=sum(r["grid_id"] in newer_pri and r["sgis_2024_total"] is None for r in population_rows),
                        rank_sensitivity=rank_rows, sgis_cells_imputed=0, protected_counts_inferred=0,
                        old_processed_vs_original_value_mismatches=len(mismatches)),
        walking=dict(priority_grids=len(walk_rows), sample_count=len(sample_rows), sample_statuses=Counter(r["status"] for r in sample_rows),
                     field_priority_reasons=Counter(r["field_priority_reason"] for r in walk_rows),
                     grid_findings=Counter(r["walk_finding"] for r in walk_rows),
                     all_valid_pass_stricter_snap_grids=sum(r["all_valid_pass_stricter_snap"] for r in walk_rows),
                     sample_routes_near_crosswalk_polygon=sum((r["crosswalk_polygons_within_3m_of_model_route"] or 0)>0 for r in sample_rows),
                     registered_crosswalk_polygon_count=len(crossgeoms), field_observation_rows=len(field_nonempty), field_verified_grids=0,
                     speed_delay_sensitivity=walk_sensitivity),
        limitations=["NGII 2024-10 and 2026-04 resident population remain separate from SGIS 2024 census; no missing SGIS values were filled.",
                     "2026-04 total alone cannot provide a same-month 65+ share; older shares were not attached to newer totals.",
                     "1km parents provide context only; 500m suppressed counts were not inferred or allocated.",
                     "All supplied population counts cover whole grids, including cells partly outside Manse-gu.",
                     "Crosswalk polygons date to 2023-02-10; catalog modification in 2026 does not verify current field conditions.",
                     "Crosswalk route co-location uses 3m tolerance; nonintersection does not mean no legal crossing, and intersection does not prove safe access.",
                     "20m/10m snap limits and 15min walk threshold are sensitivity assumptions, not official criteria.",
                     "Model samples do not represent all resident origins; source candidate pool is within 1500m and limited to five stops."])
    summary["inputs_sha256"]={str(p.relative_to(ROOT)).replace('\\','/'):digest(p) for p in dict.fromkeys(inputs)}
    summary["commands"]=["python -B data/followup/validation_20261127/population_walk/build.py", "python -B data/followup/validation_20261127/population_walk/verify.py"]
    summary["counts"]={"population_grids":len(population_rows), "priority_grids":len(walk_rows), "evaluable_model_walk_samples":len(evaluable), "field_observation_rows":len(field_nonempty)}
    summary["acquisition_new_vs_reused"]={"new_population_downloads":0, "new_field_observations":0,
        "new_use_of_previously_downloaded_population":"2026-04 NGII total-population ZIP parsed independently; separate population frame, not SGIS missing-value recovery",
        "reused":"2024-10 raw NGII total/age ZIPs, original SGIS map/priority data, 1km public response crosswalk, OSM exact route geometry, municipal 2023 crosswalk polygons",
        "new_online_metadata":"Official NGII population catalog, Hwaseong crosswalk catalog and SGIS 500m resolution page inspected with web tool on 2026-11-27; local HTML acquisition logged separately."}
    write_json("source_manifest.json",dict(generated_at=datetime.now(timezone.utc).isoformat(), sources=[dict(path=str(p.relative_to(ROOT)).replace('\\','/'), bytes=p.stat().st_size,sha256=digest(p)) for p in dict.fromkeys(inputs)], official_urls=URLS,
                                          population_units="persons per full 500m grid", ngii_reference_months=["2024-10","2026-04"], sgis_reference_year=2024,
                                          municipal_crosswalk_reference_date="2023-02-10", osm_reference_date="2026-11-23"))
    output_names=["population_source_comparison.csv","age65_parent_context.csv","population_priority_sensitivity.csv","priority_walk_sample_audit.csv","priority_walk_grid_audit.csv","walk_speed_delay_sensitivity.csv","source_manifest.json"]
    output_names += [n for n in ("metadata_acquisition.json", "ngii_population.source.html", "crosswalk_catalog.source.html", "sgis_resolution.source.html") if (HERE/n).exists()]
    summary["outputs_sha256"]={name:digest(HERE/name) for name in output_names}
    write_json("summary.json",summary)
    print(json.dumps({"population":summary["population"],"walking":summary["walking"],"counts":summary["counts"]},ensure_ascii=True))


if __name__ == "__main__":
    if "--acquire-metadata" in sys.argv:
        acquire_metadata()
    main()
