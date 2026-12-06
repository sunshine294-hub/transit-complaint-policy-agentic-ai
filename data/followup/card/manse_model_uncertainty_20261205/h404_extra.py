"""Six public H404 endpoint GETs and a frozen departure-known duration check."""
from pathlib import Path
from datetime import datetime,timezone
from collections import defaultdict,Counter
import hashlib,json,sqlite3
import numpy as np
import pandas as pd
import requests
import h404_segment_poc as H

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
RAW=ROOT/'raw_h404'
REGISTRY=DATA/'followup'/'service'/'manse_route_registry_20261125'/'gbis_manse_route_registry.source.jsonl'
DATES=['2026-12-02','2026-12-03','2026-12-04']
EXPECTED={28:'233000614',61:'201000592'}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def write(name,value):(ROOT/name).write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')
def prepare():
    records=[];receipt=None
    with REGISTRY.open(encoding='utf-8-sig') as f:
        for line in f:
            item=json.loads(line)
            if item.get('route_id')=='233000378' and item.get('endpoint')=='routeStations':
                records=item['payload']['records'];receipt=item;break
    if not records:raise RuntimeError('H404 original route-stations receipt unavailable')
    actual={int(r['stationSeq']):str(r['stationId']) for r in records if int(r['stationSeq']) in EXPECTED}
    if actual!=EXPECTED or len(records)!=124:raise RuntimeError('H404 endpoint sequence/stop identity differs')
    d=sqlite3.connect(H.DB.resolve().as_uri()+'?mode=ro',uri=True);d.execute('BEGIN')
    source=pd.read_sql_query(H.SQL,d);d.rollback();d.close()
    pairs=[];reasons=Counter()
    for key,g in source.groupby(['service_date','vehicle_id','route_sequence'],dropna=False):
        if pd.isna(key[1]) or pd.isna(key[2]):reasons['missing_vehicle_or_run_key']+=1;continue
        starts=set(g.loc[g.stop_sequence.eq(28),'departure_seconds'].dropna())
        ends=set(g.loc[g.stop_sequence.eq(61),'arrival_seconds'].dropna())
        if len(starts)!=1 or len(ends)!=1:reasons['missing_or_ambiguous_endpoint']+=1;continue
        a,b=next(iter(starts)),next(iter(ends))
        if not 0<b-a<=21600:reasons['invalid_or_over_six_hour_duration']+=1;continue
        day=pd.Timestamp(key[0])
        if day.weekday()<5 and key[0]<'2026-11-28':pairs.append(dict(day=key[0],ride=b-a))
    if len(pairs)!=293:raise RuntimeError('Prespecified original 293 training pairs changed')
    values=[x['ride'] for x in pairs]
    lock=dict(locked_utc=datetime.now(timezone.utc).isoformat(),locked_before_new_holdout_collection=True,
              source_query=H.SQL,source_rows=len(source),source_rows_fingerprint_sha256=hashlib.sha256(pd.util.hash_pandas_object(source,index=False).values.tobytes()).hexdigest(),
              training_segments=len(pairs),training_dates=sorted({x['day'] for x in pairs}),
              train_quantiles_seconds={k:float(v) for k,v in zip(['p10','p50','p90'],np.quantile(values,[.1,.5,.9]))},
              train_mean_seconds=float(np.mean(values)),train_daily_counts=dict(Counter(x['day'] for x in pairs)),
              route_stations_source_sha256=sha(REGISTRY),registry_http_status=receipt['http_status'],
              registry_receipt_date=receipt['fetched_at_kst'],endpoint_sequence_mapping=EXPECTED,
              matching='Same service date, vehicle and provider routeSeq; fixed 28 departure to 61 arrival; unique times at each endpoint; 0<duration<=6h',
              prediction_time='Actual upstream departure already observed; downstream segment duration only',
              holdout_dates=DATES,quantile_method='numpy linear',train_settings_selected_using_holdout=False)
    path=ROOT/'h404_extra_lock.json'
    if path.exists():
        old=json.loads(path.read_text(encoding='utf-8'))
        if old['source_rows_fingerprint_sha256']!=lock['source_rows_fingerprint_sha256'] or old['train_quantiles_seconds']!=lock['train_quantiles_seconds']:raise RuntimeError('Frozen H404 training input changed')
        return old
    write('h404_extra_lock.json',lock);return lock
def fetch():
    oldpath=ROOT/'h404_extra_sources.json'
    if oldpath.exists():
        old=json.loads(oldpath.read_text(encoding='utf-8'))
        if len(old['sources'])==6 and all(r.get('status')=='received' and sha(RAW/r['path'])==r['sha256'] for r in old['sources']):return old['sources']
    RAW.mkdir(exist_ok=True);sources=[];halt=False
    for day in DATES:
        for order,stop in EXPECTED.items():
            r=dict(service_date=day,provider_stop_sequence=order,expected_station_id=stop,requested_utc=datetime.now(timezone.utc).isoformat())
            params=dict(routeId='233000378',stationId=stop,staOrder=str(order),sDay=day)
            try:
                response=requests.get('https://m.gbis.go.kr/api/pastArrival',params=params,timeout=(10,20),headers={'Accept':'application/json'})
                path=RAW/f'past_h404_{day.replace("-","")}_{order}.source.json';path.write_bytes(response.content)
                body=response.json();header=body.get('response',{}).get('msgHeader',{});code=str(header.get('resultCode'))
                values=(body.get('response',{}).get('msgBody') or {}).get('pastArrivalList',[]) or []
                values=values if isinstance(values,list) else [values]
                status='received' if response.ok and code in {'0','00'} and values else 'no_records' if response.ok and code in {'0','00','4','04'} else 'provider_error'
                r.update(status=status,url=response.url,http_status=response.status_code,application_code=code,provider_query_time=header.get('queryTime'),rows=len(values) if status in {'received','no_records'} else None,path=path.name,bytes=path.stat().st_size,sha256=sha(path),received_utc=datetime.now(timezone.utc).isoformat())
                halt=response.status_code in {401,403,429}
            except Exception as exc:r.update(status='request_failed',error_type=type(exc).__name__,rows=None)
            sources.append(r);write('h404_extra_sources.json',dict(planned_requests=6,retries=0,sources=sources))
            print(json.dumps({k:r.get(k) for k in ['service_date','provider_stop_sequence','status','rows','http_status','application_code']}),flush=True)
            if halt:break
        if halt:break
    return sources
