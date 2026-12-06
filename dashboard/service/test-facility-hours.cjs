'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const H=require('./facility-hours.cjs'),M=require('./build-accessibility.cjs');
let passed=0;function test(name,fn){fn();passed++;console.log('PASS',name);}
const record={status:'verified_schedule',days:{1:[540,1320],2:[540,1320],3:[540,1320],4:[540,1320],5:[540,1320],6:[540,1080],7:[540,1080]},monthlyClosed:[{dow:1,weeks:[2,4]}],holidayPolicy:'closed'};
const at=(date,minutes)=>({date,minutes,dow:new Date(date+'T00:00:00Z').getUTCDay()||7});
test('unknown schedule and explicit closure remain different states',()=>{
  assert.equal(H.openStatus(null,at('2026-12-02',600),0),'unknown');
  assert.equal(H.openStatus({...record,days:{3:null}},at('2026-12-02',600),0),'unknown');
  assert.equal(H.openStatus({...record,days:{3:[]}},at('2026-12-02',600),0),'closed');
  assert.equal(H.openStatus(record,at('2026-12-02',600),Infinity),'unknown');
});
test('arrival rather than departure determines opening and closing boundaries',()=>{
  assert.equal(H.openStatus(record,at('2026-12-02',530),10),'open');
  assert.equal(H.openStatus(record,at('2026-12-02',530),9),'closed');
  assert.equal(H.openStatus(record,at('2026-12-02',1310),10),'closed');
});
test('midnight arrival uses next date and monthly closure rule',()=>{
  assert.equal(H.openStatus(record,at('2026-12-13',1430),550),'closed');
  assert.equal(H.openStatus(record,at('2026-12-06',1430),550),'open');
  assert.deepEqual(H.arriveClock(at('2026-12-02',1430),20),{date:'2026-12-03',dow:4,dayOfMonth:3,minutes:10});
  assert.equal(H.openStatus(record,{dow:1,minutes:600},0),'unknown');
});
test('split intervals preserve lunch closure and end-exclusive semantics',()=>{
  const split={days:{3:[[600,720],[780,1080]]}};
  assert.equal(H.openStatus(split,at('2026-12-02',719),0),'open');
  assert.equal(H.openStatus(split,at('2026-12-02',720),0),'closed');
  assert.equal(H.openStatus(split,at('2026-12-02',780),0),'open');
  assert.throws(()=>H.openStatus({days:{3:[1080,540]}},at('2026-12-02',600),0),/Invalid/);
});
test('holiday evidence outside known scope stays unknown',()=>{
  const calendar=H.holidayCalendar();
  assert.equal(H.openStatus(record,at('2026-12-25',600),0,{calendar}),'closed');
  assert.equal(H.openStatus(record,at('2027-02-02',600),0,{calendar}),'unknown');
  assert.equal(H.openStatus({...record,holidayPolicy:'unknown'},at('2026-12-25',600),0,{calendar}),'unknown');
  assert.equal(H.openStatus({days:{5:[540,1080],8:[600,720]}},at('2026-12-25',630),0,{calendar}),'open');
});
test('exact published closure overrides weekly hours',()=>{
  assert.equal(H.openStatus({...record,closedDates:['2026-12-02']},at('2026-12-02',600),0),'closed');
});
test('malformed source is rejected rather than silently treating all as closed',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'manse-facility-hours-'));
  try{const file=path.join(temp,'hours.json');fs.writeFileSync(file,'bad-json');assert.throws(()=>H.loadHours([file]));assert.deepEqual(H.loadHours([path.join(temp,'missing')]),{});}finally{fs.rmSync(temp,{recursive:true,force:true});}
});
test('official schedules link exactly12 facilities and keep identity conflicts unresolved',()=>{
  const data=require('../../data/destinations/public_hours_20261202/facility_hours.json'),hours=H.loadHours(),fac=require('../../vulnerability_map/output/facilities.json').facilities;
  assert.equal(Object.keys(data.facilities).length,12);assert.equal(data.unresolved['osm-node-368657315'].status,'identity_location_conflict');
  assert.equal(data.unresolved['osm-way-1058244826'].status,'identity_location_conflict');assert.equal(hours['osm-node-368657315'],undefined);
  const c=H.coverage(fac,hours);assert.deepEqual(c.byCategory.public_service,{total:11,scheduleLinked:9,scheduleUnknown:2});assert.deepEqual(c.byCategory.library,{total:5,scheduleLinked:3,scheduleUnknown:2});
  assert.equal(c.byCategory.hospital.scheduleLinked,263);assert.equal(c.byCategory.welfare.scheduleUnknown,6);
  for(const r of Object.values(data.facilities)){const raw=path.resolve(__dirname,'../../data/destinations/public_hours_20261202',r.sourceArchive);assert.equal(crypto.createHash('sha256').update(fs.readFileSync(raw)).digest('hex'),r.sourceSha256);}
});
test('new open-only categories append to existing layout and include eligible schedules only',()=>{
  assert.equal(M.CATEGORIES[6].id,'hospital_open');assert.equal(M.CATEGORIES[7].id,'public_service_open');assert.equal(M.CATEGORIES[8].id,'library_open');
  const f=M.facilities();assert.equal(f.filter(f=>f.cats.includes(7)).length,9);assert.equal(f.filter(f=>f.cats.includes(8)).length,3);assert.equal(M.CATEGORIES.length,9);
});
test('Samgoe written inventory notice closes general materials on December15-16 despite calendar omission',()=>{
  const r=H.loadHours()['osm-node-368657302'];
  assert.deepEqual(r.temporaryClosureEvidence[0].dates,['2026-12-14','2026-12-15','2026-12-16']);
  for(const date of ['2026-12-14','2026-12-15','2026-12-16'])assert.equal(H.openStatus(r,at(date,600),0),'closed');
  assert.equal(H.openStatus(r,at('2026-12-17',600),0),'open');
  assert.equal(H.openStatus(r,at('2026-12-02',600),0),'open');
  assert.equal(H.openStatus(r,at('2026-12-06',600),0),'open');
  const raw=path.resolve(__dirname,'../../data/destinations/public_hours_20261202',r.temporaryClosureEvidence[0].sourceArchive);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(raw)).digest('hex'),r.temporaryClosureEvidence[0].sourceSha256);
});
test('shared route evaluator counts a library only when open at arrival',()=>{
  const ci=M.CATEGORIES.findIndex(c=>c.id==='library_open');
  const f=[{id:'fixture',lat:37,lon:127,cats:[ci],hours:record.days,hoursRecord:record}];
  const r={walkNetwork:()=>({attributes:true,times:()=>new Map([[0,{seconds:1200,method:'network'}]])}),_nearby:()=>[],reachableFrom:()=>({status:'ok',mode:'regular_pattern',reachableStops:[],nearbyStops:[]})};
  const run=date=>{const sc={departureAt:date,speed:1.2};return M.createPointEvaluator(r,f,[sc])({lat:37,lon:127},sc,0);};
  assert.equal(run('2026-12-02T08:40:00+09:00')[ci],1);assert.equal(run('2026-12-14T09:40:00+09:00')[ci],0);
});
console.log('PASS:',passed,'facility-hours tests');
