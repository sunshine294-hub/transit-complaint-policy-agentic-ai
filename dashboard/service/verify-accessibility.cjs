'use strict';
// reachableFrom 경량 계산(lean)이 replay() 전체 계산과 60분 안 정류장 도착시각에서 같은지 확인.
const path=require('node:path'),assert=require('node:assert/strict');const {DatabaseSync}=require('node:sqlite');const {createRouting}=require('./routing.cjs');
const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true}),r=createRouting(db);
const origins=[[37.2079605,126.8167624],[37.1163958,126.9109266],[37.2840125,126.8188712],[37.13,126.92],[37.06109687,126.55799312]];
let stops=0,t={lean:0,full:0};
for(const [lat,lon] of origins)for(const [at,speed] of [['2026-12-02T08:00:00+09:00',1.2],['2026-12-06T14:00:00+09:00',0.8]]){
  const body={origin:{lat,lon},departureAt:at,walkSpeedMps:speed,walkMinutes:15,maxTransfers:2};
  let s=Date.now();const a=r.reachableFrom(body,{maxMinutes:60});t.lean+=Date.now()-s;
  s=Date.now();const b=r.reachableFrom(body,{lean:false});t.full+=Date.now()-s;
  const pick=x=>new Map(x.reachableStops.filter(q=>q.totalMinutes<=60).map(q=>[q.stop_id,q.arrivalSeconds]));
  const A=pick(a),B=pick(b);
  assert.deepEqual([...A].sort(),[...B].sort(),'lean == full for '+lat+','+lon+' '+at+' '+speed);
  stops+=A.size;
}
console.log('PASS: lean reachableFrom matches replay() within 60 min ('+stops+' stop arrivals, 10 cases); ms lean',t.lean,'full',t.full);
