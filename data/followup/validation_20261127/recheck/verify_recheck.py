"""Check the re-audit's reports and review cases against unchanged scenario data."""
import csv
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def main():
    integration = read_json(HERE / "integration_reexecution.json")
    assert integration["status"] == "PASS"
    fresh_map = read_json(HERE / "map_source_reexecution.json")
    old_map = read_json(HERE.parent / "map_source_verification.json")
    assert fresh_map == old_map
    reports = {
        "demand": read_json(HERE / "demand/audit.json"),
        "service": read_json(HERE / "service/audit_report.json"),
        "population_walk": read_json(HERE / "population_walk/audit.json"),
    }
    assert all(report["status"].startswith("PASS") for report in reports.values())
    population = reports["population_walk"]["counts"]
    assert population["actual_grid_centroid_samples"] == 112
    assert population["clipped_representative_point_samples"] == 18
    assert population["valid_samples"] == 88 and population["unresolved_samples"] == 42
    cases = read_csv(HERE / "service/main_scenario_review_cases.csv")
    key_columns = ("hospital_key", "service_date", "origin", "outbound_vehicle", "outbound_route_sequence", "outbound_departure_min")
    case_index = {tuple(row[c] for c in key_columns): row for row in cases}
    assert len(case_index) == len(cases)
    flags = {}
    linked = 0
    with (HERE.parent / "service/hospital_roundtrip_scenarios.csv").open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["assumed_each_walk_min"] != "10" or row["assumed_visit_min"] != "60":
                continue
            key = tuple(row[c] for c in key_columns)
            case = case_index.get(key)
            if case is None:
                continue
            linked += 1
            assert row["status"] == "recorded_roundtrip_candidate"
            assert row["visit_start_min"] == case["visit_start_min"] and row["visit_finish_min"] == case["visit_finish_min"]
            assert case["conditional_only_not_measured_failure"] == "True"
            start, finish = float(row["visit_start_min"]), float(row["visit_finish_min"])
            row_flags = case["review_flags"].split("|")
            for flag in row_flags:
                if flag == "overlaps_parsable_lunch":
                    assert start < float(case["parsed_lunch_end"]) and finish > float(case["parsed_lunch_start"])
                elif flag == "starts_after_parsable_reception_close":
                    assert start > float(case["parsed_reception_close"])
            flags.setdefault(row["origin"], Counter()).update(row_flags)
    assert linked == len(cases)
    assert flags["bio_valley"]["overlaps_parsable_lunch"] == 218
    assert flags["suwon"]["overlaps_parsable_lunch"] == 376
    assert flags["bio_valley"]["starts_after_parsable_reception_close"] == 44
    assert flags["suwon"]["starts_after_parsable_reception_close"] == 43
    corrections = {}
    for relative, target in (("documentation_correction.json", HERE.parent / "README.md"),
                             ("population_walk/documentation_correction.json", HERE.parent / "population_walk/README.md"),
                             ("demand/documentation_correction.json", HERE.parent / "demand/README.md")):
        record = read_json(HERE / relative)
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        expected = record.get("after_sha256", record.get("sha256_after"))
        assert expected == actual, (relative, expected, actual)
        corrections[relative] = actual
    result = {
        "status": "PASS_WITH_FINDINGS", "checked_at_utc": datetime.now(timezone.utc).isoformat(),
        "numeric_reexecution": "PASS", "fresh_map_equals_prior_result": True,
        "module_audits": {name: report["status"] for name, report in reports.items()},
        "review_cases_linked_to_original_scenarios": linked,
        "review_flags_by_origin": {origin: dict(counts) for origin, counts in flags.items()},
        "documentation_correction_sha256": corrections,
        "limits": "Numeric agreement does not establish actual passenger outcomes. Review flags are conditional examples, not observed failures.",
    }
    (HERE / "verification.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
