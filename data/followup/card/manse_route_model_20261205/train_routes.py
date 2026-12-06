"""Local observed-line/line-sequence learners; no imported Seoul model weights."""
import os
os.environ.setdefault('OMP_NUM_THREADS','4')
os.environ.setdefault('OPENBLAS_NUM_THREADS','4')
from pathlib import Path
from collections import Counter
from types import SimpleNamespace
import argparse,csv,hashlib,io,json,math,time,zipfile
import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
PRIVATE=DATA/'private'/'manse_route_model_20261205'
SOURCE=PRIVATE/'route_truth_journeys.parquet'
SEED=20261205
FEATURE_COUNT=45
MAX_CANDIDATES=32
PARAMETERS=dict(max_iter=80,max_leaf_nodes=15,min_samples_leaf=100,l2_regularization=10.,learning_rate=.08,early_stopping=False,random_state=SEED)

def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def save_json(path,value):
    temp=path.with_suffix('.tmp');temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)
def norm(value):
    value=value.strip()
    return value[:-2] if value.endswith('.0') and value[:-2].isdigit() else value

def route_incidence():
    source=DATA/'private'/'manse_od_transfer_audit_20261205'/'COMPAS_SBJ_1910_001_original.zip'
    with zipfile.ZipFile(source) as archive:
        mapping=list(csv.DictReader(io.TextIOWrapper(archive.open('routestationmapping.csv'),encoding='utf-8-sig')))
        rows=list(csv.DictReader(io.TextIOWrapper(archive.open('routestationinfo.csv'),encoding='utf-8-sig')))
    by_ebus={}
    for row in mapping:
        by_ebus.setdefault(norm(row['이비노선ID']),set()).add('stdroute:'+norm(row['표준노선ID']))
    origin_routes={};route_stops={};matched=0
    for row in rows:
        routes=by_ebus.get(norm(row['pr_station_id']),set())
        if len(routes)!=1:continue
        matched+=1;route=next(iter(routes));stop='legacy_bus:'+norm(row['station_id'])
        origin_routes.setdefault(stop,set()).add(route);route_stops.setdefault(route,set()).add(stop)
    return origin_routes,route_stops,dict(source_rows=len(rows),unambiguous_ebus_to_standard_rows=matched,origins=len(origin_routes),routes=len(route_stops))

def prepare(frame,conditional):
    result=frame.copy()
    result['start_time']=pd.to_datetime(result.start_time)
    if result.start_time.dt.tz is not None:raise ValueError('Expected naive local timestamps')
    result['weekday']=result.start_time.dt.weekday
    result['hourbin']=result.start_time.dt.hour//3
    angle=2*np.pi*(result.start_time.dt.hour*60+result.start_time.dt.minute)/1440
    result['sin_time']=np.sin(angle);result['cos_time']=np.cos(angle)
    result['start_seconds']=(result.start_time-pd.Timestamp('1970-01-01')).dt.total_seconds()
    if 'end_time' in result:
        result['end_seconds']=(result.end_time-pd.Timestamp('1970-01-01')).dt.total_seconds()
    if not conditional:result['destination_input']=None
    else:
        if 'destination_key' not in result:raise ValueError('Known destination condition requires explicit destination input')
        result['destination_input']=result.destination_key
    return result

