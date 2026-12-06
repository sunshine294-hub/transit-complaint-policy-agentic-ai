'use strict';
// 혼잡도 기반 좌석 여유 확률 단위 검사: node dashboard/service/verify-crowding-seat.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert');
const m=require('./seat-probability.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crowd-'));const base=Date.parse('2026-12-02T08:00:00+09:00');const lines=[];
// 차량 8대: 순번 1에서 혼잡도 2로 출발, 4대는 순번 9에서 1(여유)로, 4대는 3(혼잡)으로 관측
for(let v=0;v<8;v++){lines.push(JSON.stringify({at:base+v*60000,route_id:'R1',rows:[{veh:'v'+v,seq:1,crowded:2}]}));lines.push(JSON.stringify({at:base+v*60000+600000,route_id:'R1',rows:[{veh:'v'+v,seq:9,crowded:v<4?1:3}]}));}
fs.writeFileSync(path.join(dir,'seats-2026120208.ndjson'),lines.join('\n'));
const p=m.buildCrowdingProfile(dir);
const r=m.crowdingSeatProbability(p,{routeId:'R1',targetSeq:10,stopsAway:9,crowding:2,at:base+600000});
assert.equal(r.status,'ready');assert.equal(r.observed,8);assert.equal(r.seatedLike,4);assert.ok(Math.abs(r.probability-0.5)<1e-9,r.probability);
assert.equal(m.crowdingSeatProbability(p,{routeId:'R1',targetSeq:10,stopsAway:9,crowding:null}).status,'no_crowding');
assert.equal(m.crowdingSeatProbability(p,{routeId:'R1',targetSeq:10,stopsAway:9,crowding:4,at:base}).status,'insufficient_profile');
// 기존 광역 포아송 경로가 그대로인지
assert.ok(Math.abs(m.poissonCdf(2,1)-0.9196986)<1e-6);
// 포아송 탑승 인원 예측
const table={routes:{R2:{1:{lambda:.5},2:{lambda:1},3:{lambda:2,name:'내정류장'},4:{lambda:null,reason:'outside_manse'}}}};
const f=m.boardingForecast(table,{routeId:'R2',targetSeq:3,stopsAway:2});
assert.equal(f.status,'ready');assert.equal(f.stop.lambda,2);assert.deepEqual(f.stop.range90,[0,5]);assert.equal(f.ahead.lambda,1.5);assert.equal(f.ahead.missingStops,0);
assert.equal(m.boardingForecast(table,{routeId:'R2',targetSeq:4,stopsAway:1}).status,'no_stop_lambda');
assert.equal(m.poissonQuantile(.5,0),0);
console.log('verify-crowding-seat PASS',JSON.stringify(r));
