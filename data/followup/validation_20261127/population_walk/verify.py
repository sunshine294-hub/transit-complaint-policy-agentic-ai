"""Independent artifact checks against original DBF, map and per-grid route sources."""
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import shapefile
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform
from shapely.strtree import STRtree

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
def read(name):
    with (HERE/name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def number(v): return None if v=="" else float(v)
def main():
    s=json.loads((HERE/"summary.json").read_text(encoding="utf8"))
    checks={}
    for rel,h in s["inputs_sha256"].items():
        assert sha(ROOT/rel)==h,rel
    for rel,h in s["outputs_sha256"].items():
        assert sha(HERE/rel)==h,rel
    checks["input_and_output_hashes"]=True
    pop=read("population_source_comparison.csv")
    assert len({r["grid_id"] for r in pop})==len(pop)==s["population"]["grids"]
    rawdir=ROOT/"data/원본_격자인구"
    for pattern,prefix in (("*총 인구*202410.zip","ngii_202410_total"),("*고령 인구*202410.zip","ngii_202410_age65"),("*202604.zip","ngii_202604_total")):
        path=next(rawdir.glob(pattern))
        with ZipFile(path) as z:
            with shapefile.Reader(**{x:io.BytesIO(z.read("vl_blk."+x)) for x in ("shp","shx","dbf")},encoding="utf8") as reader:
                raw={r["gid"]:r for r in (r.as_dict() for r in reader.records())}
        for r in pop:
            a=raw.get(r["grid_id"])
            expected="grid_not_in_source" if a is None else "suppressed" if a["lbl"]=="N/A" else "blank_in_source" if not a["lbl"] else "published"
            assert r[prefix+"_status"]==expected,r["grid_id"]
            assert number(r[prefix])==(float(a["val"]) if expected=="published" else None),r["grid_id"]
    checks["all_2137_rows_compared_to_three_original_dbfs"]=True
    cells=json.loads((ROOT/"vulnerability_map/output/cells.geojson").read_text(encoding="utf8"))["features"]
    original={f["properties"]["grid_id"]:f["properties"] for f in cells}
    for r in pop:
        assert number(r["sgis_2024_total"])==original[r["grid_id"]]["population"]
        assert (r["whole_grid_outside_500m"]=="True")== (original[r["grid_id"]]["status_500"]=="outside")
    checks["sgis_values_not_imputed"]=True
    grid=read("priority_walk_grid_audit.csv")
    samples=read("priority_walk_sample_audit.csv")
    with (ROOT/"vulnerability_map/output/priority_500m.csv").open(encoding="utf-8-sig",newline="") as f:
        priorities={r["grid_id"] for r in csv.DictReader(f)}
    assert priorities=={r["grid_id"] for r in grid}=={r["grid_id"] for r in samples}
    assert len(grid)==len(samples)==130
    assert Counter(r["status"] for r in samples)==s["walking"]["sample_statuses"]
    projection=Transformer.from_crs(4326,5179,always_xy=True).transform
    polys=json.loads((ROOT/"data/followup/field/manse_gu_crosswalks_20230210.geojson").read_text(encoding="utf8"))["features"]
    cross=[transform(projection,shape(f["geometry"])) for f in polys]
    tree=STRtree(cross)
    idx=json.loads((ROOT/"vulnerability_map/output/walk_details.json").read_text(encoding="utf8"))["grids"]
    for r in samples:
        d=json.loads((ROOT/"vulnerability_map"/idx[r["grid_id"]]["detail_url"]).read_text(encoding="utf8"))
        sample=next(x for x in d["samples"] if x["id"]==r["sample_id"])
        assert sample["status"]==r["status"]
        if r["status"]!="ok":
            assert r["walk_minutes_1_2mps"]==r["walk_minutes_0_8mps"]==""
            continue
        candidate=sample["candidates"][0]
        assert abs(float(r["walk_minutes_1_2mps"])-candidate["distance_m"]/72)<1e-7
        assert abs(float(r["walk_minutes_0_8mps"])-candidate["distance_m"]/48)<1e-7
        strict=candidate["origin_snap_m"]<=20 and candidate["stop_snap_m"]<=10
        assert strict==(r["stricter_snap_20m_origin_10m_stop_pass"]=="True")
        hits=set()
        for g in candidate["geometry"].values():
            if g:
                hits.update(int(i) for i in tree.query(transform(projection,shape(g)),predicate="dwithin",distance=3))
        assert len(hits)==int(r["crosswalk_polygons_within_3m_of_model_route"])
    checks["all_130_source_samples_distances_snaps_and_crosswalk_matches"]=True
    for r in read("walk_speed_delay_sensitivity.csv"):
        field="walk_minutes_1_2mps" if float(r["speed_mps"])==1.2 else "walk_minutes_0_8mps"
        eligible=[x for x in samples if x["status"]=="ok"]
        expected=sum(float(x[field])+float(r["hypothetical_additional_delay_seconds"])/60<=15 for x in eligible)
        assert int(r["samples_within_15min"])==expected
        assert int(r["samples_over_15min"])+expected==len(eligible)==88
        assert int(r["unevaluable_samples"])==42
    checks["eight_speed_delay_scenarios_and_denominators"]=True
    assert all(r["field_verified"]=="False" for r in grid+samples)
    assert len(read("age65_parent_context.csv"))==89
    assert all(r["child_value_inferred"]=="False" for r in read("age65_parent_context.csv"))
    checks["unverified_field_and_protected_population_remain_unfilled"]=True
    report=dict(status="PASS",checks=checks,checks_passed=len(checks),source_hashes_checked=len(s["inputs_sha256"]),output_hashes_checked=len(s["outputs_sha256"]))
    (HERE/"verification.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    print(json.dumps(report,ensure_ascii=False))
if __name__=="__main__": main()
