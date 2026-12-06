'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const m=require('./seat-probability.cjs');
// Poisson CDF against closed form and stability for large lambda
assert.ok(Math.abs(m.poissonCdf(0,2)-Math.exp(-2))<1e-12);
assert.ok(Math.abs(m.poissonCdf(2,2)-Math.exp(-2)*(1+2+2))<1e-12);
assert.equal(m.poissonCdf(-1,3),0);assert.equal(m.poissonCdf(5,0),1);
const big=m.poissonCdf(800,800);assert.ok(big>.49&&big<.52,'normal approx near 0.5: '+big);
// synthetic weekday 07h: one bus loses 2 seats per stop from seq 10 to 14, observed four times
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'seat-'));fs.mkdirSync(path.join(dir,'raw'));
const base=Date.parse('2026-12-02T07:00:00+09:00');const lines=[];
for(let bus=0;bus<4;bus++)for(let k=0;k<5;k++)lines.push(JSON.stringify({at:base+bus*600000+k*60000,route_id:'R',error:null,rows:[{veh:'v'+bus,seq:10+k,seats:40-2*k}]}));
lines.push(JSON.stringify({at:base,route_id:'R',error:'network_x',rows:[]}));
fs.writeFileSync(path.join(dir,'raw','seats-2026120207.ndjson'),lines.join('\n')+'\n');
const p=m.buildProfile(path.join(dir,'raw'));
const c12=p.routes.R.find(c=>c.seq===12&&c.dayType==='weekday'&&c.hour===7);
assert.equal(c12.passes,4);assert.equal(c12.lambda,2);
// bus 3 stops before seq 14 (at seq 11) with 3 seats: Lambda = 2+2+0.5*2 = 5 -> P(N<=2)
const r=m.seatProbability(p,{routeId:'R',targetSeq:14,stopsAway:3,seats:3,at:base+5*60000});
assert.equal(r.status,'ready');assert.ok(Math.abs(r.lambda-5)<1e-9);
assert.ok(Math.abs(r.probability-m.poissonCdf(2,5))<1e-12);
assert.equal(m.seatProbability(p,{routeId:'R',targetSeq:14,stopsAway:3,seats:0,at:base}).probability,0);
assert.equal(m.seatProbability(p,{routeId:'R',targetSeq:30,stopsAway:2,seats:5,at:base}).status,'insufficient_profile');
assert.equal(m.seatProbability(p,{routeId:'X',targetSeq:14,stopsAway:2,seats:5,at:base}).status,'insufficient_profile');
// Saturday at the same hour has no profile
assert.equal(m.seatProbability(p,{routeId:'R',targetSeq:14,stopsAway:2,seats:5,at:Date.parse('2026-12-05T07:05:00+09:00')}).status,'insufficient_profile');
console.log('PASS: Poisson CDF, net-boarding profile from same-vehicle seat drops, seat probability and insufficient-profile handling');
