"""Combine old/new private cohorts without modifying the original 42-day dataset."""
from pathlib import Path
import importlib.util,json,sys
import pandas as pd
import ranker as R
O=R.old
ROOT=Path(__file__).resolve().parent
EXT=O.DATA/'private'/'taims_extension_20261205'
SOURCE_OLD=O.PRIVATE/'longitudinal_cohort_20261019_20261129'
EXPECTED=pd.date_range('2026-10-05','2026-12-01').strftime('%Y%m%d').tolist()
def split_for(day):
 if '20261005'<=day<='20261115':return 'train'
 if '20261116'<=day<='20261122':return 'validation'
 if '20261123'<=day<='20261129':return 'test'
 if '20261130'<=day<='20261201':return 'new_test'
 return 'outside'
def main():
 files={p.stem:p for folder in [SOURCE_OLD,EXT/'cohort'] for p in folder.glob('????????.parquet')}
 missing=[d for d in EXPECTED if d not in files]
 if missing:
  O.save_json(ROOT/'extended_build_status.json',dict(status='waiting_for_dates',missing=missing,available=len(files)))
  print('EXTENDED_NOT_READY',len(missing),flush=True);return
 spec=importlib.util.spec_from_file_location('original_journey_builder',ROOT.parent/'taims_longitudinal_20261205'/'validate_training.py')
 base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base);base.split_for=split_for
 chunks=[];manifest=[]
 for day in EXPECTED:
  path=files[day];f=pd.read_parquet(path);f['source_day']=day;f['cohort_row_offset']=range(len(f));chunks.append(f)
  manifest.append(dict(day=day,bytes=path.stat().st_size,sha256=O.digest(path)))
 legs=pd.concat(chunks,ignore_index=True)
 fields=['card_token','source_day','RIDE_DTM','RIDE_BSST_ID','ALGH_DTM','ALGH_BSST_ID','TRNC_ID','TRTR_FCNT','TRNS_MNS_CD','ROUTE_ID','PSNG_NUM']
 duplicates=int(legs.duplicated(fields).sum());legs=legs.drop_duplicates(fields).copy()
 legs['ride']=pd.to_datetime(legs.RIDE_DTM,format='%Y%m%d%H%M%S',errors='coerce')
 legs['alight']=pd.to_datetime(legs.ALGH_DTM,format='%Y%m%d%H%M%S',errors='coerce')
 duration=(legs.alight-legs.ride).dt.total_seconds();complete=pd.Series(True,index=legs.index)
 for key in ['card_token','RIDE_DTM','RIDE_BSST_ID','ALGH_DTM','ALGH_BSST_ID']:complete&=legs[key].map(base.present)
 legs['leg_ok']=complete & legs.valid_od & legs.single_passenger & legs.PSNG_NUM.eq('1') & duration.between(0,86400)
 legs['transfer_key_present']=legs.TRNC_ID.map(base.present)
 journeys,rejections=base.construct_vectorized(legs)
 output=EXT/'extended_journeys.parquet';temp=output.with_suffix('.parquet.part');journeys.to_parquet(temp,index=False,compression='zstd');temp.replace(output)
 usable=journeys[journeys.model_eligible]
 result=dict(status='complete',expected_days=len(EXPECTED),source_rows=len(legs),duplicates_removed=duplicates,journey_candidates=len(journeys),eligible_journeys=len(usable),split_counts=usable.split.value_counts().to_dict(),boundary_excluded=int(journeys.split_boundary.sum()),rejections=dict(rejections),input_fingerprints=manifest,output_sha256=O.digest(output),builder_sha256=O.digest(Path(__file__)),original_builder_sha256=O.digest(Path(base.__file__)))
 O.save_json(ROOT/'extended_build_status.json',result)
 print(json.dumps({k:v for k,v in result.items() if k not in ['input_fingerprints']}),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:print('EXTENDED_BUILD_FAILED',type(exc).__name__,flush=True);sys.exit(1)
