"""Meaningful regression checks for timestamp units and unavailable trip labels."""
from pathlib import Path
import tempfile
import pandas as pd
import train_model as training

def main():
 times=pd.Series(pd.to_datetime(['2026-10-26 00:00:00','2026-10-25 23:59:59']))
 us=training.epoch_seconds(times.dt.as_unit('us'));ns=training.epoch_seconds(times.dt.as_unit('ns'))
 assert us.equals(ns)
 assert us.iloc[0]==pd.Timestamp('2026-10-26').timestamp()
 assert us.iloc[1]<us.iloc[0]
 # The first trip starts the previous day but its label is not known at midnight.
 frame=pd.DataFrame(dict(card_token=['synthetic']*3,origin_key=['o']*3,
   destination_key=['a','b','b'],service_day=['20261025','20261026','20261027'],split=['train']*3,
   start_time=pd.to_datetime(['2026-10-25 23:50','2026-10-26 09:00','2026-10-27 09:00']).as_unit('us'),
   end_time=pd.to_datetime(['2026-10-26 00:10','2026-10-26 09:10','2026-10-27 09:10']).as_unit('us')))
 encoded=training.encode(frame,{'synthetic':0},{'o':0},{'a':0,'b':1},set())
 original_out=training.OUT
 temp_root=Path(__file__).resolve().parents[4]/'tmp'
 temp_root.mkdir(exist_ok=True)
 with tempfile.TemporaryDirectory(prefix='taims_causal_',dir=temp_root) as directory:
  try:
   training.OUT=Path(directory)
   _,_,_,info=training.training_pairs(encoded)
  finally:training.OUT=original_out
 assert info['all_queries_after_warmup']==2
 assert info['fit_queries']==1
 assert info['candidate_covered_queries']==1
 assert info['positives']==1
 print('PASS: timestamp us/ns units, midnight boundary, no current/future labels, overnight completion')
if __name__=='__main__':main()