class History:
    def __init__(self,conditional,origin_routes,route_stops):
        self.conditional=conditional;self.origin_routes=origin_routes;self.route_stops=route_stops
        self.tables=[{} for _ in range(10)];self.totals=[{} for _ in range(10)];self.cache=[{} for _ in range(10)]
        self.stats={};self.latest_end=0.
    def keys(self,row):
        c,o,h=row.card_token,row.origin_key,row.hourbin
        keys=[(c,o,h),(c,o),c,(o,h),o,0]
        if self.conditional:
            d=row.destination_input;keys.extend([(c,o,d),(o,d),(o,d,h),(c,d)])
        else:keys.extend([None]*4)
        return keys
    def update(self,row):
        for i,key in enumerate(self.keys(row)):
            if key is None:continue
            self.tables[i].setdefault(key,Counter())[row.target]+=1
            self.totals[i][key]=self.totals[i].get(key,0)+1;self.cache[i].pop(key,None)
        for key in [('card',row.card_token,row.target),('origin',row.origin_key,row.target)]:
            state=self.stats.setdefault(key,[0,0.,0.,0.]);state[0]+=1
            state[1]+=row.sin_time;state[2]+=row.cos_time;state[3]=max(state[3],row.end_seconds)
        self.latest_end=max(self.latest_end,row.end_seconds)
    def values(self,row):
        values=[]
        for i,key in enumerate(self.keys(row)):
            counts=self.tables[i].get(key,{}) if key is not None else {}
            if key not in self.cache[i]:
                self.cache[i][key]=(max(counts.values(),default=1),sorted(counts,key=lambda d:(-counts[d],d))[:32])
            maximum,top=self.cache[i][key]
            values.append((counts,self.totals[i].get(key,0),maximum,top))
        return values
    def baseline(self,values,row):
        priority=[8,6,7,0,1,3,4,2,5] if self.conditional else [0,1,3,4,2,5]
        for i in priority:
            if values[i][3]:return values[i][3][:3]
        return sorted(self.origin_routes.get(row.origin_key,set()))[:3]
    def candidates(self,row):
        values=self.values(row);baseline=self.baseline(values,row)
        pool=set(baseline)
        for i,(_,_,_,top) in enumerate(values):pool.update(top[:12 if i in [1,4,6,7,8] else 6])
        static=sorted(self.origin_routes.get(row.origin_key,set()))
        pool.update(static[:20])
        def score(d):
            weights=[.25,.25,.05,.15,.30,0.,.25,.30,.35,.10]
            return sum(weights[i]*count.get(d,0)/max(n,1) for i,(count,n,_,_) in enumerate(values) if i<6 or self.conditional)
        ordered=baseline+[d for d in sorted(pool,key=lambda d:(-score(d),d)) if d not in baseline]
        return ordered[:MAX_CANDIDATES],values,baseline
    def feature(self,row,d,values):
        x=[]
        for counts,n,maximum,_ in values:
            count=counts.get(d,0);x.extend([math.log1p(count),count/max(n,1),count/max(maximum,1)])
        for key in [('card',row.card_token,d),('origin',row.origin_key,d)]:
            state=self.stats.get(key)
            if state:
                age=max(0.,(row.start_seconds-state[3])/86400)
                x.extend([(state[1]*row.sin_time+state[2]*row.cos_time)/state[0],math.exp(-age/7),min(age,30)/30])
            else:x.extend([0.,0.,1.])
        chain=d.split('>')
        x.extend([len(chain)/3,float(chain[0] in self.origin_routes.get(row.origin_key,set())),
                  float(row.destination_input in self.route_stops.get(chain[-1],set())) if self.conditional else 0.,
                  row.weekday/6,row.sin_time,row.cos_time,float(values[2][1]>0),float(values[4][1]>0),float(self.conditional)])
        if len(x)!=FEATURE_COUNT:raise RuntimeError('Feature width mismatch')
        return x
    def state(self):
        return dict(conditional=self.conditional,origin_routes=self.origin_routes,route_stops=self.route_stops,
                    tables=self.tables,totals=self.totals,stats=self.stats,latest_end=self.latest_end)
    @classmethod
    def restore(cls,state):
        obj=cls(state['conditional'],state['origin_routes'],state['route_stops'])
        for key in ['tables','totals','stats','latest_end']:setattr(obj,key,state[key])
        return obj

