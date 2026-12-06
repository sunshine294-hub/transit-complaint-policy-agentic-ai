"""Offline verification of sources collected without applications."""
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

HERE=Path(__file__).resolve().parent

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()

def csv_rows(path):
    with path.open(encoding="utf-8-sig",newline="") as stream:
        return list(csv.DictReader(stream))

def main():
    checks=[]
    bodies=[]
    def require(value,label):
        if not value:
            raise ValueError(label)
        checks.append(label)
    def verify_record(item,folder):
        file=item.get("body_file") or item.get("file")
        if file and item.get("sha256"):
            path=folder/file.replace("\\","/")
            require(path.stat().st_size==item["bytes"],"bytes:"+str(path.relative_to(HERE)))
            require(sha(path)==item["sha256"],"sha256:"+str(path.relative_to(HERE)))
            bodies.append(str(path.relative_to(HERE)))

    operator=read_json(HERE/"operator/evidence.json")
    for item in read_json(HERE/"operator/fetch_manifest.json")["sources"]:
        verify_record(item,HERE/"operator")
        require(item["method"]=="GET","operator_read_only:"+item["id"])
    require(operator["application_submitted"] is False,"operator_no_application")
    regional=read_json(HERE/"regional/evidence.json")
    for item in regional["sources"]:
        verify_record(item,HERE/"regional")
        require(item["method"]=="GET","regional_read_only:"+item["id"])
    stcis=read_json(HERE/"stcis/evidence.json")
    log=[json.loads(line) for line in (HERE/"stcis/requests.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    for item in log:
        verify_record(item,HERE/"stcis")

    route_rows=csv_rows(HERE/"stcis/h404_route_hour_usage_20261114_16.csv")
    sums=Counter()
    row_counts=Counter()
    seen=set()
    for row in route_rows:
        require(row["route_name"]=="H404" and row["stcis_route_id"]=="41111014","route_identity:"+row["service_date"]+":"+row["hour_start_kst"])
        key=(row["service_date"],row["hour_start_kst"])
        require(key not in seen,"route_unique_key:"+str(key))
        seen.add(key)
        source=read_json(HERE/"stcis"/row["source_file"])
        matches=[r for r in source["list"] if r["opratDate"][:10]==row["service_date"] and r["routeNo"]=="H404" and str(r["tzon"])==row["hour_start_kst"]]
        require(len(matches)==1 and int(matches[0]["ginStf"])==int(row["reported_usage"]),"route_csv_equals_source:"+str(key))
        require(row["individual_passenger_record"].lower()=="false","route_aggregate_not_person:"+str(key))
        sums[row["service_date"]]+=int(row["reported_usage"])
        row_counts[row["service_date"]]+=1
    require(dict(sums)=={"2026-11-14":1414,"2026-11-16":1245},"H404_returned_row_sums")
    require(dict(row_counts)=={"2026-11-14":21,"2026-11-16":21},"H404_returned_hour_counts")
    missing_day=[r for r in stcis["route_checks"] if r["service_date"]=="2026-11-21"][0]
    require(missing_day["response_rows"]==0 and missing_day["reported_usage_sum"] is None,"no_rows_not_zero_demand")
    require(all(r["verdict"]=="excluded_filter_mismatch_response" for r in stcis["station_export_checks"]),"mismatched_station_exports_excluded")

    towns=csv_rows(HERE/"stcis/town_OD_to_seodun_20261114.csv")
    require(len(towns)==2,"two_town_OD_rows")
    require({r["origin_name"]:int(r["reported_trips"]) for r in towns}=={"남양읍":220,"마도면":99},"town_OD_reported_trip_counts")
    for row in towns:
        require(row["service_date"]=="2026-11-14" and row["destination_name"]=="서둔동","town_OD_date_destination:"+row["origin_name"])
        require(row["h404_specific"].lower()=="false","town_OD_not_H404:"+row["origin_name"])
        require(sha(HERE/"stcis"/row["source_file"])==row["source_sha256"],"town_OD_source_hash:"+row["origin_name"])
        require(row["time_distance_aggregation_formula"]=="not_verified","town_OD_formula_not_invented:"+row["origin_name"])

    focus=csv_rows(HERE/"regional/hwaseong_suwon_city_od_2024_2025.csv")
    require(len(focus)==588,"city_OD_extracted_source_rows")
    require(Counter(r["연도"] for r in focus)=={"2024":300,"2025":288},"city_OD_year_counts")
    groups=defaultdict(set)
    group_counts=Counter()
    for row in focus:
        key=(row["기점"],row["종점"],row["연도"],str(int(row["월"].strip())),row["일시"],row["수단"])
        groups[key].add(Decimal(row["이용객수"]))
        group_counts[key]+=1
    conflicts=Counter(k[2] for k,v in groups.items() if len(v)>1)
    require(conflicts=={"2024":4},"city_OD_conflicts_retained_not_summed")
    summary=read_json(HERE/"regional/city_od_summary.json")
    require(summary["2024"]["data_rows"]+summary["2025"]["data_rows"]==77113,"annual_OD_source_row_total")

    example=read_json(HERE/"open_example/evidence.json")
    for item in read_json(HERE/"open_example/fetch_manifest.json"):
        verify_record(item,HERE/"open_example")
        require(item["method"]=="GET","example_read_only:"+item["file"])
    quality=example["quality"]
    events=quality["boarding_event_code_counts"]
    require(quality["row_count"]==440906 and quality["column_count"]==27,"example_source_shape")
    require(events["승차구분:승차"]+events["승차구분:하차"]==quality["row_count"],"example_event_row_partition")
    require(quality["same_row_four_pair_fields_nonblank"]==0,"example_not_same_row_paired_OD")
    require(quality["operation_date_min"]=="20230701" and quality["operation_date_max"]=="20230731" and quality["operation_date_unique_count"]==31,"example_declared_period_matches_data")
    require(example["H404_records_acquired"]==0 and not example["application_submitted"] and not example["login_used"],"example_scope_not_H404_no_application")
    require("private/" in (HERE/"open_example/.gitignore").read_text(encoding="utf-8"),"example_private_archive_ignored")
    require(stcis["individual_card_records_acquired"]==0,"H404_individual_records_not_acquired")
    result={"verified_utc":datetime.now(timezone.utc).isoformat(),"status":"PASS_FOR_RECORDED_ARTIFACTS","checks_passed":len(checks),"raw_response_records_hashed":len(bodies),"unique_raw_files_hashed":len(set(bodies)),"H404_returned_hour_rows":len(route_rows),"H404_returned_usage_sums":dict(sums),"town_OD_rows":len(towns),"town_OD_trips_by_origin":{r["origin_name"]:int(r["reported_trips"]) for r in towns},"city_OD_source_rows":77113,"city_OD_extracted_rows":len(focus),"city_OD_conflict_groups_by_year":dict(conflicts),"Yeongcheon_example_event_rows":quality["row_count"],"Yeongcheon_example_same_row_paired_rows":0,"H404_actual_individual_linked_records_acquired":0,"application_submissions":0,"interpretation":"Validation of the collected public sources and their declared scope, not proof that no other public H404 microdata exists.","checks":checks}
    (HERE/"verification.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({k:result[k] for k in ("status","checks_passed","raw_response_records_hashed","H404_actual_individual_linked_records_acquired","Yeongcheon_example_event_rows")},ensure_ascii=False))

if __name__=="__main__":
    main()
