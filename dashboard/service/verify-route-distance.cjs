'use strict';
// 노선 형상 거리(route-distance.cjs)를 경기 BMS 정산거리와 대조한다. 정류장 순서가 BMS와 현재에서 똑같은 5·15·30정류장 구간만 비교.
// 기준: 중앙 절대오차 1% 이하, 5km 요금 구간 불일치 2% 이하. 결과는 data/transit/gg_bms_20261202/route_distance_validation.json
// 실행(프로젝트 루트에서): node --no-warnings dashboard/service/verify-route-distance.cjs
const assert=require('node:assert/strict');

const fs=require('fs');const {DatabaseSync}=require('node:sqlite');const path=require('node:path');const root=path.resolve(__dirname,'..','..');
const db=new DatabaseSync(root+'/dashboard/service/transit.sqlite',{readOnly:true});
const stops=new Map(db.prepare('select stop_id,lat,lon from stops').all().map(s=>[s.stop_id,s]));
const rs=new Map();for(const r of db.prepare('select route_id,stop_sequence,stop_id from route_stops order by route_id,stop_sequence').all()){if(!rs.has(r.route_id))rs.set(r.route_id,[]);rs.get(r.route_id).push(r);}
const rd=require(root+'/dashboard/service/route-distance.cjs').loadRouteDistance({routeStops:rs,stopById:stops});
const fd=JSON.parse(fs.readFileSync(root+'/data/transit/gg_bms_20261202/fare_distance.json','utf8'));
const res={};for(const L of [5,15,30]){const errs=[],ib=[];let step=0,n=0;
for(const [rid,r] of Object.entries(fd.routes)){const cur=(rs.get(rid)||[]).map(s=>String(s.stop_id));if(!cur.length)continue;
 for(let i=0;i+L<cur.length;i+=3){const want=cur.slice(i,i+L+1);let p=-1;for(let q=0;q+want.length<=r.stopIds.length;q++){if(want.every((s,k)=>r.stopIds[q+k]===s)){p=q;break;}}if(p<0)continue;
  let bms=0;for(let k=p+1;k<=p+L;k++)bms+=r.decidedDistanceM[k];if(bms<=0)continue;const d=rd.legKm(rid,i,i+L);if(!d)continue;n++;
  const e=Math.abs(d.km*1000/bms-1)*100;errs.push(e);if(d.basis!=='route_shape')ib.push(e);
  const st=km=>Math.max(0,Math.ceil((km-10)/5));if(st(d.km)!==st(bms/1000))step++;}}
errs.sort((a,b)=>a-b);ib.sort((a,b)=>a-b);res['L'+L]={n,medianAbsErrPct:+errs[Math.floor(errs.length/2)].toFixed(2),p90AbsErrPct:+errs[Math.floor(errs.length*.9)].toFixed(2),fareStepDiff:step,interpolatedLegs:ib.length,interpolatedMedianErrPct:ib.length?+ib[Math.floor(ib.length/2)].toFixed(2):null};}
fs.writeFileSync(root+'/data/transit/gg_bms_20261202/route_distance_validation.json',JSON.stringify({generatedAt:new Date().toISOString(),method:'route_shape (dashboard/service/route-distance.cjs)',reference:'경기 BMS 정산거리 DCSN_DSTN',...res},null,1));
for(const [k,r] of Object.entries(res)){assert.ok(r.n>100,k+' sample');assert.ok(r.medianAbsErrPct<=1,k+' median error');assert.ok(r.fareStepDiff<=Math.ceil(r.n*0.02),k+' fare step');}
console.log('PASS: route-shape distance vs BMS fare distance',JSON.stringify(res));