def candidate_arrays(frame,history):
    features=[];dest=[];ptr=[0];baseline=[]
    for row in frame.itertuples(index=False):
        ds,values,naive=history.candidates(row)
        features.extend(history.feature(row,d,values) for d in ds)
        dest.extend(ds);ptr.append(len(dest));baseline.append(naive+[None]*(3-len(naive)))
    return dict(X=np.asarray(features,dtype=np.float32).reshape(-1,FEATURE_COUNT),candidates=dest,ptr=np.asarray(ptr),baseline=np.asarray(baseline,dtype=object))

def predictions(arrays,scores):
    out=np.full((len(arrays['ptr'])-1,3),None,dtype=object)
    for i,(a,b) in enumerate(zip(arrays['ptr'][:-1],arrays['ptr'][1:])):
        ds=arrays['candidates'][a:b];order=np.lexsort((np.asarray(ds,dtype=str),-scores[a:b]))[:3]
        out[i,:len(order)]=[ds[j] for j in order]
    return out

def metrics(frame,arrays,pred,scope_mask=None):
    truth=frame.target.to_numpy();available=frame.truth_available.to_numpy(dtype=bool)
    recall=np.array([truth[i] in arrays['candidates'][a:b] if available[i] else False for i,(a,b) in enumerate(zip(arrays['ptr'][:-1],arrays['ptr'][1:]))])
    groups={'expanded_all':np.ones(len(frame),dtype=bool),'legacy_single_leg':frame.collection_count.eq('1').to_numpy(),
            'multiple_leg':frame.observed_legs.gt(1).to_numpy(),'new_cards':frame.new_card.to_numpy(),
            'training_2plus_active_days':frame.repeated.to_numpy()}
    result={}
    for name,mask in groups.items():
        if scope_mask is not None:mask=mask&scope_mask
        known=mask&available;n=int(mask.sum());scored=int(known.sum())
        hit1=pred[:,0]==truth;hit3=(pred==truth[:,None]).any(axis=1)
        result[name]=dict(queries=n,truth_available=scored,truth_unavailable=n-scored,cards=int(frame.loc[mask,'card_token'].nunique()),
            top1=float(hit1[known].mean()) if scored else None,top3=float(hit3[known].mean()) if scored else None,
            candidate_recall=float(recall[known].mean()) if scored else None,
            confirmed_correct_fraction_of_all_queries=float((hit1&known).sum()/n) if n else None)
    return result

def order_queries(frame,day):
    reference=pd.read_parquet(DATA/'private'/'manse_od_transfer_audit_20261205'/'historical_holdout_predictions.parquet')
    reference=reference[reference.service_day.eq(day)].copy()
    identity=['card_token','service_day','start_time','origin_key','destination_key']
    reference['_legacy_position']=np.arange(len(reference))
    source=frame.copy();source['_source_position']=np.arange(len(source))
    source=source.merge(reference[identity+['_legacy_position']],on=identity,how='left',validate='many_to_one',sort=False)
    if int(source._legacy_position.notna().sum())!=len(reference):raise RuntimeError('Legacy test population mismatch')
    source['_position']=source._legacy_position.fillna(len(reference)+source._source_position)
    source=source.sort_values('_position',kind='stable').drop(columns=['_position','_source_position','_legacy_position']).reset_index(drop=True)
    legacy=source[source.collection_count.eq('1')]
    if not legacy[identity].reset_index(drop=True).equals(reference[identity].reset_index(drop=True)):
        raise RuntimeError('Legacy query identity/order differs')
    return source

