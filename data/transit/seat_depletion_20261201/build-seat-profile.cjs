'use strict';
// 수집한 잔여석(raw/seats-*.ndjson)으로 정류장·시간대별 순승차 λ 프로파일을 만든다.
//   node data/transit/seat_depletion_20261201/build-seat-profile.cjs
const fs=require('node:fs'),path=require('node:path');
const {buildProfile}=require('../../../dashboard/service/seat-probability.cjs');
const profile=buildProfile(path.join(__dirname,'raw'));
const routes=JSON.parse(fs.readFileSync(path.join(__dirname,'routes.json'),'utf8')).routes;
profile.routeNames=Object.fromEntries(routes.map(r=>[r.route_id,r.name]));
fs.writeFileSync(path.join(__dirname,'seat_profile.json'),JSON.stringify(profile));
const summary=Object.entries(profile.routes).map(([id,cells])=>({route:profile.routeNames[id]||id,cells:cells.length,lambdaCells:cells.filter(c=>c.passes>=profile.minPasses).length,fullObserved:cells.reduce((s,c)=>s+c.full,0)}));
console.log(JSON.stringify({observedFrom:profile.observedFrom,observedTo:profile.observedTo,snapshots:profile.snapshots,pairs:profile.pairs,summary},null,1));
