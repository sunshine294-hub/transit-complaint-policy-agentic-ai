"""Direct 2018 regional destination learning; no pretrained Seoul weights.

Only aggregate diagnostics are public. Tokens, row predictions, histories and
models remain inside the designated private output directory.
"""
from pathlib import Path
import os
os.environ.setdefault('OMP_NUM_THREADS','3')
os.environ.setdefault('OPENBLAS_NUM_THREADS','3')
import sys,json,math,time,gc,shutil
from collections import Counter
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
V2=ROOT.parent/'taims_destination_model_v2_20261205'
if str(V2) not in sys.path:sys.path.insert(0,str(V2))
import ranker as R
import geo_features as G
O=R.old
PRIVATE=DATA/'private'/'manse_local_model_20261205'
SOURCE=DATA/'private'/'manse_od_transfer_audit_20261205'/'historical_linked_journeys.parquet'
ENRICHMENT=DATA/'private'/'manse_route_model_20261205'/'first_route_enrichment.parquet'
IDENTITY=['card_token','service_day','start_time','origin_key','destination_key']
PARAMS=dict(max_iter=80,max_leaf_nodes=15,learning_rate=.08,min_samples_leaf=50,
            l2_regularization=20.,early_stopping=False,random_state=20261205)
CHUNK_QUERIES=4000
SEED=20261205
CONDITIONAL_BACKGROUND_LIMIT=60000

def save(path,value):O.save_json(path,value)
def features_n(condition):return 89 if condition=='first_route_known' else 77
def route_keys(row):return [(row.first_route,row.origin,row.hourbin),(row.first_route,row.origin),row.first_route]
def empty_history():
 h=R.empty_history();h.update(route_tables=[{} for _ in range(3)],route_totals=[{} for _ in range(3)],route_tops=[{} for _ in range(3)],route_maxes=[{} for _ in range(3)])
 return h
def update(h,row):
 R.update(h,row)
 if row.first_route:
  for i,(table,total,tops,key) in enumerate(zip(h['route_tables'],h['route_totals'],h['route_tops'],route_keys(row))):
   if key not in table:table[key]=Counter();total[key]=0
   table[key][row.target]+=1;total[key]+=1;tops.pop(key,None)
   h.setdefault('route_maxes',[{} for _ in range(3)])[i].pop(key,None)
def route_values(h,row):
 return [(t.get(k,{}),n.get(k,0)) for t,n,k in zip(h['route_tables'],h['route_totals'],route_keys(row))]
def candidate_ids(h,row,condition):
 base,values=R.candidates(h,row)
 if condition!='first_route_known' or not row.first_route:return base,values
 lists=[]
 for counts,cache,key in zip([x[0] for x in route_values(h,row)],h['route_tops'],route_keys(row)):
  if key not in cache:cache[key]=sorted(counts,key=lambda d:(-counts[d],d))[:40]
  lists.append(cache[key])
 pool=lists[0][:8]+lists[1][:16]+lists[2][:20]+base[:36]+base+lists[0]+lists[1]+lists[2]
 return list(dict.fromkeys(pool))[:64],values
def vector(h,row,d,values,condition,geo,destinations):
 x=R.feature(h,row,d,values)
 x.extend(G.features(row.origin_key,destinations[d],bool(row.origin_inside_current_manse),geo))
 if condition=='first_route_known':
  rv=route_values(h,row);fractions=[]
  for i,((c,n),key) in enumerate(zip(rv,route_keys(row))):
   cache=h.setdefault('route_maxes',[{} for _ in range(3)])[i]
   if key not in cache:cache[key]=max(c.values(),default=1)
   v=c.get(d,0);x.extend([math.log1p(v),v/max(n,1),v/max(cache[key],1)]);fractions.append(v/max(n,1))
  x.extend([float(bool(row.first_route)),float(d in rv[2][0]),.4*fractions[0]+.4*fractions[1]+.2*fractions[2]])
 if len(x)!=features_n(condition):raise RuntimeError('Unexpected local feature width')
 return x
