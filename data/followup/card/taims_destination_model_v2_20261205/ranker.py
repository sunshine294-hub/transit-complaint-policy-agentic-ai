"""Wide causal candidates and temporal features; private primitive histories only."""
from pathlib import Path
import sys,math
from collections import Counter
import numpy as np
import pandas as pd
BASE=Path(__file__).resolve().parent
V1=BASE.parent/'taims_destination_model_20261205'
if str(V1) not in sys.path:sys.path.insert(0,str(V1))
import train_model as old

N_FEATURES=69
MAX_CANDIDATES=64
def empty_history():
 h=old.empty_history();h.update(wide_tops=[{} for _ in old.CONTEXTS],detail={},last_by_card={})
 return h
def update(hist,row):
 old.update(hist,row)
 for i,k in enumerate(old.context_keys(row)):hist['wide_tops'][i].pop(k,None)
 for key in [(row.card,row.origin,row.target),(row.card,row.target)]:
  s=hist['detail'].setdefault(key,dict(n=0,wd=[0]*7,hr=[0]*24,joint=[0]*56,days=Counter(),last_wd=[0.]*7))
  s['n']+=1;s['wd'][row.weekday]+=1;s['hr'][row.hour]+=1;s['joint'][row.weekday*8+row.hourbin]+=1
  s['days'][row.day_ordinal]+=1;s['last_wd'][row.weekday]=max(s['last_wd'][row.weekday],row.end_seconds)
 previous=hist['last_by_card'].get(row.card)
 if previous is None or previous[0]<=row.end_seconds:
  hist['last_by_card'][row.card]=(row.end_seconds,row.origin_as_dest,row.target)
def counters(hist,row):return old.counters(hist,row)
def top(hist,i,key,counts):
 if key not in hist['wide_tops'][i]:hist['wide_tops'][i][key]=sorted(counts,key=lambda d:(-counts[d],d))[:64]
 return hist['wide_tops'][i][key]
def candidates(hist,row):
 values=counters(hist,row);ks=old.context_keys(row)
 lists=[top(hist,i,k,v[0]) for i,(k,v) in enumerate(zip(ks,values))]
 def unique(items):return list(dict.fromkeys(items))
 personal=unique(lists[0][:8]+lists[1][:8]+lists[2][:20]+lists[4][:64]+lists[3][:8])
 local=unique(lists[5][:5]+lists[6][:40])
 last=hist['last_by_card'].get(row.card)
 transition=[d for d in (last[1:3] if last else []) if d>=0]
 selected=unique(personal[:39]+local[:20]+transition+lists[7][:3])
 selected=unique(selected+personal+local)[:MAX_CANDIDATES]
 return selected,values
def detail_features(hist,row,key):
 s=hist['detail'].get(key)
 if s is None:return [0.]*11
 n=s['n'];hr=row.hour
 n7=sum(s['days'].get(row.day_ordinal-k,0) for k in range(1,8))
 n14=sum(s['days'].get(row.day_ordinal-k,0) for k in range(1,15))
 weekend=sum(s['wd'][5:]) if row.weekend else sum(s['wd'][:5])
 last=s['last_wd'][row.weekday]
 return [s['wd'][row.weekday]/n,weekend/n,s['hr'][hr]/n,
         sum(s['hr'][(hr+k)%24] for k in [-1,0,1])/n,
         sum(s['hr'][(hr+k)%24] for k in [-2,-1,0,1,2])/n,
         math.log1p(n7),n7/n,math.log1p(n14),n14/n,
         math.exp(-max(0.,(row.start_seconds-last)/86400)/14) if last else 0.,s['joint'][row.weekday*8+row.hourbin]/n]
def feature(hist,row,d,values):
 x=old.feature(hist,row,d,values)
 x[-2:]=[float(values[4][1]>0),float(values[6][1]>0)]
 x.extend(detail_features(hist,row,(row.card,row.origin,d)))
 x.extend(detail_features(hist,row,(row.card,d)))
 last=hist['last_by_card'].get(row.card)
 if last:
  gap=max(0.,(row.start_seconds-last[0])/86400)
  x.extend([float(d==last[2]),float(d==last[1]),float(row.origin_as_dest==last[2]),math.exp(-gap),min(gap,14)/14])
 else:x.extend([0.,0.,0.,0.,1.])
 card_counts=values[4][0];origin_counts=values[6][0]
 ct=hist['wide_tops'][4].get(row.card,[]);ot=hist['wide_tops'][6].get(row.origin,[])
 card_top=ct[0] if ct else -2;origin_top=ot[0] if ot else -2
 x.extend([float(d==card_top),float(d==origin_top),float(row.weekend)])
 x.extend([math.log1p(len(card_counts)),math.log1p(len(origin_counts)),old.context_score(values,d),float(d in card_counts)])
 assert len(x)==N_FEATURES
 return x
def encode(frame,card_map,origin_map,dest_map,eligible):
 f=old.encode(frame,card_map,origin_map,dest_map,eligible)
 f['hour']=f.start_time.dt.hour;f['day_ordinal']=(f.start_time-pd.Timestamp('1970-01-01')).dt.days
 f['origin_as_dest']=f.origin_key.map(dest_map).fillna(-1).astype(int)
 return f
