"""Choose and audit GBIS collection points using the existing 2026-11-24 snapshot."""

import csv
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path


HERE = Path(__file__).resolve().parent
SERVICE = HERE.parents[1]
REGISTRY = SERVICE / "manse_route_registry_20261125"
HISTORY = SERVICE / "manse_all_routes_20261125"
DAY = "2026-11-24"
ROUTE_EXCLUDED = "233000378"
GEOMETRY_LIMIT = HISTORY / "route_station_sequences.csv"
MOBILE_STOPS = REGISTRY / "manse_route_stations.csv"
MOBILE_DETAILS = REGISTRY / "gbis_manse_route_registry.source.jsonl"
SOURCE_STEMS = (f"gbis_district_{DAY}", f"gbis_mobile_delta_{DAY}")
DIAGNOSTIC_PERCENT = 90


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def write_csv(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def index_rows(rows, key_of):
    result = {}
    for row in rows:
        key = key_of(row)
        if key in result:
            raise ValueError(f"Duplicate source key: {key}")
        result[key] = row
    return result


def source_inputs():
    prior_stops = index_rows(
        read_csv(GEOMETRY_LIMIT),
        lambda row: (row["route_id"], row["station_id"], int(row["stop_sequence"])),
    )
    current_stops = index_rows(
        read_csv(MOBILE_STOPS),
        lambda row: (row["route_id"], row["stationId"], int(row["stationSeq"])),
    )
    if prior_stops.keys() != current_stops.keys():
        raise ValueError("Historical and mobile route sequence keys differ")
    with MOBILE_DETAILS.open(encoding="utf-8") as source:
        details = {
            row["route_id"]: row["payload"]["record"]
            for row in map(json.loads, source)
            if row["endpoint"] == "routeDetail" and row["route_id"] != ROUTE_EXCLUDED
        }
    stops_by_route = defaultdict(list)
    for key, row in current_stops.items():
        if key[0] == ROUTE_EXCLUDED:
            continue
        stops_by_route[key[0]].append((key, row))
    if set(details) != set(stops_by_route):
        raise ValueError("Route detail and stop lists disagree")
    return details, stops_by_route, prior_stops


def direction_rule(stops):
    orders = {key[2] for key, _ in stops}
    official_turns = {int(row["turnSeq"]) for _, row in stops if row["turnSeq"]}
    marked_turns = {key[2] for key, row in stops if row["turnYn"] == "Y"}
    if len(official_turns) == 1 and official_turns == marked_turns:
        turn = next(iter(official_turns))
        if min(orders) < turn < max(orders):
            return turn
    return None


def direction_for(order, turn):
    if turn is None:
        return "undetermined"
    if order < turn:
        return "before_turn"
    return "after_turn" if order > turn else "turnaround"


def eligible_stop(current, prior):
    return (
        prior["in_manse"] == "1"
        and prior["stop_label_excluded"] == "0"
        and current["explicit_nonboarding_label"] == "0"
        and not any(tag in current["stationName"] for tag in ("(경유)", "미정차", "미운행"))
    )


def make_route_rules(details, stops_by_route, prior_stops):
    rules = {}
    direction_by_stop = {}
    for route_id, detail in sorted(details.items()):
        stops = stops_by_route[route_id]
        turn = direction_rule(stops)
        orders = [key[2] for key, _ in stops]
        by_direction = defaultdict(list)
        for key, row in stops:
            direction = direction_for(key[2], turn)
            direction_by_stop[key] = direction
            if eligible_stop(row, prior_stops[key]):
                by_direction[direction].append((key, row))
        directions = ("before_turn", "after_turn") if turn is not None else ("undetermined",)
        rules[route_id] = {
            "turn": turn, "min_order": min(orders), "max_order": max(orders),
            "directions": directions, "candidate_stops": by_direction,
            "drt": detail.get("routeTypeCd") == 50 or "똑버스" in str(detail["routeName"]),
        }
    return rules, direction_by_stop


def retrieve_reference(direction_by_stop):
    coverage_rows = (
        row for stem in SOURCE_STEMS for row in read_csv(HISTORY / f"{stem}_coverage.csv")
        if row["route_id"] != ROUTE_EXCLUDED
    )
    coverage = index_rows(
        coverage_rows,
        lambda row: (row["route_id"], row["station_id"], int(row["stop_sequence"])),
    )
    scope_metrics = defaultdict(Counter)
    stop_runs = defaultdict(set)
    unidentified = Counter()
    times = defaultdict(dict)
    conflicting_runs = set()
    row_totals = Counter()
    direction_events = defaultdict(Counter)
    for key, row in coverage.items():
        if key not in direction_by_stop or row["service_date"] != DAY:
            raise ValueError(f"Inconsistent reference request key: {key}")
        scope_metrics[key[0]][row["status"]] += 1
        if row.get("source_format") == "selected_fields":
            scope_metrics[key[0]]["reused_selected_fields_queries"] += 1

    for stem in SOURCE_STEMS:
        for event in read_csv(HISTORY / f"{stem}.csv"):
            route_id = event["routeId"]
            if route_id == ROUTE_EXCLUDED:
                continue
            key = (route_id, event["stationId"], int(event["staOrder"]))
            direction = direction_by_stop[key]
            row_totals[key] += 1
            direction_events[(route_id, direction)]["rows"] += 1
            if (key not in coverage or event["service_date"] != DAY
                    or event["infotm"] != DAY.replace("-", "")):
                raise ValueError(f"Inconsistent reference event key: {key}")
            vehicle = event["vehId"].strip()
            route_sequence = event["routeSeq"].strip()
            if not vehicle or vehicle == "0" or not route_sequence or route_sequence == "0":
                unidentified[key] += 1
                direction_events[(route_id, direction)]["missing_identity_rows"] += 1
                continue
            run = (route_id, vehicle, route_sequence)
            stop_runs[key].add(run)
            stamp = event["arrivalDate"] or event["depatureDate"]
            if stamp:
                minute = datetime.fromisoformat(stamp)
                seen = times[run].setdefault(key[2], minute)
                if seen != minute:
                    conflicting_runs.add(run)
    for key, row in coverage.items():
        if row_totals[key] != int(row["event_count"]):
            raise ValueError(f"Published request/event row counts differ: {key}")

    for run, clock in times.items():
        ordered = [clock[k] for k in sorted(clock)]
        if any(left > right for left, right in zip(ordered, ordered[1:])):
            conflicting_runs.add(run)
    directional_runs = defaultdict(set)
    for key, runs in stop_runs.items():
        direction = direction_by_stop[key]
        directional_runs[(key[0], direction)].update(runs - conflicting_runs)
        direction_events[(key[0], direction)]["conflicting_run_stop_pairs"] += len(
            runs & conflicting_runs
        )
        stop_runs[key] -= conflicting_runs
    return {
        "query_status": scope_metrics, "stop_runs": stop_runs, "unidentified": unidentified,
        "directional_runs": directional_runs, "direction_events": direction_events,
        "conflicting_runs": conflicting_runs, "query_count": len(coverage),
        "events": sum(row_totals.values()),
        "coverage_keys": set(coverage),
    }


def midpoint_prior(candidates, limits):
    orders = [key[2] for key, _ in candidates]
    center_twice = min(orders) + max(orders)
    return sorted(
        candidates,
        key=lambda pair: (pair[0][2] in limits, abs(2 * pair[0][2] - center_twice), pair[0][2]),
    )


def pct(count, size):
    return round(100 * count / size, 2) if size else ""


def choose_direction(route_id, detail, rule, direction, reference):
    candidates = rule["candidate_stops"][direction]
    denominator = reference["directional_runs"][(route_id, direction)]
    events = reference["direction_events"][(route_id, direction)]
    n = len(denominator)
    targets = []
    selected = []
    baseline_runs = set()
    extra_runs = set()
    baseline_unknown = 0
    extra_unknown = 0
    if candidates and not rule["drt"]:
        ordered = midpoint_prior(candidates, (rule["min_order"], rule["max_order"]))
        baseline_key, baseline_stop = ordered[0]
        selected.append((baseline_key, baseline_stop, "prior_midpoint"))
        baseline_runs = reference["stop_runs"][baseline_key]
        baseline_unknown = reference["unidentified"][baseline_key]
        if n and len(baseline_runs) * 100 < DIAGNOSTIC_PERCENT * n and len(ordered) > 1:
            extra_key, extra_stop = max(
                ordered[1:], key=lambda pair: len(reference["stop_runs"][pair[0]] - baseline_runs)
            )
            extra_runs = reference["stop_runs"][extra_key]
            if extra_runs - baseline_runs:
                selected.append((extra_key, extra_stop, "same_day_added"))
                extra_unknown = reference["unidentified"][extra_key]

    if not events["rows"]:
        support = "no_events_returned"
    elif not n:
        support = "no_identifiable_reference"
    elif n < 10:
        support = "fewer_than_10_identifiable_runs"
    elif events["missing_identity_rows"] or events["conflicting_run_stop_pairs"]:
        support = "reference_has_unresolved_identity"
    else:
        support = "identified_reference"

    base_known = len(baseline_runs)
    augmented_known = len(baseline_runs | extra_runs)
    base_max = min(n, base_known + baseline_unknown)
    augmented_max = min(n, augmented_known + baseline_unknown + extra_unknown)
    if not selected or not n:
        diagnostic = "not_comparable"
    elif base_known * 100 >= DIAGNOSTIC_PERCENT * n:
        diagnostic = "at_or_above_90_on_identified_reference"
    elif base_max * 100 >= DIAGNOSTIC_PERCENT * n:
        diagnostic = "uncertain_at_90_due_to_unlinked_target_rows"
    else:
        diagnostic = "below_90_on_identified_reference"

    for key, stop, stage in selected:
        targets.append(dict(
            route_id=route_id, route_name=detail["routeName"], station_id=key[1],
            station_name=stop["stationName"], stop_sequence=key[2], direction=direction,
            selection_stage=stage, reference_support=support,
            direction_status="official_interior_turn" if rule["turn"] is not None else "undetermined",
            public_detail_past_flag=detail.get("pastFlag"),
        ))
    row = dict(
        route_id=route_id, route_name=detail["routeName"], direction=direction,
        direction_status="official_interior_turn" if rule["turn"] is not None else "undetermined",
        official_turn_sequence=rule["turn"],
        district_boarding_candidate_keys=len(candidates),
        reference_event_rows=events["rows"],
        reference_unidentified_event_rows=events["missing_identity_rows"],
        reference_conflicting_run_stop_pairs=events["conflicting_run_stop_pairs"],
        reference_identified_runs=n, reference_support=support,
        baseline_target=selected[0][0][2] if selected else "",
        same_day_added_target=selected[1][0][2] if len(selected) == 2 else "",
        baseline_unidentified_target_event_rows=baseline_unknown if selected else "",
        baseline_captured_identified_runs=base_known if selected else "",
        baseline_captured_at_most_identified_runs=base_max if selected else "",
        baseline_percent_identified=pct(base_known, n) if selected else "",
        baseline_upper_percent_among_identified=pct(base_max, n) if selected else "",
        baseline_diagnostic=diagnostic,
        augmented_captured_identified_runs=augmented_known if selected else "",
        augmented_captured_at_most_identified_runs=augmented_max if selected else "",
        augmented_percent_identified=pct(augmented_known, n) if selected else "",
        augmented_upper_percent_among_identified=pct(augmented_max, n) if selected else "",
    )
    return row, targets


def outputs(details, rules, reference):
    all_targets, direction_rows, route_rows = [], [], []
    for route_id, detail in sorted(details.items()):
        rule = rules[route_id]
        route_targets, directions = [], []
        for direction in rule["directions"]:
            summary, targets = choose_direction(route_id, detail, rule, direction, reference)
            directions.append(summary)
            route_targets.extend(targets)
        all_targets.extend(route_targets)
        direction_rows.extend(directions)
        coverage = reference["query_status"][route_id]
        route_runs = set().union(*(
            reference["directional_runs"][(route_id, direction)]
            for direction in (*rule["directions"], "turnaround")
        ))
        if rule["drt"]:
            disposition = "drt_separate"
        elif not route_targets:
            disposition = "no_fixed_district_target"
        elif not coverage["events_returned"]:
            disposition = "provisional_no_reference_events"
        elif rule["turn"] is None:
            disposition = "provisional_direction_undetermined"
        elif not route_runs:
            disposition = "provisional_no_identified_reference"
        else:
            disposition = "fixed_targets_with_day_reference"
        route_rows.append(dict(
            route_id=route_id, route_name=detail["routeName"], route_type=detail.get("routeTypeName"),
            administrative_authority=detail.get("adminName"),
            public_detail_past_flag=detail.get("pastFlag"), route_disposition=disposition,
            direction_status="official_interior_turn" if rule["turn"] is not None else "undetermined",
            official_turn_sequence=rule["turn"], directions_with_eligible_target=sum(
                bool(value["baseline_target"]) for value in directions
            ),
            prior_targets=sum(target["selection_stage"] == "prior_midpoint" for target in route_targets),
            same_day_added_targets=sum(
                target["selection_stage"] == "same_day_added" for target in route_targets
            ),
            reference_queries_with_events=coverage["events_returned"],
            reference_queries_no_result=coverage["no_records_returned"],
            reference_query_statuses=json.dumps({
                k: v for k, v in sorted(coverage.items())
                if k != "reused_selected_fields_queries"
            }, ensure_ascii=False),
            reference_old_reused_queries_without_full_fields=coverage["reused_selected_fields_queries"],
            reference_identified_route_runs=len(route_runs),
            reference_turnaround_event_rows=reference["direction_events"][(route_id, "turnaround")]["rows"],
        ))
    return route_rows, direction_rows, all_targets


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def capture_summary(directions):
    comparable = [row for row in directions if row["baseline_percent_identified"] != ""]
    augmented = [row for row in comparable if row["same_day_added_target"] != ""]
    result = {}
    for name, rows in (("all_comparable_groups", comparable), ("groups_with_same_day_addition", augmented)):
        denominator = sum(row["reference_identified_runs"] for row in rows)
        baseline = sum(row["baseline_captured_identified_runs"] for row in rows)
        after = sum(row["augmented_captured_identified_runs"] for row in rows)
        result[name] = {
            "groups": len(rows), "observed_direction_run_denominator": denominator,
            "baseline_matched": baseline, "baseline_percent": pct(baseline, denominator),
            "augmented_matched": after, "augmented_percent": pct(after, denominator),
            "groups_at_diagnostic_after": sum(
                row["augmented_captured_identified_runs"] * 100
                >= DIAGNOSTIC_PERCENT * row["reference_identified_runs"] for row in rows
            ),
        }
    return result


def main():
    details, by_route, previous_stops = source_inputs()
    rules, direction_by_stop = make_route_rules(details, by_route, previous_stops)
    reference = retrieve_reference(direction_by_stop)
    routes, directions, targets = outputs(details, rules, reference)
    keys = {(row["route_id"], row["station_id"], row["stop_sequence"]) for row in targets}
    if (len(routes) != 156 or len(keys) != len(targets)
            or not keys <= reference["coverage_keys"]
            or any(previous_stops[key]["in_manse"] != "1" for key in keys)):
        raise ValueError("Unexpected output route, target or reference coverage")
    outputs_by_name = {
        "route_coverage.csv": routes, "direction_coverage.csv": directions, "targets.csv": targets,
    }
    for filename, rows in outputs_by_name.items():
        write_csv(HERE / filename, rows)
    source_paths = [GEOMETRY_LIMIT, MOBILE_STOPS, MOBILE_DETAILS, *(
        HISTORY / f"{stem}{extension}"
        for stem in SOURCE_STEMS for extension in (".csv", "_coverage.csv")
    )]
    summary = {
        "reference_date": DAY,
        "reference_query_count_excluding_h404": reference["query_count"],
        "reference_event_rows_excluding_h404": reference["events"],
        "reference_queries_with_events": sum(row["reference_queries_with_events"] for row in routes),
        "reference_queries_no_result": sum(row["reference_queries_no_result"] for row in routes),
        "conflicting_route_vehicle_run_keys_removed": len(reference["conflicting_runs"]),
        "routes": len(routes), "direction_rows": len(directions),
        "route_dispositions": dict(Counter(row["route_disposition"] for row in routes)),
        "direction_reference_support": dict(Counter(row["reference_support"] for row in directions)),
        "baseline_diagnostics": dict(Counter(row["baseline_diagnostic"] for row in directions)),
        "targets": len(targets),
        "target_routes": len({row["route_id"] for row in targets}),
        "target_selection_stages": dict(Counter(row["selection_stage"] for row in targets)),
        "within_reference_day_capture": capture_summary(directions),
        "inputs_sha256": {path.relative_to(SERVICE).as_posix(): file_hash(path) for path in source_paths},
        "outputs_sha256": {filename: file_hash(HERE / filename) for filename in outputs_by_name},
    }
    (HERE / "verification.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({k: v for k, v in summary.items() if not k.endswith("sha256")},
                     ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