def fit_one(task,conditional):
    name=task+('_known_destination' if conditional else '_unknown_destination')
    out=PRIVATE/name;out.mkdir(parents=True,exist_ok=True)
    data=pd.read_parquet(SOURCE);target='first_route' if task=='first_route' else 'route_sequence'
    available='first_route_truth_available' if task=='first_route' else 'route_sequence_truth_available'
    data['target']=data[target];data['truth_available']=data[available].astype(bool)
    cutoff=pd.Timestamp('2018-07-03')
    train=data[data.service_day.le('20180702') & data.end_time.lt(cutoff) & data.truth_available].copy()
    eligible=set(train.groupby('card_token').service_day.nunique().loc[lambda s:s>=2].index)
    train_cards=set(train.card_token)
    val=order_queries(data[data.origin_inside_current_manse & data.service_day.eq('20180703')].copy(),'20180703')
    test=order_queries(data[data.origin_inside_current_manse & data.service_day.eq('20180704')].copy(),'20180704')
    for f in [train,val,test]:
        f['repeated']=f.card_token.isin(eligible);f['new_card']=~f.card_token.isin(train_cards)
    train=prepare(train,conditional).sort_values('start_time',kind='stable')
    val=prepare(val,conditional);test=prepare(test,conditional)
    origin_routes,route_stops,incidence_quality=route_incidence()
    history=History(conditional,origin_routes,route_stops)
    completed=list(train.sort_values('end_time',kind='stable').itertuples(index=False));pointer=0
    rng=np.random.default_rng(SEED);x=[];y=[];weights=[];fit_queries=fit_covered=0
    for day,queries in train.groupby('service_day',sort=True):
        boundary=pd.Timestamp(day)
        while pointer<len(completed) and completed[pointer].end_time<boundary:
            history.update(completed[pointer]);pointer+=1
        if history.latest_end >= (boundary-pd.Timestamp('1970-01-01')).total_seconds():raise RuntimeError('History label timestamp leak')
        if day=='20180701':continue
        for row in queries.itertuples(index=False):
            ds,values,_=history.candidates(row);fit_queries+=1;fit_covered+=row.target in ds
            if not ds:continue
            negative=[d for d in ds if d!=row.target];keep=negative[:3]
            if len(negative)>3:keep+=rng.choice(negative[3:],size=min(3,len(negative)-3),replace=False).tolist()
            selected=([row.target] if row.target in ds else [])+keep
            for d in selected:
                x.append(history.feature(row,d,values));y.append(int(d==row.target));weights.append(1/max(len(selected),1))
    X=np.asarray(x,dtype=np.float32).reshape(-1,FEATURE_COUNT);Y=np.asarray(y,dtype=np.uint8)
    del x,y
    print('ROUTE_FIT_FEATURES',name,'queries',fit_queries,'covered',fit_covered,'pairs',len(Y),flush=True)
    model=HistGradientBoostingClassifier(**PARAMETERS)
    if len(np.unique(Y))!=2:raise RuntimeError('Binary fit labels insufficient')
    model.fit(X,Y,sample_weight=np.asarray(weights,dtype=np.float32));del X,Y,weights
    frozen=History(conditional,origin_routes,route_stops)
    for row in completed:frozen.update(row)
    if frozen.latest_end >= (val.start_time.min()-pd.Timestamp('1970-01-01')).total_seconds():raise RuntimeError('Frozen history crosses query time')
    va=candidate_arrays(val,frozen)
    v_ml=predictions(va,model.predict_proba(va['X'])[:,1])
    selection_mask=val.end_time.lt(pd.Timestamp('2018-07-04')).to_numpy()
    validation={'frequency':metrics(val,va,va['baseline'],selection_mask),'learned_ranker':metrics(val,va,v_ml,selection_mask)}
    validation_full={'frequency':metrics(val,va,va['baseline']),'learned_ranker':metrics(val,va,v_ml)}
    selected=max(validation,key=lambda key:(validation[key]['expanded_all']['top1'],validation[key]['expanded_all']['top3']))
    save_json(ROOT/(name+'_selection.json'),dict(locked=True,selection_rule='validation completed before July4 midnight; truth-available expanded-all Top1 then Top3',selected=selected,validation=validation,excluded_incomplete_boundary_rows=int((~selection_mask).sum())))
    te=candidate_arrays(test,frozen);test_ml=predictions(te,model.predict_proba(te['X'])[:,1])
    test_results={'frequency':metrics(test,te,te['baseline']),'learned_ranker':metrics(test,te,test_ml)}
    chosen=test_ml if selected=='learned_ranker' else te['baseline']
    bundle=dict(version=1,task=task,conditional_destination=conditional,selected=selected,estimator=model,
                history_state=frozen.state(),feature_count=FEATURE_COUNT,max_candidates=MAX_CANDIDATES,
                source_sha256=digest(SOURCE),code_sha256=digest(Path(__file__)),training_end='2018-07-02',
                input_columns=['card_token','origin_key','start_time']+(['destination_key'] if conditional else []))
    artifact=out/'route_ranker.joblib';joblib.dump(bundle,artifact,compress=3)
    loaded=joblib.load(artifact);reloaded_history=History.restore(loaded['history_state'])
    replay_count=min(128,len(test));input_only=test.iloc[:replay_count][bundle['input_columns']].copy()
    replay_frame=prepare(input_only,conditional);replay=candidate_arrays(replay_frame,reloaded_history)
    replay_prediction=(predictions(replay,loaded['estimator'].predict_proba(replay['X'])[:,1]) if selected=='learned_ranker' else replay['baseline'])
    if not np.array_equal(replay_prediction,chosen[:replay_count]):raise RuntimeError('Outcome-free saved inference differs')
    private=test[['canonical_query_key','card_token','service_day','start_time','origin_key','destination_key','target','truth_available','observed_legs','collection_count','repeated','new_card']].copy()
    for k in range(3):
        private[f'frequency_{k+1}']=te['baseline'][:,k];private[f'learned_{k+1}']=test_ml[:,k];private[f'selected_{k+1}']=chosen[:,k]
    private.to_parquet(out/'test_predictions.parquet',index=False,compression='zstd')
    result=dict(status='completed_local_route_learning',task=task,input_condition='observed_final_alighting_stop_given' if conditional else 'origin_time_card_history_only',
                source_sha256=bundle['source_sha256'],code_sha256=bundle['code_sha256'],model_sha256=digest(artifact),
                train_rows=len(train),train_classes=int(train.target.nunique()),training_cards=len(train_cards),
                warmup='2018-07-01',supervised_fit_day='2018-07-02',fit_queries=fit_queries,fit_covered_queries=fit_covered,
                validation_rows=len(val),validation_selection_rows=int(selection_mask.sum()),validation_boundary_rows_excluded=int((~selection_mask).sum()),
                validation_full_data=validation_full,test_rows=len(test),selected=selected,validation=validation,test_results=test_results,
                parameters=PARAMETERS,feature_count=FEATURE_COUNT,static_incidence_quality=incidence_quality,
                serialization_outcome_free_replayed_queries=replay_count,serialization_check='PASS',
                software_versions=dict(sklearn=sklearn.__version__,pandas=pd.__version__,numpy=np.__version__),
                limits=['Observed historical bus-line labels, not GPS geometry or optimal paths.',
                        'Conditional setting explicitly supplies final alighting stop; it is not destination inference.',
                        'Route chain target is complete bus-only line order; missing/rail route IDs are unassessable.',
                        'Historical July4 sample was previously examined; retrospective development validation, not pristine or current 2026 testing.',
                        'Card+issuer identifiers are not identified persons or linked service users.',
                        'Missing intermediate alighting IDs prevent observed transfer-location validation.'])
    save_json(ROOT/(name+'_results.json'),result)
    print('ROUTE_COMPLETED',name,json.dumps(dict(selected=selected,test=test_results[selected])),flush=True)

if __name__=='__main__':
    try:
        parser=argparse.ArgumentParser();parser.add_argument('--task',choices=['first_route','route_sequence'],required=True);parser.add_argument('--known-destination',action='store_true');args=parser.parse_args()
        fit_one(args.task,args.known_destination)
    except Exception as exc:
        import traceback
        print('ROUTE_TRAIN_FAILED',type(exc).__name__,'line',traceback.extract_tb(exc.__traceback__)[-1].lineno)
        raise SystemExit(1)
