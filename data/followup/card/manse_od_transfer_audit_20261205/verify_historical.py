"""Independent aggregate recomputation over private historical predictions."""
from pathlib import Path
import hashlib,json
import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'manse_od_transfer_audit_20261205'

def save_report(value):
    target=ROOT/'historical_verification.json'
    temporary=target.with_suffix('.tmp')
    temporary.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')
    temporary.replace(target)

def main():
    save_report(dict(status='RUNNING'))
    manifest=json.loads((ROOT/'compas_download_manifest.json').read_text(encoding='utf-8'))
    archive=PRIVATE/'COMPAS_SBJ_1910_001_original.zip'
    actual=hashlib.sha256(archive.read_bytes()).hexdigest()
    if actual != manifest['download']['sha256']:
        raise RuntimeError('Original archive hash changed')
    original=pd.read_parquet(PRIVATE/'historical_holdout_predictions.parquet')
    row_keys=['card_token','service_day','start_time','origin_key','destination_key']
    checks={}
    model_hashes={}
    for report_path in sorted(ROOT.glob('historical_transfer_v2_*_results.json')):
        report=json.loads(report_path.read_text(encoding='utf-8'))
        tag=report['evaluation_tag']
        model_folder='extended' if tag.startswith('frozen') else 'refreshed'
        if model_folder not in model_hashes:
            model_path=DATA/'private'/'교통카드_개인승하차_서울TAIMS'/'destination_model_v2_20261205'/model_folder/'destination_ranker_v2.joblib'
            model_hashes[model_folder]=hashlib.sha256(model_path.read_bytes()).hexdigest()
        if report['source_model_sha256']!=model_hashes[model_folder]:
            raise RuntimeError('Reported historical source-model hash differs from actual artifact')
        recorded_script=report.get('script_sha256')
        current_script=ROOT/'historical_transfer_v2.py'
        current_hash=hashlib.sha256(current_script.read_bytes()).hexdigest()
        if recorded_script and recorded_script!=current_hash:
            snapshot=ROOT/'script_snapshots'/f'{recorded_script}.py'
            if not snapshot.exists() or hashlib.sha256(snapshot.read_bytes()).hexdigest()!=recorded_script:
                raise RuntimeError('Executed historical source version unavailable')
        prediction=pd.read_parquet(PRIVATE/f'historical_v2_{tag}_holdout_predictions.parquet')
        source=original if len(report['local_training_dates'])==2 else original[original.service_day.eq('20180704')].reset_index(drop=True)
        if not source[row_keys].equals(prediction[row_keys]):
            raise RuntimeError('Historical source population differs')
        if 'fixed_two_day_repeated' in prediction and not np.array_equal(source.repeated.to_numpy(),prediction.fixed_two_day_repeated.to_numpy()):
            raise RuntimeError('Fixed original eligibility changed')
        metrics={}
        for split,day in [('validation','20180703'),('test','20180704')]:
            if split not in report['results']:
                continue
            frame=prediction[prediction.service_day.eq(day)]
            masks=[('all',np.ones(len(frame),dtype=bool)),('repeated_cards',frame.repeated.to_numpy())]
            if 'fixed_two_day_repeated' in frame:
                masks.append(('fixed_original_two_day_cards',frame.fixed_two_day_repeated.to_numpy()))
            for name,mask in masks:
                sample=frame.loc[mask]
                hit1=sample.predicted_destination_1.eq(sample.destination_key)
                cols=[f'predicted_destination_{i}' for i in range(1,4)]
                hit3=sample[cols].eq(sample.destination_key,axis=0).any(axis=1)
                expected=report['results'][split]['seoul_v2_weights_local_history'][name]
                if len(sample)!=expected['queries'] or not np.isclose(hit1.mean(),expected['top1']) or not np.isclose(hit3.mean(),expected['top3']):
                    raise RuntimeError('Reported historical metric differs')
                metrics[f'{split}_{name}']=dict(rows=len(sample),top1_hits=int(hit1.sum()),top3_hits=int(hit3.sum()))
        checks[tag]=dict(population_identical=True,source_version_available=True,actual_model_sha256_matches=True,metrics=metrics,source_model_sha256=report['source_model_sha256'])
    result=dict(status='PASS',original_archive_sha256_matches=True,comparisons=checks,
                scope='Historical private prediction rows only; no new 2026 holdout outcomes inspected.')
    save_report(result)
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    try:main()
    except Exception as exc:
        save_report(dict(status='FAILED',error_type=type(exc).__name__))
        print('HISTORICAL_VERIFY_FAILED',type(exc).__name__)
        raise SystemExit(1)
