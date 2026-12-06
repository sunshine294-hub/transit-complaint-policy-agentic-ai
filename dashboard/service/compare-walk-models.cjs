'use strict';
// 보행망(경사·횡단 포함) vs 직선거리: 만세구 격자 대표점에서 가장 가까운 승차 정류장까지 보행시간 비교.
const fs=require('node:fs'),path=require('node:path');const {DatabaseSync}=require('node:sqlite');const {createRouting}=require('./routing.cjs');
const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
const net=createRouting(db),line=createRouting(db,{walkNetwork:false});
const cells=JSON.parse(fs.readFileSync(path.join(__dirname,'..','..','vulnerability_map','output','cells.geojson'),'utf8')).features;
const pts=cells.filter((_,i)=>i%Math.max(1,Math.floor(cells.length/300))===0).map(f=>{let c=f.geometry.coordinates;while(Array.isArray(c[0][0]))c=c[0];const xs=c.map(p=>p[0]),ys=c.map(p=>p[1]);return {lon:xs.reduce((a,b)=>a+b)/xs.length,lat:ys.reduce((a,b)=>a+b)/ys.length};});
const out={points:pts.length,both:0,networkOnlyMissing:0,straightOnlyMissing:0,ratio:[],deltaMin:[],method:{}};
for(const speed of [1.2,0.8]){
  const r={both:0,lostByNetwork:0,ratio:[],delta:[],method:{}};
  for(const p of pts){
    const nb=net.calibrationModel?null:null;
    const a=netNearby(net,p,speed),b=netNearby(line,p,speed);
    if(a&&b){r.both++;r.ratio.push(a.walkMinutes/Math.max(b.walkMinutes,0.1));r.delta.push(a.walkMinutes-b.walkMinutes);r.method[a.walkMethod]=(r.method[a.walkMethod]||0)+1;}
    else if(b&&!a)r.lostByNetwork++;
  }
  const q=(v,p)=>{const s=[...v].sort((x,y)=>x-y);return s.length?+s[Math.floor((s.length-1)*p)].toFixed(2):null;};
  out['speed_'+speed]={pairs:r.both,nearestStopBeyond15minByNetwork:r.lostByNetwork,networkToStraightRatio:{p50:q(r.ratio,.5),p90:q(r.ratio,.9)},extraMinutes:{p50:q(r.delta,.5),p90:q(r.delta,.9),max:q(r.delta,1)},method:r.method};
}
function netNearby(r,p,speed){const res=r.search?null:null;return r._nearby?r._nearby(p,15,'board',speed)[0]:null;}
console.log(JSON.stringify(out,null,1));