def evaluate(lock,sources):
    pairs=[];day_status={};reasons=Counter();resolution=Counter()
    for day in DATES:
        files=[r for r in sources if r['service_date']==day]
        if len(files)!=2 or any(r['status']!='received' for r in files):day_status[day]='unassessed_missing_or_failed_endpoint';continue
        groups=defaultdict(list)
        for rec in files:
            path=RAW/rec['path']
            if sha(path)!=rec['sha256']:raise RuntimeError('New H404 source hash differs')
            body=json.loads(path.read_text(encoding='utf-8'))['response'];values=body['msgBody']['pastArrivalList'];values=values if isinstance(values,list) else [values]
            for r in values:
                if str(r['routeId'])!='233000378' or str(r['stationId'])!=rec['expected_station_id'] or int(r['staOrder'])!=rec['provider_stop_sequence'] or str(r['infotm'])!=day.replace('-',''):raise RuntimeError('H404 returned response identity mismatch')
                def seconds(text):
                    if not text:return None
                    dt=datetime.strptime(text,'%Y-%m-%d %H:%M');resolution['minute']+=1
                    return (dt-datetime.strptime(day,'%Y-%m-%d')).total_seconds()
                groups[(str(r.get('vehId','')),str(r.get('routeSeq','')))].append(dict(order=int(r['staOrder']),arrive=seconds(r.get('arrivalDate')),depart=seconds(r.get('depatureDate')),run=str(r.get('runSeq',''))))
        valid=0
        for key,rows in groups.items():
            if not all(key):reasons['missing_vehicle_or_run_key']+=1;continue
            starts={r['depart'] for r in rows if r['order']==28 and r['depart'] is not None};ends={r['arrive'] for r in rows if r['order']==61 and r['arrive'] is not None}
            if len(starts)!=1 or len(ends)!=1:reasons['missing_or_ambiguous_endpoint']+=1;continue
            ride=next(iter(ends))-next(iter(starts))
            if not 0<ride<=21600:reasons['invalid_or_over_six_hour_duration']+=1;continue
            pairs.append(dict(day=day,ride=ride));valid+=1
        day_status[day]=dict(status='observed_endpoint_pairs',matched_segments=valid,endpoint_rows=sum(r['rows'] for r in files))
    q=lock['train_quantiles_seconds']
    def metric(rows):
        if not rows:return dict(n=0,status='unassessed')
        a=np.asarray([r['ride'] for r in rows]);return dict(n=len(a),median_baseline_mae_seconds=float(np.abs(a-q['p50']).mean()),mean_baseline_mae_seconds=float(np.abs(a-lock['train_mean_seconds']).mean()),central80_coverage=float(((a>=q['p10'])&(a<=q['p90'])).mean()),upper_p90_coverage=float((a<=q['p90']).mean()),below_lower_count=int((a<q['p10']).sum()),above_upper_count=int((a>q['p90']).sum()),interval_width_seconds=q['p90']-q['p10'])
    result=dict(status='completed_new_dates_frozen_segment_duration_check' if pairs else 'unassessed_new_dates_unavailable',route='H404',sequence_pair=[28,61],training_segments=293,training_dates=lock['training_dates'],train_quantiles_seconds=q,
                new_test_dates=DATES,daily_source_status=day_status,daily_metrics={day:metric([r for r in pairs if r['day']==day]) for day in DATES},all_new_dates=metric(pairs),
                unmatched_or_ambiguous_groups=dict(reasons),actual_event_timestamp_resolution=dict(resolution),event_fields=['arrivalDate','depatureDate'],query_or_receipt_time_used_as_arrival=False,
                source_ledger_sha256=sha(ROOT/'h404_extra_sources.json'),frozen_training_lock_sha256=sha(ROOT/'h404_extra_lock.json'),code_sha256=sha(Path(__file__)),
                model_or_quantile_updated_using_new_data=False,existing_db_changed=False,
                limits=['Actual upstream departure is already known; downstream 28-to-61 segment duration only, not initial waiting or whole-journey ETA.',
                        'Provider minute-resolution past events, not independent passenger field observations.',
                        'One route/direction/stop pair, weekdays and three newly fetched dates only; no weekend or general future guarantee.',
                        'Unique endpoint times keyed by date/vehicle/routeSeq; missing or ambiguous matches excluded, not imputed.',
                        'Historical route registry snapshot is 2026-11-25; every new event route/station/order/date is checked against the fixed mapping.'])
    write('h404_extra_results.json',result)
    print(json.dumps({k:result[k] for k in ['status','training_segments','train_quantiles_seconds','daily_source_status','all_new_dates','unmatched_or_ambiguous_groups']}),flush=True)
def main():
    lock=prepare();sources=fetch();evaluate(lock,sources)
if __name__=='__main__':main()