def baseline_ids(h,row,values,condition):
 if condition=='first_route_known' and row.first_route:
  for counts,_ in route_values(h,row):
   if counts:return sorted(counts,key=lambda d:(-counts[d],d))[:3]
 return O.baseline_candidates(values)
def encode(frame,cm,om,dm,eligible):
 f=R.encode(frame,cm,om,dm,eligible)
 # Four dates contain no repeated weekday. Use weekday/weekend day type only.
 f['weekday']=f.weekend.astype(int)*6
 return f
def maps(frame):
 cm={x:i for i,x in enumerate(sorted(frame.card_token.unique()))}
 om={x:i for i,x in enumerate(sorted(frame.origin_key.unique()))}
 destinations=sorted(frame.destination_key.unique());dm={x:i for i,x in enumerate(destinations)}
 return cm,om,dm,destinations
def safe_remove(path):
 p=Path(path).resolve()
 if not p.is_relative_to(PRIVATE.resolve()) or p.suffix not in {'.dat','.tmp'}:raise ValueError('Temporary cleanup escaped private scope')
 if p.exists():p.unlink()
def history_only(train):
 h=empty_history()
 for row in train.sort_values('end_time',kind='stable').itertuples(index=False):update(h,row)
 return h
def training_arrays(train,condition,geo,destinations,folder):
 rows=list(train.itertuples(index=False));by_end=sorted(rows,key=lambda r:r.end_time)
 first=pd.Timestamp(train.start_time.min().date());fit_start=first+pd.Timedelta(days=1)
 if condition=='first_route_known':
  fit_count=sum(int(g.origin_inside_current_manse.sum())+min(CONDITIONAL_BACKGROUND_LIMIT,int((~g.origin_inside_current_manse).sum())) for day,g in train[train.start_time.ge(fit_start)].groupby('calendar_day'))
 else:fit_count=int(train.start_time.ge(fit_start).sum())
 cap=max(1,fit_count*7);width=features_n(condition)
 if shutil.disk_usage(folder).free<8*1024**3+cap*(width*4+5):raise RuntimeError('Insufficient 8 GiB disk reserve')
 xp=folder/'fit_X.dat';yp=folder/'fit_y.dat';wp=folder/'fit_weights.dat'
 X=np.memmap(xp,dtype=np.float32,mode='w+',shape=(cap,width));y=np.memmap(yp,dtype=np.uint8,mode='w+',shape=(cap,));w=np.memmap(wp,dtype=np.float32,mode='w+',shape=(cap,))
 h=empty_history();pointer=cursor=queries=covered=full_fit_queries=regional_fit_queries=0;rng=np.random.default_rng(SEED)
 for day,group in train.groupby('calendar_day',sort=True):
  boundary=pd.Timestamp(day)
  while pointer<len(by_end) and by_end[pointer].end_time<boundary:update(h,by_end[pointer]);pointer+=1
  if boundary<fit_start:continue
  full_fit_queries+=len(group)
  if condition=='first_route_known':
   inside=group[group.origin_inside_current_manse];outside=group[~group.origin_inside_current_manse]
   if len(outside)>CONDITIONAL_BACKGROUND_LIMIT:outside=outside.sample(n=CONDITIONAL_BACKGROUND_LIMIT,random_state=SEED+int(day))
   group=pd.concat([inside,outside]).sort_values(['start_time','card','origin'],kind='stable')
  regional_fit_queries+=int(group.origin_inside_current_manse.sum())
  ordered=list(group.itertuples(index=False))
  for start in range(0,len(ordered),CHUNK_QUERIES):
   chunk_x=[];chunk_y=[];chunk_w=[]
   for row in ordered[start:start+CHUNK_QUERIES]:
    ds,values=candidate_ids(h,row,condition);queries+=1;covered+=row.target in ds
    neg=[d for d in ds if d!=row.target]
    neg.sort(key=lambda d:(-O.context_score(values,d),d));keep=neg[:3];rest=neg[3:]
    if rest:keep.extend(rng.choice(rest,size=min(3,len(rest)),replace=False).tolist())
    if row.target in ds:keep=[row.target]+keep
    if not keep:continue
    weight=1/len(keep)
    for d in keep:
     chunk_x.append(vector(h,row,d,values,condition,geo,destinations));chunk_y.append(d==row.target)
     chunk_w.append((weight,float(row.origin_inside_current_manse)))
   size=len(chunk_y)
   if cursor+size>cap:raise RuntimeError('Pair capacity exceeded')
   if size:
    X[cursor:cursor+size]=np.asarray(chunk_x,dtype=np.float32)
    y[cursor:cursor+size]=np.asarray(chunk_y,dtype=np.uint8)
    # Store query-normalized base weights; region mask is a static origin feature.
    w[cursor:cursor+size]=np.asarray([q[0] for q in chunk_w],dtype=np.float32)
   cursor+=size
   if (start//CHUNK_QUERIES)%10==0:print('LOCAL_FEATURE_CHUNK',condition,day,'processed_queries',min(start+CHUNK_QUERIES,len(ordered)),'pairs',cursor,flush=True)
  print('LOCAL_FEATURES',condition,day,'queries',len(group),'pairs',cursor,flush=True)
 X.flush();y.flush();w.flush();del rows,by_end;gc.collect()
 return X,y,w,cursor,h,dict(first_history_day=first.strftime('%Y%m%d'),fit_start=fit_start.strftime('%Y%m%d'),queries=queries,all_available_fit_queries=full_fit_queries,regional_fit_queries=regional_fit_queries,conditional_background_daily_limit=CONDITIONAL_BACKGROUND_LIMIT if condition=='first_route_known' else None,background_selection='all regional origins retained; seeded sample based only on origin region and day, no target/first_route filtering' if condition=='first_route_known' else 'all fit queries',history_scope='all completed provided training records, independent of fit-query sampling',natural_candidate_covered=covered,pairs=cursor,positive_pairs=int(y[:cursor].sum()),chunk_queries=CHUNK_QUERIES,negative_rule='natural positive plus 3 hard and up to 3 seeded random negatives; no forced positive'),[xp,yp,wp]
def evaluate(frame,bundle):
 h=bundle['history'];condition=bundle['condition'];destinations=bundle['destinations']
 f=encode(frame,bundle['card_map'],bundle['origin_map'],bundle['dest_map'],bundle['fixed_eligible_cards'])
 preds=[];recall=[];baselines=[]
 for start in range(0,len(f),1000):
  g=f.iloc[start:start+1000];rows=list(g.itertuples(index=False));dslist=[];X=[];offset=[0]
  for row in rows:
   ds,values=candidate_ids(h,row,condition);dslist.append(ds)
   X.extend(vector(h,row,d,values,condition,bundle['geo'],destinations) for d in ds);offset.append(len(X))
   baselines.append(baseline_ids(h,row,values,condition));recall.append(row.target in ds)
  scores=bundle['estimator'].predict_proba(np.asarray(X,dtype=np.float32).reshape(-1,features_n(condition)))[:,1] if bundle['kind']=='hgb' and X else None
  for i,ds in enumerate(dslist):
   if bundle['kind']=='frequency':chosen=baselines[-len(rows)+i]
   else:
    s=scores[offset[i]:offset[i+1]];order=np.lexsort((np.asarray(ds),-s))[:3];chosen=[ds[k] for k in order]
   preds.append(chosen+[-2]*(3-len(chosen)))
 pred=np.asarray(preds,dtype=np.int32);truth=f.target.to_numpy();hit1=pred[:,0]==truth;hit3=(pred==truth[:,None]).any(axis=1)
 groups={'all':np.ones(len(f),bool),'legacy_single_tap':f.collection_count.eq('1').to_numpy(),'multi_tap':f.collection_count.ne('1').to_numpy(),'fixed_legacy_two_day_cards':(f.card_token.isin(bundle['fixed_eligible_cards'])&f.collection_count.eq('1')).to_numpy(),'known_to_model':f.card.ge(0).to_numpy(),'new_to_model':f.card.lt(0).to_numpy(),'first_route_available':f.first_route.ne('').to_numpy(),'first_route_unavailable':f.first_route.eq('').to_numpy()}
 metrics={}
 for name,mask in groups.items():
  n=int(mask.sum());metrics[name]=dict(queries=n,cards=int(f.loc[mask,'card_token'].nunique()),top1=float(hit1[mask].mean()) if n else None,top3=float(hit3[mask].mean()) if n else None,candidate_recall=float(np.asarray(recall)[mask].mean()) if n else None,correct1=int(hit1[mask].sum()),correct3=int(hit3[mask].sum()))
 result=f[['source_row_id','card_token','service_day','start_time','origin_key','destination_key','collection_count','first_route']].copy()
 for i in range(3):result[f'pred_{i+1}']=[destinations[d] if d>=0 else None for d in pred[:,i]]
 return metrics,result
def read_data():
 raw=pd.read_parquet(SOURCE);raw['source_row_id']=np.arange(len(raw));en=pd.read_parquet(ENRICHMENT)
 # Query identity may occur more than once; use a route only when unambiguous.
 known=en[en.first_route_truth_available & en.first_route.notna() & en.first_route.ne('')]
 distinct=known[IDENTITY+['first_route']].drop_duplicates();counts=distinct.groupby(IDENTITY,dropna=False).first_route.nunique()
 ambiguous=counts[counts>1]
 unique=distinct.merge(counts.rename('_route_count').reset_index(),on=IDENTITY,validate='many_to_one')
 unique=unique[unique._route_count.eq(1)].drop(columns='_route_count').drop_duplicates(IDENTITY)
 raw=raw.merge(unique,on=IDENTITY,how='left',validate='many_to_one');raw['first_route']=raw.first_route.fillna('')
 return raw,dict(rows=len(raw),ambiguous_route_identity_keys=len(ambiguous),first_route_rows=int(raw.first_route.ne('').sum()),source_sha256=O.digest(SOURCE),enrichment_sha256=O.digest(ENRICHMENT))
def bundle_for(train,condition,geo,eligible,kind='frequency',estimator=None):
 cm,om,dm,ds=maps(train);encoded=encode(train,cm,om,dm,eligible)
 return dict(version=1,condition=condition,kind=kind,estimator=estimator,history=None,card_map=cm,origin_map=om,dest_map=dm,destinations=ds,geo=geo,fixed_eligible_cards=eligible,feature_count=features_n(condition),max_candidates=64,training_end=str(train.end_time.max()),time_unit='timedelta_total_seconds',weekday_contract='weekend/day-type only; no repeated-weekday learning claim'),encoded
def run_condition(raw,condition,geo,eligible):
 folder=PRIVATE/condition;folder.mkdir(parents=True,exist_ok=True)
 train=raw[raw.service_day.le('20180702') & raw.end_time.lt(pd.Timestamp('2018-07-03'))].copy()
 val=raw[raw.origin_inside_current_manse & raw.service_day.eq('20180703') & raw.end_time.lt(pd.Timestamp('2018-07-04'))].copy()
 test=raw[raw.origin_inside_current_manse & raw.service_day.eq('20180704')].copy()
 train['split']='train';val['split']='validation';test['split']='test'
 base,encoded=bundle_for(train,condition,geo,eligible)
 X,y,w,n,h,fit,temp=training_arrays(encoded,condition,geo,base['destinations'],folder)
 # The fit loop leaves out the last fit day's labels; evaluation snapshot uses all completed train labels.
 h=history_only(encoded);base['history']=h
 choices={};val_predictions={};models={}
 for name,multiplier in [('frequency',None),('hgb_region1',1.),('hgb_region10',10.)]:
  b=dict(base)
  if multiplier is not None:
   model=HistGradientBoostingClassifier(**PARAMS)
   # geo origin-inside is column 69, known before boarding and independent of target.
   weights=np.asarray(w[:n])*(1+(multiplier-1)*np.asarray(X[:n,69]));weights=weights/weights.mean()
   model.fit(X[:n],y[:n],sample_weight=weights);b.update(kind='hgb',estimator=model,region_multiplier=multiplier)
  path=folder/f'{name}.joblib';joblib.dump(b,path,compress=3);models[name]=path
  metrics,pred=evaluate(val,b);choices[name]=metrics;val_predictions[name]=pred
  print('LOCAL_VALIDATION',condition,name,json.dumps(metrics['all']),flush=True)
 chosen=max(choices,key=lambda k:(choices[k]['all']['top1'],choices[k]['all']['top3']))
 decision=dict(locked=True,condition=condition,selected=chosen,selection_rule='2018-07-03 Manse queries completed before 07-04; Top1 then Top3',validation=choices,new_test_used_for_selection=False,selected_model_sha256=O.digest(models[chosen]))
 save(ROOT/f'decision_{condition}.json',decision)
 selected=joblib.load(models[chosen]);frozen_metrics,frozen_pred=evaluate(test,selected)
 frozen_pred.to_parquet(folder/'test_frozen_predictions.parquet',index=False,compression='zstd')
 val_predictions[chosen].to_parquet(folder/'validation_predictions.parquet',index=False,compression='zstd')
 baseline_metrics,baseline_pred=evaluate(test,base);baseline_pred.to_parquet(folder/'test_frequency_predictions.parquet',index=False,compression='zstd')
 # Release first fit memmaps before generating a larger refit matrix.
 del X,y,w,h,encoded,selected,b,model,weights,base,val_predictions;gc.collect()
 for p in temp:safe_remove(p)
 train3=raw[raw.service_day.le('20180703') & raw.end_time.lt(pd.Timestamp('2018-07-04'))].copy();train3['split']='train'
 refreshed,encoded3=bundle_for(train3,condition,geo,eligible)
 refit=None
 if chosen!='frequency':
  X,y,w,n,h,refit,temp=training_arrays(encoded3,condition,geo,refreshed['destinations'],folder)
  multiplier=10. if chosen.endswith('10') else 1.;weights=np.asarray(w[:n])*(1+(multiplier-1)*np.asarray(X[:n,69]));weights=weights/weights.mean()
  model=HistGradientBoostingClassifier(**PARAMS);model.fit(X[:n],y[:n],sample_weight=weights)
  refreshed.update(kind='hgb',estimator=model,region_multiplier=multiplier)
  del X,y,w,weights,h;gc.collect()
  for p in temp:safe_remove(p)
 refreshed['history']=history_only(encoded3)
 refreshed_path=folder/'selected_refreshed.joblib';joblib.dump(refreshed,refreshed_path,compress=3)
 refreshed_metrics,refreshed_pred=evaluate(test,refreshed);refreshed_pred.to_parquet(folder/'test_refreshed_predictions.parquet',index=False,compression='zstd')
 refreshed_base=dict(refreshed,kind='frequency',estimator=None)
 refreshed_frequency,refreshed_frequency_pred=evaluate(test,refreshed_base);refreshed_frequency_pred.to_parquet(folder/'test_refreshed_frequency_predictions.parquet',index=False,compression='zstd')
 result=dict(condition=condition,selected=chosen,features=features_n(condition),train2_queries=len(train),train3_queries=len(train3),validation_queries=len(val),test_queries=len(test),fit=fit,validation=choices,frozen=dict(selected=frozen_metrics,frequency=baseline_metrics),refreshed=dict(selected=refreshed_metrics,frequency=refreshed_frequency,fit=refit),selected_frozen_model=str(models[chosen]),selected_frozen_model_sha256=O.digest(models[chosen]),refreshed_model=str(refreshed_path),refreshed_model_sha256=O.digest(refreshed_path),decision_sha256=O.digest(ROOT/f'decision_{condition}.json'))
 del refreshed,refreshed_base,encoded3,train3;gc.collect()
 return result
def main():
 PRIVATE.mkdir(parents=True,exist_ok=True);started=time.monotonic();raw,source=read_data();geo,geo_meta=G.build_geo()
 fixed=raw[raw.origin_inside_current_manse & raw.collection_count.eq('1') & raw.service_day.le('20180702') & raw.end_time.lt(pd.Timestamp('2018-07-03'))]
 days=fixed.groupby('card_token').service_day.nunique();eligible=set(days[days>=2].index)
 if len(eligible)!=91:raise RuntimeError('Legacy fixed two-day card cohort changed')
 previous=json.loads((ROOT/'local_results.json').read_text(encoding='utf-8')) if (ROOT/'local_results.json').exists() else {}
 done=previous.get('conditions',{}) if previous.get('source',{}).get('source_sha256')==source['source_sha256'] and previous.get('source',{}).get('enrichment_sha256')==source['enrichment_sha256'] else {}
 report=dict(status='running',source=source,geo=geo_meta,fixed_legacy_two_day_cards=len(eligible),conditional_sampling_locked_before_validation=dict(background_limit_per_actual_calendar_day=CONDITIONAL_BACKGROUND_LIMIT,regional_queries='all',seed_formula='20261205 + int(calendar_day)',selection_inputs=['origin_inside_current_manse','calendar_day'],history_records='all completed train records'),conditions=done)
 save(ROOT/'local_results.json',report)
 for condition in ['no_route_input','first_route_known']:
  if condition in done:
   print('LOCAL_CONDITION_REUSED',condition,flush=True);continue
  report['conditions'][condition]=run_condition(raw,condition,geo,eligible);save(ROOT/'local_results.json',report)
 report.update(status='completed',elapsed_seconds=round(time.monotonic()-started,2),source_sha256=O.digest(SOURCE),enrichment_sha256=O.digest(ENRICHMENT),code_sha256=O.digest(Path(__file__)),ranker_sha256=O.digest(V2/'ranker.py'),geo_code_sha256=O.digest(ROOT/'geo_features.py'),parameters=PARAMS,validation_boundary_rows_excluded=int((raw.origin_inside_current_manse & raw.service_day.eq('20180703') & raw.end_time.ge(pd.Timestamp('2018-07-04'))).sum()),resume_note='Unconditional condition was completed before conditional-only caching/sampling optimization. Its candidates, numeric features, training weights and predictions were unchanged; output-free loaded-model replay is checked separately.',limits=['2018 retrospective development data, not current 2026 Manse validation.','Four dates cannot establish eight-active-day or repeated-weekday personal patterns.','collection_count reflects observed leg count; multi-leg rows are retained, not treated as duplicates.','Test date was observed in prior exploratory transfer diagnostics.','First-route-known is a separate observable-input task, not unconditional destination accuracy.','Conditional background fit sampling differs from unconditional; not an input-only ablation.','No pretrained Seoul estimator weights are loaded.'])
 save(ROOT/'local_results.json',report);print('LOCAL_LEARNING_COMPLETE',flush=True)
if __name__=='__main__':
 try:main()
 except Exception as exc:
  save(ROOT/'local_failure.json',dict(status='failed',error_type=type(exc).__name__));print('LOCAL_LEARNING_FAILED',type(exc).__name__,flush=True);sys.exit(1)
