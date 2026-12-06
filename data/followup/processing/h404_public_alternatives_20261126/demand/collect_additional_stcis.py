"""Collect comparison Saturdays and the immediate STCIS publication boundary."""

from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json

import requests


HERE = Path(__file__).resolve().parent
PREVIOUS = HERE.parents[1] / "h404_acquisition_20261126" / "demand" / "collect_stcis_onboard.py"
DAYS = ("2026-10-31", "2026-11-07", "2026-11-15", "2026-11-20")
spec = spec_from_file_location("existing_h404_onboard_collector", PREVIOUS)
collector = module_from_spec(spec)
spec.loader.exec_module(collector)
collector.HERE = HERE


def collect(day):
    try:
        return collector.collect(day)
    except (requests.RequestException, RuntimeError) as error:
        return {"service_date_requested": day, "status": "query_failed", "error_type": type(error).__name__}


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as pool:
        coverage = list(pool.map(collect, DAYS))
    evidence = json.dumps(coverage, ensure_ascii=False, indent=2)
    (HERE / "stcis_additional_onboard_coverage.json").write_text(evidence + "\n", encoding="utf-8")
    print(evidence)
