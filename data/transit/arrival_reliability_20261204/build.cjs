'use strict';
// GBIS 실시간 도착예측(prediction_log)으로 "앱을 보고 정류장에 나오는 승객"이 겪는 예측 오차 분포를 만든다.
//   같은 정류장·노선·차량번호의 1분 간격 예측을 한 번의 통과로 묶고,
//   마지막 예측(1정거장 이내·2분 이하)으로 실제 도착시각을 복원한 뒤,
//   그보다 3~20분 전에 본 예측의 오차 e = (조회시각+예측초) − 실제도착 (양수 = 버스가 예측보다 일찍 옴)을 모은다.
//   node data/transit/arrival_reliability_20261204/build.cjs
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..');
const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
const BUCKETS=[[180,420,'3-7'],[420,720,'7-12'],[720,1200,'12-20']];
const kstDate=ms=>new Date(ms+9*3600e3).toISOString().slice(0,10);
const active=new Map(),errors=new Map();let passages=0,rejected=0,rows=0;
function add(route,bucket,date,e){const k=route+'|'+bucket;if(!errors.has(k))errors.set(k,[]);errors.get(k).push([e,date]);}
function close(list){
 const last=list[list.length-1];if(!(last.stops_away<=1&&last.pred_sec<=120)){rejected++;return;}
 const actual=last.polled_at+last.pred_sec*1000;passages++;
 const used=new Set();
 for(const r of list){const lead=(actual-r.polled_at)/1000;for(const [lo,hi,name] of BUCKETS){if(lead>=lo&&lead<hi&&!used.has(name)){used.add(name);const e=(r.polled_at+r.pred_sec*1000-actual)/1000;if(Math.abs(e)<=1800)add(r.route_id,name,kstDate(actual),-e);}}}
}
const stmt=db.prepare('SELECT polled_at,station_id,route_id,sta_order,plate,pred_sec,stops_away FROM prediction_log WHERE plate IS NOT NULL AND pred_sec IS NOT NULL ORDER BY id');
let lastSweep=0;
for(const r of stmt.iterate()){rows++;const key=r.station_id+'|'+r.route_id+'|'+r.sta_order+'|'+r.plate,cur=active.get(key);
 if(cur&&(r.polled_at-cur[cur.length-1].polled_at>150000||r.pred_sec>cur[cur.length-1].pred_sec+600)){close(cur);active.delete(key);}
 if(active.has(key))active.get(key).push(r);else active.set(key,[r]);
 if(r.polled_at-lastSweep>300000){lastSweep=r.polled_at;for(const [k,v] of active)if(r.polled_at-v[v.length-1].polled_at>150000){close(v);active.delete(k);}}}
for(const v of active.values())close(v);
// e는 "버스가 예측보다 늦게 온 초"(양수=늦음). 승객이 예측보다 m초 일찍 나오면 대기 = m + e, m + e < 0 이면 놓침.
const dates=[...new Set([...errors.values()].flat().map(x=>x[1]))].sort(),split=dates[Math.floor(dates.length/2)];
const q=(s,p)=>s[Math.min(s.length-1,Math.max(0,Math.round(p*(s.length-1))))];
const quantiles=a=>{const s=[...a].sort((x,y)=>x-y);return Array.from({length:101},(_,i)=>Math.round(q(s,i/100)));};
const out={generatedAt:new Date().toISOString(),method:'GBIS prediction_log, same station/route/plate passage; actual arrival = last poll (<=1 stop, <=120 s) + its prediction; error = actual - (poll + predicted) in seconds for predictions 3-7, 7-12, 12-20 minutes ahead',source:'dashboard/service/transit.sqlite prediction_log',rows,passages,rejectedPassages:rejected,dates:[dates[0],dates.at(-1)],splitDate:split,buckets:{},routes:{},validation:{}};
const pooled={};for(const [k,v] of errors){const [route,b]=k.split('|');(pooled[b]||(pooled[b]=[])).push(...v);if(v.length>=200)(out.routes[route]||(out.routes[route]={}))[b]={n:v.length,q:quantiles(v.map(x=>x[0]))};}
for(const [b,v] of Object.entries(pooled)){out.buckets[b]={n:v.length,q:quantiles(v.map(x=>x[0]))};
 // 검증: 앞 절반 날짜로 고른 여유시간(놓칠 확률 5%)이 뒤 절반 날짜에서도 5% 근처로 맞는지
 const train=v.filter(x=>x[1]<split).map(x=>x[0]).sort((a,b)=>a-b),test=v.filter(x=>x[1]>=split).map(x=>x[0]);if(train.length<100||test.length<100)continue;
 const m=-q(train,0.05),miss=test.filter(e=>m+e<0).length/test.length,wait=test.filter(e=>m+e>=0).reduce((s,e)=>s+m+e,0)/test.filter(e=>m+e>=0).length;
 out.validation[b]={trainN:train.length,testN:test.length,marginSeconds:m,targetMiss:0.05,testMiss:Math.round(miss*1000)/1000,testMeanWaitSeconds:Math.round(wait)};}
fs.writeFileSync(path.join(__dirname,'arrival_reliability.json'),JSON.stringify(out));
console.log(JSON.stringify({rows,passages,rejected,buckets:Object.fromEntries(Object.entries(out.buckets).map(([b,x])=>[b,{n:x.n,p5:x.q[5],p50:x.q[50],p95:x.q[95]}])),routes:Object.keys(out.routes).length,validation:out.validation}));
