'use strict';
// Fits the live projection model (routing.cjs) to logged GBIS predictions vs derived actual passages.
// Actual passage: a vehicle predicted <=150 s at a station that is gone at the station's next poll
// passed at min(last poll + predicted seconds, next poll).
// usage: node calibrate-live.cjs [--hours 48] [--until YYYY-MM-DD] [--split-date YYYY-MM-DD] [--dry]
const fs=require('node:fs'),path=require('node:path');
const kstSeconds=ms=>{const d=new Date(ms+9*3600000);return d.getUTCHours()*3600+d.getUTCMinutes()*60+d.getUTCSeconds()+d.getUTCMilliseconds()/1000;};
function derivePassages(rows) {
  const polls=new Map(),groups=new Map();
  for(const r of rows){if(!polls.has(r.station_id))polls.set(r.station_id,new Set());polls.get(r.station_id).add(r.polled_at);
    if(r.plate){const k=r.station_id+'|'+r.route_id+'|'+r.plate;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}}
  const sortedPolls=new Map([...polls].map(([s,v])=>[s,[...v].sort((a,b)=>a-b)])),out=[];
  for(const list of groups.values()){
    list.sort((a,b)=>a.polled_at-b.polled_at);const seen=new Set(list.map(r=>r.polled_at));
    for(const r of list){
      const ps=sortedPolls.get(r.station_id),next=ps.find(t=>t>r.polled_at);
      if(next===undefined||seen.has(next)||next-r.polled_at>150000||r.pred_sec>150)continue;
      out.push({station:r.station_id,route:r.route_id,plate:r.plate,staOrder:r.sta_order,t:Math.min(r.polled_at+r.pred_sec*1000,next)});
    }
  }
  return out;
}
const mae=a=>a.length?a.reduce((s,x)=>s+Math.abs(x),0)/a.length:null;
function main(){
  const {DatabaseSync}=require('node:sqlite');
  const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d;};
  const db=new DatabaseSync(require('./build-db.cjs').DB_PATH,{readOnly:true});
  const routing=require('./routing.cjs').createRouting(db,{calibrationPath:'-'}),M=routing.calibrationModel,params=routing.params,defaults={...params};
  const since=Date.now()-Number(arg('hours',48))*3600000;
  // --until YYYY-MM-DD: 그날 0시(KST) 전까지만 읽는다(메모리 절약, 검증 기간 고정)
  const untilDate=arg('until',null),until=untilDate?Date.parse(untilDate+'T00:00:00+09:00'):Date.now()+1;
  const rows=db.prepare('SELECT * FROM prediction_log WHERE polled_at>=? AND polled_at<? ORDER BY polled_at').all(since,until);
  if(!rows.length){console.log('prediction_log 비어 있음: collect-predictions.cjs를 먼저 실행하세요.');return;}
  // Keep only rows whose GBIS staOrder matches the route sequence in the DB (others are unknown routes/versions).
  const valid=rows.filter(r=>{const i=M.seqIndex.get(r.route_id+'|'+r.sta_order);return i!==undefined&&M.routeStops.get(r.route_id)[i].stop_id===r.station_id;});
  const passages=derivePassages(valid);
  const base=M.pattern(M.templateDate(new Date(rows[0].polled_at+9*3600000).toISOString().slice(0,10)));
  // Poll-cycle snapshots (1-minute buckets) rebuilt as the live map routeFactors() expects.
  const buckets=new Map();
  for(const r of rows){const b=Math.floor(r.polled_at/60000);if(!buckets.has(b))buckets.set(b,new Map());const live=buckets.get(b);if(!live.has(r.station_id))live.set(r.station_id,new Map());const items=live.get(r.station_id),k=r.route_id;if(!items.has(k))items.set(k,{routeId:r.route_id,staOrder:r.sta_order,predSecs:[],plateNos:[],stopsAway:[],endBus:[]});if(r.plate){const it=items.get(k);it.predSecs.push(r.pred_sec);it.plateNos.push(r.plate);it.stopsAway.push(r.stops_away);}}
  for(const [b,live] of buckets)buckets.set(b,new Map([...live].map(([s,m])=>[s,[...m.values()]])));
  // Historical link times re-fitted on real passages: per-route scale = actual / model over consecutive
  // passages of the same vehicle, shrunk toward 1 with a 600 s prior.
  const runs=new Map();for(const p of passages){const k=p.route+'|'+p.plate;if(!runs.has(k))runs.set(k,[]);runs.get(k).push(p);}
  const sums=new Map();
  for(const list of runs.values()){list.sort((a,b)=>a.t-b.t);for(let k=1;k<list.length;k++){const a=list[k-1],b=list[k],ia=M.seqIndex.get(a.route+'|'+a.staOrder),ib=M.seqIndex.get(b.route+'|'+b.staOrder);if(!(ib>ia)||b.t-a.t>90*60000)continue;let model=0;for(let j=ia;j<ib;j++)model+=base.seg(a.route,j);const s=sums.get(a.route)||{a:0,m:0,n:0};s.a+=(b.t-a.t)/1000;s.m+=model;s.n++;sums.set(a.route,s);}}
  params.routeScale=Object.fromEntries([...sums].map(([r,s])=>[r,Math.round(Math.min(3,Math.max(.25,(s.a+600)/(s.m+600)))*1000)/1000]));
  const byPlate=new Map();for(const r of valid)if(r.plate&&r.pred_sec!=null){const k=r.route_id+'|'+r.plate;if(!byPlate.has(k))byPlate.set(k,[]);byPlate.get(k).push(r);}
  let samples=[];const direct=[],used=new Set();
  for(const p of passages){
    const list=M.routeStops.get(p.route),iB=M.seqIndex.get(p.route+'|'+p.staOrder);if(!list||iB===undefined)continue;
    for(const r of byPlate.get(p.route+'|'+p.plate)||[]){
      const lead=p.t-r.polled_at;if(lead<=0||lead>100*60000)continue;
      if(r.station_id===p.station){if(r.pred_sec>150)direct.push((r.polled_at+r.pred_sec*1000-p.t)/1000);continue;}
      // The vehicle must reach A before it passes B, otherwise B is behind it.
      if(r.pred_sec*1000>=lead)continue;const iA=M.seqIndex.get(p.route+'|'+r.sta_order);if(iA===undefined)continue;
      const n=((iB-iA)%list.length+list.length)%list.length;if(!n)continue;
      // B must lie beyond A seen from the vehicle's position (A - stopsAway), not between the vehicle and A.
      if(!(r.stops_away>=0)||n>=list.length-r.stops_away)continue;
      // One sample per (passage, upstream station, 10-min lead band) keeps the fit balanced and fast.
      const key=p.station+'|'+p.plate+'|'+p.t+'|'+r.station_id+'|'+Math.floor(lead/600000);if(used.has(key))continue;used.add(key);
      samples.push({route:p.route,iA,n,t0:kstSeconds(r.polled_at),pred:r.pred_sec,bucket:Math.floor(r.polled_at/60000),actual:kstSeconds(p.t)+(p.t-r.polled_at>0&&kstSeconds(p.t)<kstSeconds(r.polled_at)?86400:0),lead:lead/1000});
    }
  }
  const MAX_SAMPLES=4000;if(samples.length>MAX_SAMPLES){const step=samples.length/MAX_SAMPLES;samples=Array.from({length:MAX_SAMPLES},(_,i)=>samples[Math.floor(i*step)]);}
  // Time split for --holdout: fit on the earlier 70% of samples, evaluate on the later 30%.
  samples.forEach(s=>s.at=s.bucket);samples.sort((a,b)=>a.at-b.at);
  // --split-date YYYY-MM-DD: train on earlier KST days, test from that day on (day-level holdout).
  const splitDate=arg('split-date',null),splitAt=splitDate?Date.parse(splitDate+'T00:00:00+09:00')/60000:null;
  const all=samples,cut=splitAt!==null?all.filter(s=>s.at<splitAt).length:Math.floor(all.length*.7),holdout=process.argv.includes('--holdout')||splitAt!==null;
  if(holdout)samples=all.slice(0,cut);
  function errors(){
    const fcache=new Map();
    return samples.map(s=>{if(!fcache.has(s.bucket))fcache.set(s.bucket,M.routeFactors(base,buckets.get(s.bucket)));const f=fcache.get(s.bucket).get(s.route)??1;
      for(const x of M.trajectory(base,s.route,s.iA,s.t0+s.pred,s.t0,f))if(x.n===s.n)return x.t-s.actual;return 0;});
  }
  // busMps up to 100 km/h (27.8 m/s).
  const grid={busMps:[4,5,6,7,8,9,10,12,14,17,20,23,27.8],kalmanMeasVar:[0.02,0.05,0.09,0.2,0.5,1,2,5],decaySeconds:[150,300,600,1200,1800,3600,7200],layoverSeconds:[0,60,120,300,600,900],lateDrift:[0,0.05,0.1,0.15,0.2,0.25,0.3,0.4]};
  const defaultErr=(()=>{const scale=params.routeScale;params.routeScale=null;const e=errors();params.routeScale=scale;return e;})();let best={mae:mae(errors()),params:{...defaults,routeScale:params.routeScale}};
  // Coordinate descent over the grid (two sweeps) instead of the full product.
  for(let sweep=0;sweep<2;sweep++)for(const [name,values] of Object.entries(grid))for(const v of values){
    Object.assign(params,best.params,{[name]:v});const m=mae(errors());if(m!==null&&m<best.mae)best={mae:m,params:{...params}};
  }
  const bands=[[0,600],[600,1200],[1200,2400],[2400,3600],[3600,6000]];
  let holdoutReport=null;
  if(holdout){
    const band=(list,errs)=>bands.map(([a,b])=>{const e=errs.filter((_,i)=>list[i].lead>=a&&list[i].lead<b);return {fromMinutes:a/60,toMinutes:b/60,n:e.length,maeSeconds:mae(e),biasSeconds:e.length?e.reduce((s,x)=>s+x,0)/e.length:null};});
    const test=all.slice(cut);samples=test;Object.assign(params,best.params);const fittedErr=errors();
    const scale=params.routeScale;Object.assign(params,defaults,{routeScale:null});const defaultErrTest=errors();Object.assign(params,best.params,{routeScale:scale});
    holdoutReport={trainSamples:cut,testSamples:test.length,testFrom:new Date(test[0]?.at*60000).toISOString(),fitted:band(test,fittedErr),defaults:band(test,defaultErrTest)};
    samples=all;
  }
  Object.assign(params,best.params);const fitted=errors();
  const byHorizon=bands.map(([a,b])=>{const e=fitted.filter((_,i)=>samples[i].lead>=a&&samples[i].lead<b);return {fromMinutes:a/60,toMinutes:b/60,n:e.length,maeSeconds:mae(e),biasSeconds:e.length?e.reduce((s,x)=>s+x,0)/e.length:null};});
  const report={fittedAt:new Date().toISOString(),rows:rows.length,validRows:valid.length,scaledRoutes:Object.keys(params.routeScale).length,passages:passages.length,samples:fitted.length,params:best.params,mae:best.mae,defaultMae:mae(defaultErr),gbisDirectMae:mae(direct),gbisDirectSamples:direct.length,byHorizon,templateDate:base.date,holdout:holdoutReport};
  console.log(JSON.stringify(report,null,1));
  if(process.argv.includes('--dry'))return;
  if(report.samples<30){console.log('표본 30개 미만: calibration.json을 쓰지 않습니다. 더 수집해 주세요.');return;}
  fs.writeFileSync(path.join(__dirname,'calibration.json'),JSON.stringify(report,null,1));console.log('calibration.json 저장 · 서버를 재시작하면 적용됩니다.');
}
module.exports={derivePassages};
if(require.main===module)main();
