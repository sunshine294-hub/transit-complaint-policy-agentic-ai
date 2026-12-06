"""Preserve public GBIS past-arrival responses for the agreed observation window."""

import argparse
import csv
import errno
import json
import os
import subprocess
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from datetime import date, datetime, time, timedelta
from pathlib import Path

from gbis_records import KST, response_parts, service_timestamp, timestamp

HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE.parent / "new_public_20261125"))
from collect_gbis import PAUSE, fetch, key_of  # noqa: E402
from representative_series import LAST_DAY as REPRESENTATIVE_LAST_DAY, SCOPE as REPRESENTATIVE_SCOPE, read_representative_targets


FIRST_DAY = date(2026, 11, 25)
LAST_DAY = date(2026, 12, 7)
PUBLIC_LOOKBACK_DAYS = 7
# Match the regular morning collection time so a manual run at midnight
# does not treat the preceding service day as finished.
MORNING_COLLECTION = time(7, 15)
TARGET_FILES = {
    "h404": HERE / "h404" / "collection_targets.csv",
    "other_routes": HERE / "other_routes" / "targets.csv",
}


def each_day(start, end):
    return (start + timedelta(days=i) for i in range((end - start).days + 1))


def latest_completed_day(now):
    elapsed_days = 1 if now.time() >= MORNING_COLLECTION else 2
    return now.date() - timedelta(days=elapsed_days)


def read_targets(path):
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    keys = {(row["route_id"], row["station_id"], row["stop_sequence"]) for row in rows}
    if not keys or len(keys) != len(rows):
        raise ValueError(f"Empty or duplicate target keys in {path}")
    if any(not all(part.isdecimal() for part in key) for key in keys):
        raise ValueError(f"Invalid route, station, or stop sequence in {path}")
    return rows


def read_archive(path):
    if not path.exists():
        return {}
    retained = {}
    # Test the line boundary before decoding. A crash can leave an incomplete
    # UTF-8 character at the end of the final, unfinished line.
    with path.open("rb") as source:
        for line in source:
            if line.endswith(b"\n"):
                row = json.loads(line)
                retained[key_of(row)] = row
    return retained


def result(row):
    status, _, _, _ = response_parts(row)
    return "unverified_response" if status in {"invalid_response", "other_source_status"} else status


def verify_response(row):
    status, _, events, _ = response_parts(row)
    if status == "invalid_response":
        return {**row, "error": "invalid or contradictory GBIS response"}
    if status != "events_returned":
        return row
    try:
        service_day = date.fromisoformat(row["sDay"])
        expected = (
            str(row["routeId"]), str(row["stationId"]), str(row["staOrder"]),
            service_day.strftime("%Y%m%d"),
        )
        for event in events:
            observed = (
                *(str(event[name]) for name in ("routeId", "stationId", "staOrder")),
                str(event["infotm"]).replace("-", ""),
            )
            if observed != expected:
                raise ValueError("event route, station, sequence, or service date does not match")
        if not any(service_timestamp(event.get(field), service_day) for event in events
                   for field in ("arrivalDate", "depatureDate", "RArrivalDate")):
            raise ValueError("GBIS events have no usable timestamp for this service date")
    except (KeyError, TypeError, ValueError) as exc:
        return {**row, "error": str(exc)}
    return row


def parameters(row, day):
    return {
        "routeId": row["route_id"],
        "stationId": row["station_id"],
        "staOrder": row["stop_sequence"],
        "sDay": day.isoformat(),
        "station_name": row["station_name"],
        "route_name": row.get("route_name", "H404"),
    }


def archive_path(scope, day):
    return HERE / "daily" / scope / f"{day.isoformat()}.jsonl"


def write_archive(path, records):
    temporary = path.with_suffix(".writing")
    with temporary.open("w", encoding="utf-8", newline="\n") as file:
        for row in records:
            file.write(json.dumps(row, ensure_ascii=False) + "\n")
    temporary.replace(path)


def needs_query(row, today):
    status = result(row)
    if status == "events_returned":
        return False
    if status == "no_records_returned":
        last_attempt = timestamp(row.get("fetched_at_kst"))
        # A public result can be published after earlier queries returned empty.
        return last_attempt is None or last_attempt.date() < today
    return True


