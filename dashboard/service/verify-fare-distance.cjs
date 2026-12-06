'use strict';
// BMS 확정거리 구간 판정: 정류장 순서가 같은 구간만 거리, 다르거나 역방향이면 null.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {loadFareDistance}=require('./fare-distance.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fare-distance-'));
try{
  const file=path.join(dir,'fd.json');
  fs.writeFileSync(file,JSON.stringify({routes:{r1:{stopIds:['a','b','c','d','e'],decidedDistanceM:[0,1000,2500,500,4000]}}}));
  const fd=loadFareDistance(file);
  assert.equal(fd.segmentKm('r1',['a','b','c','d','e'],0,2),3.5);
  assert.equal(fd.segmentKm('r1',['a','b','c','d','e'],1,4),7);
  assert.equal(fd.segmentKm('r1',['a','b','x','d','e'],0,3),null,'current stop changed inside the leg');
  assert.equal(fd.segmentKm('r1',['a','b','x','d','e'],3,4),4,'unchanged later segment still usable');
  assert.equal(fd.segmentKm('r1',['a','b','c'],2,1),null,'reverse/wrap not verified');
  assert.equal(fd.segmentKm('unknown',['a','b'],0,1),null);
  assert.equal(loadFareDistance(path.join(dir,'missing.json')),null);
  const real=loadFareDistance();assert.ok(real&&real.routes>0,'collected BMS fare distances load');
  console.log('PASS: fare distance segments (7 checks), routes loaded',real.routes);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
