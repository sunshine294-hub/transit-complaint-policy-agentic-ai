"""Retry the resumable public STCIS collection for a bounded time window."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
STATE = HERE / "supervisor_status.json"
LOCK = HERE / "supervisor.lock"


def utc():
    return datetime.now(timezone.utc).isoformat()


def write_state(state):
    state["heartbeat_utc"] = utc()
    content = json.dumps(state, ensure_ascii=False, indent=2) + "\n"
    temp = STATE.with_name(f"{STATE.name}.{os.getpid()}.{time.time_ns()}.tmp")
    try:
        temp.write_text(content, encoding="utf-8")
        for delay in (0, 0.05, 0.1, 0.2, 0.4, 0.4):
            if delay:
                time.sleep(delay)
            try:
                temp.replace(STATE)
                return
            except PermissionError:
                pass
        for delay in (0, 0.1, 0.2):
            if delay:
                time.sleep(delay)
            try:
                STATE.write_text(content, encoding="utf-8")
                return
            except PermissionError:
                pass
        raise PermissionError("Could not update supervisor metadata")
    finally:
        try:
            temp.unlink(missing_ok=True)
        except PermissionError:
            pass


def read_completion(day):
    path = HERE / "summary.json"
    if not path.exists():
        return False, None
    try:
        summary = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False, None
    # The independent builder is the authority; page discovery alone is not
    # sufficient because pager navigation can show only part of the page list.
    complete = summary.get("scope_complete") is True and summary.get("service_date") == day
    return complete, summary


def supervise(args):
    descriptor = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    with os.fdopen(descriptor, "w", encoding="utf-8") as lock:
        json.dump(dict(pid=os.getpid(), started_utc=utc()), lock)
    started = time.monotonic()
    deadline = started + args.hours * 3600
    state = dict(pid=os.getpid(), started_utc=utc(), date=args.date,
                 status="running", attempts=0, interval_seconds=args.interval,
                 maximum_runtime_seconds=args.hours * 3600,
                 child_pid=None, last_returncode=None)
    process = None
    try:
        while time.monotonic() < deadline:
            state.update(status="running", attempts=state["attempts"] + 1,
                         attempt_started_utc=utc())
            write_state(state)
            flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            with (HERE / "supervisor_stdout.log").open("a", encoding="utf-8") as output:
                process = subprocess.Popen(
                    [sys.executable, "-u", "-B", str(HERE / "collect_full.py"), "--date", args.date],
                    cwd=ROOT, stdout=output, stderr=subprocess.STDOUT,
                    creationflags=flags)
                state["child_pid"] = process.pid
                write_state(state)
                next_heartbeat = time.monotonic() + 5
                while process.poll() is None:
                    if time.monotonic() >= deadline:
                        process.terminate()
                        try:
                            process.wait(timeout=10)
                        except subprocess.TimeoutExpired:
                            process.kill()
                            process.wait(timeout=5)
                        break
                    if time.monotonic() >= next_heartbeat:
                        write_state(state)
                        next_heartbeat = time.monotonic() + 5
                    time.sleep(1)
                state.update(last_returncode=process.returncode,
                             child_pid=None, attempt_finished_utc=utc())
                process = None
            completed, summary = read_completion(args.date)
            completed = completed and state["last_returncode"] == 0
            if summary is not None:
                state["last_summary"] = {key: summary[key] for key in (
                    "scope_complete", "complete_direction_groups", "planned_direction_groups",
                    "raw_pages", "raw_OD_rows", "unique_OD_rows",
                    "unique_returned_reported_trips", "service_date") if key in summary}
            if completed:
                state.update(status="completed", finished_utc=utc())
                write_state(state)
                return 0
            if time.monotonic() >= deadline:
                break
            state.update(status="waiting", next_attempt_in_seconds=args.interval)
            write_state(state)
            next_attempt = min(time.monotonic() + args.interval, deadline)
            while time.monotonic() < next_attempt:
                time.sleep(min(5, max(0, next_attempt - time.monotonic())))
                state["next_attempt_in_seconds"] = max(0, round(next_attempt - time.monotonic()))
                write_state(state)
        state.update(status="expired", finished_utc=utc())
        write_state(state)
        return 2
    except KeyboardInterrupt:
        state.update(status="cancelled", finished_utc=utc())
        write_state(state)
        return 130
    except Exception as error:
        state.update(status="error", error_type=type(error).__name__, finished_utc=utc())
        write_state(state)
        raise
    finally:
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        LOCK.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", default="2026-11-14")
    parser.add_argument("--hours", type=float, default=2)
    parser.add_argument("--interval", type=float, default=300)
    args = parser.parse_args()
    if args.hours <= 0 or args.interval < 30:
        parser.error("hours must be positive and interval must be at least 30 seconds")
    raise SystemExit(supervise(args))
