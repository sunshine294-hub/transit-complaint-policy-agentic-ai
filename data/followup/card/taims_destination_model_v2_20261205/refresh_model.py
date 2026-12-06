"""Refit a locked v2 configuration with completed history through 2026-11-29.

No new-test rows enter fitting, configuration selection, or evaluation. Row-level
artifacts remain private; the public report contains counts and fingerprints.
"""
import os
os.environ.setdefault('OMP_NUM_THREADS','4')
os.environ.setdefault('OPENBLAS_NUM_THREADS','4')
from pathlib import Path
import json,time,sys
import joblib
import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from sklearn.ensemble import HistGradientBoostingClassifier
import train_v2 as T

R=T.R
O=T.O
ROOT=Path(__file__).resolve().parent
SOURCE=T.EXTENDED
DECISION=ROOT/'decision.json'
OUT=O.PRIVATE/'destination_model_v2_20261205'/'refreshed'
REPORT=ROOT/'refresh_training.json'
CUTOFF=pd.Timestamp('2026-11-30')


def resolve_artifact(value):
    path=Path(value)
    path=(path if path.is_absolute() else O.PRIVATE/path).resolve()
    if not path.is_relative_to(O.PRIVATE.resolve()):
        raise ValueError('Selected artifact must be inside the private TAIMS directory')
    if not path.is_file():
        raise FileNotFoundError('Selected artifact is unavailable')
    return path


