"""Aggregate source/collection audit; never logs card or vehicle records."""
from pathlib import Path
from datetime import datetime,timezone
import sqlite3,json,hashlib

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PROJECT=DATA.parent
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
    dbpath=PROJECT/'dashboard'/'service'/'transit.sqlite'
    db=sqlite3.connect(dbpath.resolve().as_uri()+'?mode=ro',uri=True)
    db.execute('BEGIN')
    obs=db.execute('SELECT count(*),min(service_date),max(service_date),count(distinct service_date),count(distinct route_id) FROM observations').fetchone()
    pred=db.execute('SELECT count(*),min(polled_at),max(polled_at),count(distinct route_id),count(distinct station_id) FROM prediction_log').fetchone()
    h404=db.execute("SELECT stop_sequence,count(*),count(arrival_seconds),count(departure_seconds),min(service_date),max(service_date) FROM observations WHERE route_id='233000378' AND stop_sequence IN (28,61) GROUP BY stop_sequence").fetchall()
    db.rollback();db.close()
    reliability=DATA/'transit'/'arrival_reliability_20261204'/'arrival_reliability.json'
    cached=json.loads(reliability.read_text(encoding='utf-8'))
    files=[DATA/'transit'/'arrival_reliability_20261204'/'build.cjs',reliability,DATA/'transit'/'gg_bms_20261202'/'README.md',PROJECT/'dashboard'/'service'/'calibrate-live.cjs',PROJECT/'dashboard'/'service'/'collect-predictions.cjs',DATA/'transit'/'route_audit_20261202'/'endpoint_training_sources.json']
    result=dict(checked_utc=datetime.now(timezone.utc).isoformat(),database_read_only=True,database_snapshot_transaction=True,
                observed_event_table=dict(rows=obs[0],first_service_date=obs[1],last_service_date=obs[2],distinct_dates=obs[3],routes=obs[4]),
                logged_prediction_table=dict(rows=pred[0],first_poll_utc=datetime.fromtimestamp(pred[1]/1000,timezone.utc).isoformat(),last_poll_utc=datetime.fromtimestamp(pred[2]/1000,timezone.utc).isoformat(),routes=pred[3],stations=pred[4]),
                live_collector_started_by_this_task=False,current_process_running_not_verified=True,
                event_timestamp_semantics='GBIS pastArrival arrivalDate and depatureDate are provider reported event times; query/receipt times are separate provenance, not arrivals. Selected 737 source timestamps resolve to minutes.',
                h404_fixed_pair_endpoint_coverage=[dict(sequence=r[0],rows=r[1],arrival_present=r[2],departure_present=r[3],first_date=r[4],last_date=r[5]) for r in h404],
                existing_reliability_report=dict(generated_at=cached['generatedAt'],rows=cached['rows'],date_range=cached['dates'],split_date=cached['splitDate'],pooled_residual_quantiles_seconds={k:dict(n=v['n'],p10=v['q'][10],p50=v['q'][50],p90=v['q'][90]) for k,v in cached['buckets'].items()},truth_is_independent_observed_arrival=False,truth_reconstruction='last near-stop poll time + its remaining predicted seconds',
                                                interpretation='Internal consistency against a near-arrival prediction proxy, not externally verified ETA error or passenger missed-bus probability.'),
                existing_calibration_cautions=['calibrate-live.cjs also reconstructs passage from last near-stop prediction and disappearance.',
                                               'Per-route routeScale is fitted using all derived passages before the later holdout split; existing split output is not a clean fully isolated calibration evaluation.'],
                bms_scope='Stored BMS stop-distance registration mostly 2022/2023, 63 matched routes; old fare/holiday references. Not current ETA truth or scheduled headway validation.',
                source_sha256={str(p.relative_to(PROJECT)):sha(p) for p in files},
                model_separation={'destination':'card/origin/start-time/past labels -> final observed transit-stop candidate',
                                  'route':'origin/destination/start-time -> route sequence; no arrival uncertainty calibration implied',
                                  'eta':'specified stop/segment/time/vehicle state -> travel or arrival-time distribution; independent later observed event timestamps required'},
                no_fixed_teacher_example_reused=True)
    (ROOT/'source_audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:result[k] for k in ['checked_utc','observed_event_table','logged_prediction_table','h404_fixed_pair_endpoint_coverage']},ensure_ascii=False))
if __name__=='__main__':main()