def capture_day(scope, targets, day, today=None, shared=None):
    today = today if today is not None else datetime.now(KST).date()
    path = archive_path(scope, day)
    checkpoint = path.with_suffix(".checkpoint.jsonl")
    path.parent.mkdir(parents=True, exist_ok=True)
    saved = read_archive(path)
    for key, row in read_archive(checkpoint).items():
        if result(saved.get(key)) != "events_returned":
            saved[key] = row
    expected = [parameters(target, day) for target in targets]
    expected_keys = [key_of(row) for row in expected]
    needs_archive_write = False
    if shared is not None:
        for key in expected_keys:
            existing = saved.get(key)
            other = shared.get(key)
            improves_empty = result(other) == "events_returned" and result(existing) != "events_returned"
            if improves_empty or (needs_query(existing, today) and not needs_query(other, today)):
                saved[key] = other
                needs_archive_write = True
    pending = [row for row, key in zip(expected, expected_keys) if needs_query(saved.get(key), today)]
    if pending and not PAUSE.is_set():
        if checkpoint.exists():
            # Terminate a possible interrupted last line before appending.
            with checkpoint.open("rb+") as file:
                content = file.read()
                file.truncate(content.rfind(b"\n") + 1)
        with checkpoint.open("a", encoding="utf-8", newline="\n") as stream:
            with ThreadPoolExecutor(max_workers=3) as pool:
                for row in pool.map(fetch, pending):
                    row = verify_response(row)
                    if result(row) == "no_records_returned" and not row.get("fetched_at_kst"):
                        row["fetched_at_kst"] = datetime.now(KST).isoformat(timespec="seconds")
                    saved[key_of(row)] = row
                    stream.write(json.dumps(row, ensure_ascii=False) + "\n")
                    stream.flush()
    if checkpoint.exists() or needs_archive_write:
        write_archive(path, (saved[key] for key in expected_keys if key in saved))
        checkpoint.unlink(missing_ok=True)
    if shared is not None:
        for key in expected_keys:
            if not needs_query(saved.get(key), today):
                if result(shared.get(key)) != "events_returned":
                    shared[key] = saved[key]
    statuses = [result(saved.get(key)) for key in expected_keys]
    if pending:
        print(f"{day} {scope}: {statuses.count('events_returned')} with events, "
              f"{statuses.count('no_records_returned')} empty, "
              f"{sum(s not in {'events_returned', 'no_records_returned'} for s in statuses)} unresolved",
              flush=True)
    accepted = {"events_returned", "no_records_returned"}
    return any(status not in accepted for status in statuses)


def rebuild_reports():
    script = HERE / "h404" / "build_observations.py"
    raw_dir = HERE / "daily" / "h404"
    raw_dir.mkdir(parents=True, exist_ok=True)
    # The scheduled launcher can be pythonw.exe. Use the console executable
    # with redirected output for the report builder.
    python = Path(sys.executable).with_name("python.exe") if sys.executable.endswith("pythonw.exe") else sys.executable
    for command in (
        [str(python), "-B", str(script), "--raw-dir", str(raw_dir), "--through", LAST_DAY.isoformat()],
        [str(python), "-B", str(HERE / "summarize_other.py")],
        [str(python), "-B", str(HERE / "representative_series.py")],
    ):
        completed = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace",
                                   env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                                   creationflags=subprocess.CREATE_NO_WINDOW)
        print(completed.stdout, end="")
        if completed.stderr:
            print(completed.stderr, end="", file=sys.stderr)
        completed.check_returncode()


def run_window():
    now = datetime.now(KST)
    today = now.date()
    start = max(FIRST_DAY, today - timedelta(days=PUBLIC_LOOKBACK_DAYS))
    end = min(LAST_DAY, latest_completed_day(now))
    targets = {scope: read_targets(path) for scope, path in TARGET_FILES.items()}
    targets[REPRESENTATIVE_SCOPE] = read_representative_targets()
    print(f"{datetime.now(KST).isoformat(timespec='seconds')} run; "
          f"H404 {len(targets['h404'])} points, other routes {len(targets['other_routes'])} points, "
          f"representative routes {len(targets[REPRESENTATIVE_SCOPE])} points.")
    unresolved = False
    for day in each_day(start, end):
        shared = {}
        for scope, rows in targets.items():
            if scope == REPRESENTATIVE_SCOPE and day > REPRESENTATIVE_LAST_DAY:
                continue
            unresolved |= capture_day(scope, rows, day, today=today, shared=shared)
        if PAUSE.is_set():
            break
    if end < start:
        print("No completed service dates in the active collection window.")
    expired = {}
    for scope, rows in targets.items():
        last = REPRESENTATIVE_LAST_DAY if scope == REPRESENTATIVE_SCOPE else LAST_DAY
        for day in each_day(FIRST_DAY, min(last, start - timedelta(days=1))):
            archived = read_archive(archive_path(scope, day))
            missing = sum(result(archived.get(key_of(parameters(row, day)))) not in
                          {"events_returned", "no_records_returned"} for row in rows)
            if missing:
                expired[f"{scope} {day}"] = missing
    if expired:
        print(f"Unresolved after the public retry window: {expired}")
    rebuild_reports()
    return int(unresolved)


def run_locked():
    import msvcrt

    lock_path = HERE / "daily" / "collector.lock"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+b") as lock:
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as exc:
            if exc.errno not in {errno.EACCES, errno.EAGAIN, errno.EDEADLK}:
                raise
            print("Another collection run is active.")
            return 0
        try:
            return run_window()
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scheduled", action="store_true", help="Write run output to the local scheduler log.")
    parser.add_argument("--probe", type=date.fromisoformat, help="Check one H404 point without adding an observation.")
    args = parser.parse_args()
    if args.probe:
        if args.probe > latest_completed_day(datetime.now(KST)):
            parser.error("--probe requires a completed service date")
        row = read_targets(TARGET_FILES["h404"])[0]
        response = verify_response(fetch(parameters(row, args.probe)))
        status = result(response)
        print(f"H404 {args.probe} stop {row['stop_sequence']}: {status}")
        return int(status != "events_returned")
    if not args.scheduled:
        return run_locked()
    log_path = HERE / "daily" / "scheduler.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8", buffering=1) as log, redirect_stdout(log), redirect_stderr(log):
        try:
            return run_locked()
        except Exception:
            traceback.print_exc()
            return 2


if __name__ == "__main__":
    sys.exit(main())
