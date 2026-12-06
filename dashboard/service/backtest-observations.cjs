'use strict';
// Backtest of the live projection on archived actual passages (GBIS pastArrival -> observations).
// A vehicle's actual passage at stop A at time t0 stands in for its live position; the model projects it
// downstream with the pattern of an EARLIER same-day-type date (no leakage) and is compared with the
// actual passage at B. Fits per-route link scale + lateDrift on dates before --split-date, tests after.
// usage: node backtest-observations.cjs [--split-date 2026-11-21] [--per-date 4000] [--write]
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {dayType}=require('./routing.cjs');
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d;};
const db=new DatabaseSync(require('./build-db.cjs').DB_PATH,{readOnly:true});
const routing=require('./routing.cjs').createRouting(db,{calibrationPath:'-'}),M=routing.calibrationModel;
const split=arg('split-date','2026-11-21'),perDate=Number(arg('per-date',4000)),MAX_LEAD=6000;
const full=M.dates.filter(d=>d.routeCount>100).map(d=>d.date);
const samples=[];
for(const date of full){
  const dt=dayType(date),tpl=full.filter(d=>d<date&&dayType(d)===dt).at(-1);
  if(!tpl){console.log(date,dt,'skip: no earlier template');continue;}
  const base=M.pattern(tpl),trips=M.load(date).trips,out=[];
  for(const trip of trips){
    const ev=trip.events;
    for(let k=0;k<ev.length;k+=3){
      const a=ev[k],t0=a.dep??a.arr,iA=M.seqIndex.get(trip.routeId+'|'+a.sequence);if(iA===undefined)continue;
      for(let m=k+1;m<ev.length;m+=2){
        const b=ev[m],lead=b.arr-t0;if(lead<=0)continue;if(lead>MAX_LEAD)break;
        const iB=M.seqIndex.get(trip.routeId+'|'+b.sequence);if(!(iB>iA))continue;
        const segs=new Float32Array(iB-iA);for(let j=iA;j<iB;j++)segs[j-iA]=base.seg(trip.routeId,j);
        out.push({date,dt,route:trip.routeId,t0,actual:b.arr,lead,segs});
      }
    }
  }
  const step=Math.max(1,out.length/perDate);for(let i=0;i<out.length&&samples.length<1e7;i+=step)samples.push(out[Math.floor(i)]);
  console.log(date,dt,'template',tpl,'candidates',out.length);
  M.dropCaches();
}
const predict=(s,scale,drift)=>{let t=s.t0;for(const g of s.segs)t+=g*scale*(1+drift*Math.min((t-s.t0)/3600,2));return t;};
const mae=a=>a.length?a.reduce((x,y)=>x+Math.abs(y),0)/a.length:null,bias=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const train=samples.filter(s=>s.date<split&&s.dt==='weekday'),test=samples.filter(s=>s.date>=split);
// Per-route link scale on training weekdays: sum(actual) / sum(model), shrunk toward 1 with a 600 s prior.
const sums=new Map();for(const s of train){const v=sums.get(s.route)||{a:0,m:0};v.a+=s.actual-s.t0;v.m+=predict(s,1,0)-s.t0;sums.set(s.route,v);}
const routeScale=Object.fromEntries([...sums].map(([r,v])=>[r,Math.round(Math.min(3,Math.max(.25,(v.a+600)/(v.m+600)))*1000)/1000]));
const sc=s=>routeScale[s.route]??1;
// Horizon curve: factor c(x) on the model lead x, fitted per band as sum(actual)/sum(model) and
// linearly interpolated between band centres (applied after the optional route scale).
const KNOTS=[300,900,1800,3000,4800];
const interp=(curve,x)=>{if(!curve)return 1;if(x<=curve[0][0])return curve[0][1];for(let i=1;i<curve.length;i++)if(x<=curve[i][0]){const [x0,c0]=curve[i-1],[x1,c1]=curve[i];return c0+(c1-c0)*(x-x0)/(x1-x0);}return curve.at(-1)[1];};
function fitCurve(list,scaled){const edges=[0,600,1200,2400,3600,Infinity];return KNOTS.map((k,i)=>{let a=0,m=0;for(const s of list){const x=predict(s,scaled?sc(s):1,0)-s.t0;if(x>=edges[i]&&x<edges[i+1]){a+=s.actual-s.t0;m+=x;}}return [k,m>0?Math.round((a+300)/(m+300)*1000)/1000:1];});}
const variants={
  default:{scale:false,drift:0,curve:null},
  routeScaleDrift:{scale:true,drift:0,curve:null},
  horizonCurve:{scale:false,drift:0,curve:fitCurve(train,false)},
  routeScaleCurve:{scale:true,drift:0,curve:fitCurve(train,true)},
};
for(const drift of [-0.2,-0.1,-0.05,0.05,0.1,0.2]){const m=mae(train.map(s=>predict(s,sc(s),drift)-s.actual));if(m<mae(train.map(s=>predict(s,sc(s),variants.routeScaleDrift.drift)-s.actual)))variants.routeScaleDrift.drift=drift;}
const run=(v,s)=>{const x=predict(s,v.scale?sc(s):1,v.drift)-s.t0;return s.t0+x*interp(v.curve,x)-s.actual;};
const scores=Object.fromEntries(Object.entries(variants).map(([k,v])=>[k,{trainMae:Math.round(mae(train.map(s=>run(v,s)))),testMae:Math.round(mae(test.map(s=>run(v,s))))}]));
const chosen=Object.entries(scores).sort((a,b)=>a[1].trainMae-b[1].trainMae)[0][0],best=variants[chosen];
const bands=[[0,600],[600,1200],[1200,2400],[2400,3600],[3600,6000]];
function table(list){return bands.map(([a,b])=>{const l=list.filter(s=>s.lead>=a&&s.lead<b),d=l.map(s=>run(variants.default,s)),f=l.map(s=>run(best,s));return {minutes:a/60+'-'+b/60,n:l.length,defaultMae:Math.round(mae(d)),defaultBias:Math.round(bias(d)),fittedMae:Math.round(mae(f)),fittedBias:Math.round(bias(f))};});}
const report={generatedAt:new Date().toISOString(),method:'archived-passage backtest (position = actual passage at A, pattern from earlier same-day-type date)',split,trainDates:[...new Set(train.map(s=>s.date))],testDates:[...new Set(test.map(s=>s.date))],trainSamples:train.length,testSamples:test.length,variants:scores,chosen,lateDrift:best.drift,horizonCurve:best.curve,routes:Object.keys(routeScale).length,
  test:{weekday:table(test.filter(s=>s.dt==='weekday')),saturday:table(test.filter(s=>s.dt==='saturday')),sunday:table(test.filter(s=>s.dt==='sunday'))}};
console.log(JSON.stringify(report,null,1));
fs.writeFileSync(path.join(__dirname,'backtest-report.json'),JSON.stringify({...report,routeScale},null,1));
if(process.argv.includes('--write')){
  // Merge into calibration.json: archived passages give far more routes/days than the live log.
  const p=path.join(__dirname,'calibration.json');let cal={};try{cal=JSON.parse(fs.readFileSync(p,'utf8'));}catch{}
  // Live-log fits stay authoritative; archived passages only fill routes the live log has not seen.
  // routing.cjs has no horizon curve, so only route scales are merged.
  if(best.curve){console.log('chosen variant needs a horizon curve routing.cjs does not apply; not writing');process.exit(0);}
  const live=cal.params?.routeScale||{},added=Object.keys(routeScale).filter(r=>!(r in live));
  cal.params={...(cal.params||{}),routeScale:{...routeScale,...live}};cal.backtest={generatedAt:report.generatedAt,split,trainSamples:train.length,routesFilled:added.length};
  console.log('routes filled from backtest:',added.length);
  fs.writeFileSync(p,JSON.stringify(cal,null,1));console.log('calibration.json updated:',chosen);
}
