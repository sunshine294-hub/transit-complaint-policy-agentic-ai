from pathlib import Path
import tempfile
import pandas as pd
import ranker as R
import train_v2 as T
def main():
 frame=pd.DataFrame(dict(card_token=['synthetic']*4,origin_key=['o']*4,destination_key=['a','a','b','b'],
  service_day=['20261018','20261025','20261026','20261027'],split=['train']*4,
  start_time=pd.to_datetime(['2026-10-18 08:00','2026-10-25 23:50','2026-10-26 09:00','2026-10-27 09:00']).as_unit('us'),
  end_time=pd.to_datetime(['2026-10-18 08:10','2026-10-26 00:10','2026-10-26 09:10','2026-10-27 09:10']).as_unit('us')))
 encoded=R.encode(frame,{'synthetic':0},{'o':0},{'a':0,'b':1},set())
 hist=R.empty_history();rows=list(encoded.itertuples(index=False));R.update(hist,rows[0]);ds,values=R.candidates(hist,rows[2])
 assert 1 not in ds  # natural candidate b is never forced into retrieval
 assert len(R.feature(hist,rows[2],0,values))==R.N_FEATURES
 with tempfile.TemporaryDirectory(prefix='taims_v2_',dir=Path(__file__).resolve().parents[4]/'tmp') as d:
  X,y,_,info=T.training_pairs(encoded,Path(d))
 assert info['queries']==3 and info['covered_queries']==2
 # Old raw-unit failure would load every current/future label and yield 3/3.
 assert info['positive_pairs']==2
 times=pd.Series(pd.to_datetime(['2026-10-26','2026-10-27']))
 assert R.old.epoch_seconds(times.dt.as_unit('us')).equals(R.old.epoch_seconds(times.dt.as_unit('ns')))
 print('PASS v2 natural candidates, feature dimension, causal overnight completion, timestamp units')
if __name__=='__main__':main()
