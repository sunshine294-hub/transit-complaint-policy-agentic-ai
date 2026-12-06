"""Offline verification of collected sources and empty H404 sample status."""
import csv
import hashlib
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def main():
    checks = []
    def require(condition, label):
        if not condition:
            raise ValueError(label)
        checks.append(label)

    official = load(HERE / "official/network_recheck/evidence.json")
    official_responses = []
    for source, attempts in official["endpoints"].items():
        for attempt in attempts:
            if not attempt.get("success"):
                continue
            raw = HERE / "official/network_recheck" / attempt["raw_response_file"]
            require(digest(raw) == attempt["sha256"], "official_sha256:" + source)
            require(raw.stat().st_size == attempt["bytes"], "official_bytes:" + source)
            official_responses.append(source)
    require(len(set(official_responses)) == 6, "six_official_endpoints_verified")
    require([x["column_count"] for x in official["live_catalogues"]] == [19, 14], "live_catalogue_columns_19_14")

    audit = load(HERE / "audit/audit.json")
    for source in audit["catalogues"] + audit["public_csv"] + [audit["gbis"]]:
        path = REPO / source["file"]
        require(digest(path) == source["sha256"], "local_source_sha256:" + source["file"])
    expected_events = {"2026-11-14": 2727, "2026-11-21": 2482}
    require({day: details["event_rows"] for day, details in audit["gbis"]["target_dates"].items()} == expected_events,
            "target_GBIS_events_2727_2482")

    public = HERE / "public"
    fetched_documents = []
    for manifest in sorted(public.glob("snapshots/*/fetch_manifest.json")):
        data = load(manifest)
        for source in data.get("sources", []):
            if source.get("body_file") and source.get("sha256"):
                path = public / source["body_file"].replace("\\", "/")
                require(digest(path) == source["sha256"], "public_sha256:" + str(path.relative_to(public)))
                require(path.stat().st_size == source["bytes"], "public_bytes:" + str(path.relative_to(public)))
                fetched_documents.append(source["id"])

    archive_info = load(public / "tdata_archive_inspection.json")
    archive_path = HERE.parents[2] / "private/교통카드_개인승하차_서울TAIMS/TAIMS_20261118_20261114.zip"
    require(archive_path.stat().st_size == archive_info["bytes"], "archive_size_matches_acquisition_manifest")
    require(digest(archive_path) == archive_info["sha256"], "archive_sha256_matches_acquisition_manifest")
    require(archive_info["zip_crc_status"] == "PASS", "acquisition_full_ZIP_CRC_passed")
    route_path = public / "tdata_20261114_route_reference.source.csv"
    with route_path.open(encoding="utf-8-sig", newline="") as stream:
        routes = list(csv.DictReader(stream))
    route_matches = [r for r in routes if any("H404" in value.upper() for value in r.values() if value)]
    key_matches = [r for r in routes if r.get("ROUTE_ID") == "233000378"]
    require({r["STDR_DE"] for r in routes} == {"20261114"}, "route_reference_target_date")
    require(not route_matches, "H404_name_not_detected_in_route_reference")
    require(not key_matches, "GBIS_reference_key_not_detected_in_route_reference")
    route_assessment = {
        "file": str(route_path.relative_to(HERE)),
        "sha256": digest(route_path),
        "row_count": len(routes),
        "H404_name_matches": len(route_matches),
        "GBIS_reference_key_matches": len(key_matches),
        "interpretation": "not found in reference table; source key correspondence and entire card-table H404 absence are not proven"
    }

    route_check = load(public / "tdata_route_validation.json")
    require(route_check["route_reference"]["sha256"] == digest(route_path), "streamed_route_check_source_hash")
    require(route_check["route_reference"]["rows"] == len(routes), "streamed_route_check_reference_row_count")
    dx = route_check["dx_aggregate"]
    dx_counts = dx["counts"]
    require(dx_counts.get("blank_route_rows", 0) + dx_counts.get("nonblank_route_rows", 0) == dx_counts["all_rows"], "DX_row_count_partition")
    require(dx_counts.get("mapped_route_rows", 0) + dx_counts.get("unmapped_route_rows", 0) == dx_counts.get("nonblank_route_rows", 0), "DX_nonblank_mapping_partition")
    require(dx["distinct_mapped_route_ids"] + dx["distinct_unmapped_route_ids"] == dx["distinct_nonblank_route_ids"], "DX_distinct_route_partition")

    module_spec = importlib.util.spec_from_file_location("h404_record_validation", HERE / "audit/validate_records.py")
    module = importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(module)
    record_validation = module.validate(HERE / "audit/canonical_records.csv")
    canonical_rows = module.read_records(HERE / "audit/canonical_records.csv")
    validated_h404_people = sum(
        result["evidence_status"] == "corroborated_person_sample"
        and row["route_name"].strip().upper() in ("H404", "H404번")
        for row, result in zip(canonical_rows, record_validation["results"])
    )
    require(record_validation["input_row_count"] == 0, "canonical_template_has_no_actual_sample_rows")
    with (HERE / "pilot_sessions_template.csv").open(encoding="utf-8-sig", newline="") as stream:
        require(not list(csv.DictReader(stream)), "pilot_template_has_no_observations")
    require("private/" in (HERE / ".gitignore").read_text(encoding="utf-8"), "private_archive_excluded_from_Git")
    require(load(HERE / "ui_access.json")["submission_status"] == "not_submitted", "application_not_submitted")

    report = {
        "verified_utc": datetime.now(timezone.utc).isoformat(),
        "verification_scope": "offline source hashes, actual CSVs, acquisition manifest and declared-evidence validator; no external submissions",
        "status": "PASS",
        "passed_checks": len(checks),
        "checks": checks,
        "official_endpoint_count": len(set(official_responses)),
        "public_document_snapshots_verified": len(fetched_documents),
        "public_document_ids": sorted(set(fetched_documents)),
        "route_reference_assessment": route_assessment,
        "streamed_card_route_diagnostics": dx,
        "archive_bytes": archive_info["bytes"],
        "archive_sha256": archive_info["sha256"],
        "canonical_input_rows": record_validation["input_row_count"],
        "validated_H404_person_samples": validated_h404_people,
        "meaning_of_zero": "not_acquired; not_zero_passenger_demand",
        "application_status": "not_submitted",
        "remaining_dependencies": [
            "H404 target-date raw card data availability and original-tag provenance",
            "approved DSZ access or consented personal H404 history",
            "verified route and vehicle key correspondence"
        ]
    }
    (HERE / "verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("status", "passed_checks", "public_document_snapshots_verified", "canonical_input_rows", "validated_H404_person_samples")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