def main():
    started=time.monotonic()
    decision=json.loads(DECISION.read_text(encoding='utf-8'))
    if decision.get('locked') is not True:
        raise RuntimeError('Refit requires a locked decision.json')
    period=decision.get('period')
    kind=decision.get('kind')
    if kind not in {'v1','v2'} or (kind=='v2' and period not in {'existing','extended'}):
        raise ValueError('Unexpected locked period or model kind')
    provenance=dict(decision_sha256=O.digest(DECISION),refresh_code_sha256=O.digest(Path(__file__)),
                    ranker_sha256=O.digest(ROOT/'ranker.py'),shared_training_code_sha256=O.digest(ROOT/'train_v2.py'),
                    v1_helper_sha256=O.digest(R.V1/'train_model.py'))
    if kind=='v1':
        O.save_json(REPORT,dict(status='skipped_v1_selected',period=period,kind=kind,
                               locked=True,reason='v1 artifacts are not updated by this script',
                               heldout_evaluated=False,new_holdout_evaluated=False,**provenance))
        print('REFRESH_SKIPPED_V1',flush=True)
        return

    artifact=resolve_artifact(decision['artifact_path'])
    if O.digest(artifact)!=decision['model_sha256']:
        raise RuntimeError('Locked model hash differs')
    selected=joblib.load(artifact)
    if selected.get('version')!=2 or selected.get('period')!=period:
        raise ValueError('Locked artifact and decision disagree')
    if selected.get('feature_count')!=R.N_FEATURES or selected.get('max_candidates')!=R.MAX_CANDIDATES:
        raise ValueError('Selected ranker feature/candidate contract differs')
    if selected.get('ranker_sha256')!=provenance['ranker_sha256']:
        raise RuntimeError('Ranker changed after selection; frozen configuration cannot be refreshed')
    family=selected.get('family','hgb')
    if family not in {'hgb','blend','legacy_wide'}:
        raise ValueError('Unknown frozen model family')
    params=selected['estimator'].get_params(deep=False)
    if not isinstance(selected['estimator'],HistGradientBoostingClassifier):
        raise TypeError('Selected estimator must be an HGB classifier')
    legacy=selected.get('legacy_estimator')
    alpha=float(selected.get('blend_weight',1.0))
    if family in {'blend','legacy_wide'} and legacy is None:
        raise ValueError('Frozen blend requires its selected legacy estimator')
    if not 0<=alpha<=1:
        raise ValueError('Invalid frozen blend weight')

    # Push the new-test exclusion into the parquet read: no new-test labels are
    # encoded or used to build maps, histories, eligibility, or fit pairs.
    raw=pq.read_table(SOURCE,filters=[('model_eligible','=',True),('split','!=','new_test')]).to_pandas()
    day_column='source_day' if 'source_day' in raw.columns else 'service_day'
    first_day='20261019' if period=='existing' else '20261005'
    train=raw[raw[day_column].ge(first_day) & raw[day_column].le('20261129')].copy()
    if train.empty or train.start_time.isna().any() or train.end_time.isna().any():
        raise RuntimeError('Refresh training rows are empty or have missing timestamps')
    if not train.start_time.lt(CUTOFF).all() or not train.end_time.lt(CUTOFF).all():
        raise RuntimeError('Refresh contains a journey at or after the heldout cutoff')
    if train.split.eq('new_test').any():
        raise RuntimeError('New-test data entered refresh')

    original=pq.read_table(O.SOURCE,filters=[('model_eligible','=',True),('split','=','train')]).to_pandas()
    active=original.groupby('card_token').service_day.nunique()
    eligible=set(active[active.ge(8)].index)
    if len(eligible)!=5632 or eligible!=set(selected['eligible_original_cards']):
        raise RuntimeError('Original fixed eligible-card cohort changed')
    cm={v:i for i,v in enumerate(sorted(train.card_token.unique()))}
    om={v:i for i,v in enumerate(sorted(train.origin_key.unique()))}
    destinations=sorted(train.destination_key.unique())
    dm={v:i for i,v in enumerate(destinations)}
    encoded=R.encode(train,cm,om,dm,eligible)
    OUT.mkdir(parents=True,exist_ok=True)
    X,y,history,fit=T.training_pairs(encoded,OUT)
    if X.shape[1]!=69 or R.MAX_CANDIDATES!=64 or set(np.unique(y))!={0,1}:
        raise RuntimeError('Unexpected fit-pair contract')
    estimator=HistGradientBoostingClassifier(**params)
    estimator.fit(X,y)
    if estimator.get_params(deep=False)!=params:
        raise RuntimeError('Frozen estimator parameters changed during refit')

    bundle=dict(selected)
    bundle.update(version=2,period=period,selected=selected['selected'],family=family,
                  estimator=estimator,legacy_estimator=legacy,blend_weight=alpha,
                  history=history,card_map=cm,origin_map=om,destinations=destinations,dest_map=dm,
                  eligible_original_cards=eligible,feature_count=69,max_candidates=64,
                  training_end='2026-11-29',source_sha256=O.digest(SOURCE),
                  ranker_sha256=provenance['ranker_sha256'],timestamp_method='timedelta_total_seconds',
                  history_policy='refreshed through 2026-11-29; fit history completed before query calendar day; new_test excluded',
                  refresh_kind='latest_completed_history_and_frozen_estimator_refit',
                  selected_artifact_sha256=O.digest(artifact),decision_sha256=provenance['decision_sha256'])
    target=OUT/'destination_ranker_v2.joblib'
    joblib.dump(bundle,target,compress=3)
    loaded=joblib.load(target)
    probe=X[:min(512,len(X))]
    if not np.array_equal(estimator.predict_proba(probe),loaded['estimator'].predict_proba(probe)):
        raise RuntimeError('Saved refreshed model failed round-trip verification')
    report=dict(status='completed',kind='v2',period=period,locked=True,
                selected_model=selected['selected'],family=family,blend_weight=alpha,
                frozen_estimator_parameters=params,configuration_selection_performed=False,
                legacy_estimator_weights_preserved=legacy is not None,
                source_sha256=bundle['source_sha256'],original_source_sha256=O.digest(O.SOURCE),
                selected_artifact_sha256=bundle['selected_artifact_sha256'],model_sha256=O.digest(target),
                artifact_path=str(target.resolve()),train_queries=len(encoded),
                train_cards=len(cm),train_origins=len(om),train_destinations=len(dm),
                original_eligible_cards=len(eligible),train_first_service_day=train[day_column].min(),
                train_last_service_day=train[day_column].max(),train_start_min=str(train.start_time.min()),
                train_end_max=str(train.end_time.max()),training_end='2026-11-29',
                cutoff_exclusive='2026-11-30T00:00:00',fit=fit,feature_count=69,max_candidates=64,
                heldout_evaluated=False,new_holdout_evaluated=False,new_test_used_for_fitting=False,
                new_test_used_for_configuration_selection=False,
                update_effect='new completed history and frozen-configuration refit; not a structure-only change',
                elapsed_seconds=round(time.monotonic()-started,2),**provenance)
    O.save_json(REPORT,report)
    print('REFRESH_COMPLETE','period',period,'queries',len(encoded),'cards',len(cm),flush=True)


if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        O.save_json(REPORT,dict(status='failed',error_type=type(exc).__name__,
                               heldout_evaluated=False,new_holdout_evaluated=False,
                               refresh_code_sha256=O.digest(Path(__file__))))
        print('REFRESH_FAILED',type(exc).__name__,flush=True)
        sys.exit(1)
