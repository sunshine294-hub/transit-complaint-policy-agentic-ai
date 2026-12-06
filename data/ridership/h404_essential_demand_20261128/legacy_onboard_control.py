"""Replay the previously verified public form as a positive-control request."""
import argparse
from datetime import datetime, timezone
import sys
sys.dont_write_bytecode = True
import importlib.util
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
source = ROOT / 'data/followup/processing/h404_acquisition_20261126/demand/collect_stcis_onboard.py'
spec = importlib.util.spec_from_file_location('verified_original_onboard', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.HERE = OUT
parser = argparse.ArgumentParser()
parser.add_argument('--days', nargs='+', default=['2026-11-14'])
arguments = parser.parse_args()
results = []
for day in arguments.days:
    requested = datetime.now(timezone.utc).isoformat()
    try:
        result = module.collect(day)
        result['requested_at_utc'] = requested
        result['received_at_utc'] = datetime.now(timezone.utc).isoformat()
        result['collector'] = 'replayed_previously_verified_public_form'
    except Exception as error:
        result = dict(service_date_requested=day, status='request_or_response_error', error_type=type(error).__name__, requested_at_utc=requested)
    results.append(result)
    print(json.dumps(result, ensure_ascii=True), flush=True)
    with (OUT / 'verified_form_request_log.jsonl').open('a', encoding='utf-8') as stream:
        stream.write(json.dumps(result, ensure_ascii=False) + '\n')
(OUT / 'verified_form_last_run.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
