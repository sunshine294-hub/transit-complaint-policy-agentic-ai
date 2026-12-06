"""Check timestamp units and absence of current outcomes in route features."""
import pandas as pd
import numpy as np
import train_routes as T

def main():
    times=pd.Series(pd.to_datetime(['2018-07-02 09:00:00','2018-07-02 12:00:00']))
    def frame(unit,dest):
        return pd.DataFrame(dict(card_token=['synthetic']*2,origin_key=['o']*2,start_time=times.dt.as_unit(unit),destination_key=[dest]*2))
    a=T.prepare(frame('us','future_a'),False);b=T.prepare(frame('ns','future_b'),False)
    assert np.array_equal(a.start_seconds,b.start_seconds)
    assert a.start_seconds.iloc[0]==pd.Timestamp('2018-07-02 09:00:00').timestamp()
    h=T.History(False,{'o':{'r1','r2'}},{'r1':{'o'},'r2':{'o'}})
    aa=T.candidate_arrays(a,h);bb=T.candidate_arrays(b,h)
    assert aa['candidates']==bb['candidates'] and np.array_equal(aa['X'],bb['X'])
    # Outcome-free unknown-destination inference needs no destination column at all.
    naked=frame('us','unused').drop(columns='destination_key')
    cc=T.candidate_arrays(T.prepare(naked,False),T.History.restore(h.state()))
    assert np.array_equal(aa['X'],cc['X'])
    try:T.prepare(naked,True)
    except ValueError:pass
    else:raise AssertionError('Conditional scenario accepted missing destination')
    print('PASS: us/ns seconds, unknown-destination feature independence, outcome-free inputs, explicit conditional destination')

if __name__=='__main__':main()
