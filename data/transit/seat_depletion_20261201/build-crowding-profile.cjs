'use strict';
// 일반형(13) 수집 기록(raw_local/seats-*.ndjson)으로 혼잡도 기반 좌석 여유 프로파일을 만든다.
//   node data/transit/seat_depletion_20261201/build-crowding-profile.cjs
const fs=require('node:fs'),path=require('node:path');
const {buildCrowdingProfile}=require('../../../dashboard/service/seat-probability.cjs');
const profile=buildCrowdingProfile(path.join(__dirname,'raw_local'));
const routes=JSON.parse(fs.readFileSync(path.join(__dirname,'routes_local.json'),'utf8')).routes;
profile.routeNames=Object.fromEntries(routes.map(r=>[r.route_id,r.name]));
fs.writeFileSync(path.join(__dirname,'crowding_profile.json'),JSON.stringify(profile));
const summary=Object.entries(profile.routes).map(([id,cells])=>({route:profile.routeNames[id]||id,cells:Object.keys(cells).length,observedPairs:Object.entries(cells).filter(([k])=>k[0]==='R').reduce((s,[,c])=>s+c.n,0)})).sort((a,b)=>b.observedPairs-a.observedPairs);
console.log(JSON.stringify({observedFrom:profile.observedFrom,observedTo:profile.observedTo,observations:profile.observations,pairs:profile.pairs,routes:summary.length,top:summary.slice(0,8)},null,1));
