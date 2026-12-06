'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const model=require('./build-accessibility.cjs'),audit=require('./audit-accessibility-sensitivity.cjs');
let passed=0;function test(name,f){f();passed++;console.log('PASS',name);}
test('shared evaluator respects route plus egress budget and retains zero/unknown categories',()=>{
  const fac=[{id:'a',cats:[0],lat:37,lon:127},{id:'b',cats:[1],lat:37,lon:127},{id:'c',cats:[0,1],lat:37,lon:127}];
  let directCalls=0;const r={walkNetwork:()=>({attributes:true,times:()=>{directCalls++;return new Map([[0,{seconds:900,method:'straight_line'}]]);}}),
    _nearby:f=>f.id==='b'?[{stop_id:'b',walkMinutes:10}]:f.id==='c'?[{stop_id:'c',walkMinutes:5}]:[],
    reachableFrom:()=>({status:'ok',mode:'regular_pattern',nearbyStops:[{walkMethod:'network_offroad'}],reachableStops:[{stop_id:'b',totalMinutes:51},{stop_id:'c',totalMinutes:55}]})};
  const sc={departureAt:'2026-12-02T14:00:00+09:00',speed:1.2},evaluate=model.createPointEvaluator(r,fac,[sc]);
  const result=evaluate({lat:37,lon:127},sc,0);evaluate({lat:37,lon:127},sc,5);
  const C=model.CATEGORIES.length;assert.equal(result.length,3*C);assert.deepEqual(result.slice(0,2),[1,0]);assert.deepEqual(result.slice(C,C+2),[2,1]);
  assert.equal(result[2*C],15);assert.equal(result[2*C+1],60);assert.equal(result[2*C+2],null);assert.equal(directCalls,1);
  assert.equal(evaluate.stats.directCandidates.straight_line,1);assert.equal(evaluate.stats.originAccessCandidates.network_offroad,2);
});
test('missing or unaligned walking attributes stop calculation instead of silently changing methods',()=>{
  assert.throws(()=>model.createPointEvaluator({walkNetwork:()=>null},[]),/inputs unavailable/);
  assert.throws(()=>model.createPointEvaluator({walkNetwork:()=>({attributes:false,times:()=>new Map()})},[]),/inputs unavailable/);
});
test('unknown service is rejected and a valid empty regular service remains a measured zero',()=>{
  let result={status:'unknown',mode:'current_service_unknown',nearbyStops:[],reachableStops:[]};
  const r={walkNetwork:()=>({attributes:true,times:()=>new Map()}),_nearby:()=>[],reachableFrom:()=>result};
  const sc={id:'fixture',departureAt:'2026-12-02T14:00:00+09:00',speed:1.2},evaluate=model.createPointEvaluator(r,[],[sc]);
  assert.throws(()=>evaluate({lat:37,lon:127},sc,0),/not a zero-facility observation/);
  result={status:'ok',mode:'pattern_estimate',nearbyStops:[],reachableStops:[]};
  assert.throws(()=>evaluate({lat:37,lon:127},sc,0),/service inputs unavailable/);
  result={status:'ok',mode:'regular_pattern',nearbyStops:[],reachableStops:[]};
  const C2=2*model.CATEGORIES.length;assert.deepEqual(evaluate({lat:37,lon:127},sc,0).slice(0,C2),Array(C2).fill(0));
});
test('coarse versus dense exposes phase effects without claiming district accuracy',()=>{
  const offsets=[-20,-15,-10,-5,0,5,10,15,20];
  const C=model.CATEGORIES.length;const runs=offsets.map(offset=>({offset,values:Array.from({length:3*C},(_,i)=>i<2*C?([-20,0,20].includes(offset)?0:2):null)}));
  const summary=audit.summarizeRuns(runs);
  assert.equal(summary.coarseMedian[0],0);assert.equal(summary.denseMedian[0],2);
  assert.equal(summary.changedDimensions,2*C);assert.equal(summary.dimensions[0].max,2);
  assert.equal(summary.dimensions[0].reachableDepartureShare,6/9);
});
test('unreached nearest times keep majority-null semantics',()=>{
  const C=model.CATEGORIES.length,run=n=>Array.from({length:3*C},(_,i)=>i<2*C?0:n);
  assert.equal(model.aggregateRuns([run(null),run(12),run(null)])[2*C],null);
  assert.equal(model.aggregateRuns([run(10),run(12),run(null)])[2*C],10);
});
test('selection is deterministic and contains distinct positive population grids',()=>{
  const points=Array.from({length:12},(_,i)=>({id:'p'+i,lat:37+i/100,lon:127+i/200,population:i+1}));
  const L=3*model.CATEGORIES.length,baseline={cells:Object.fromEntries(points.map(p=>[p.id,{wd14:Array(L).fill(0),wd14s:Array(L).fill(0)}]))};
  const a=audit.selectOrigins(points,baseline,6),b=audit.selectOrigins([...points].reverse(),baseline,6);
  assert.deepEqual(a,b);assert.equal(new Set(a.map(p=>p.id)).size,6);assert.equal(a[0].id,'p11');
});
test('facility audit distinguishes candidate duplicate from verified entrance and opening hours',()=>{
  const a={id:'a',name:'Clinic',category:'hospital',lat:37,lon:127},b={...a,id:'b',lon:127.0001,sourceTags:{opening_hours:'Mo-Fr 09:00-18:00'}};
  const out=audit.auditFacilities([a,b]);assert.equal(out.nearbySameNameCandidates.length,1);
  assert.equal(out.recordsWithOperatingHours,1);assert.equal(out.recordsWithVerifiedEntranceCoordinates,0);
  assert.equal(out.duplicateIds.length,0);
});
test('100m point comes from archived detail and stays explicitly a support-cell centre',()=>{
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'accessibility-sensitivity-'));
  try{
    const output=path.join(temporary,'output'),detail=path.join(output,'walk_details');fs.mkdirSync(detail,{recursive:true});
    fs.writeFileSync(path.join(detail,'example.json'),JSON.stringify({samples:[{id:'support',kind:'100m',lat:37.001,lon:127.001}]}));
    const result=audit.populationSupport({id:'grid',lat:37,lon:127},{grids:{grid:{detail_url:'output/walk_details/example.json',samples:[]}}},{outDir:output});
    assert.equal(result.status,'available');assert.equal(result.point.id,'support');assert.match(result.meaning,/not an observed home/);
    assert.equal(audit.populationSupport({id:'missing'},{}).status,'unavailable');
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
});
test('audit options reject undersized samples and unsupported intervals',()=>{
  const options=audit.options([]);assert.equal(options.count,6);assert.equal(options.step,5);assert.equal(options.window,20);assert.match(options.output,/accessibility_sensitivity\.json$/);assert.throws(()=>audit.options(['--sample-count','1']));
  assert.throws(()=>audit.options(['--step-minutes','1']));
});
test('open-hours category counts only facilities open at arrival time',()=>{
  const ci=model.CATEGORIES.findIndex(c=>c.openOnly);assert.ok(ci>=0);
  const wed={1:[540,1080],2:[540,1080],3:[540,1080],4:[540,1080],5:[540,1080],6:[540,780],7:null,8:null};
  assert.deepEqual(model.localClock('2026-12-02T08:00:00+09:00'),{dow:3,minutes:480});assert.equal(model.localClock('2026-12-06T14:00:00+09:00').dow,7);
  assert.equal(model.openAt(wed,{dow:3,minutes:480},30),false,'08:30 before opening');assert.equal(model.openAt(wed,{dow:3,minutes:480},60),true,'09:00 opening');
  assert.equal(model.openAt(wed,{dow:3,minutes:1050},30),false,'18:00 closed');assert.equal(model.openAt(wed,{dow:7,minutes:840},20),false,'Sunday closed');
  assert.equal(model.openAt(null,{dow:3,minutes:600},10),false,'unknown hours not counted');
  const fac=[{id:'open',cats:[ci],hours:wed,lat:37,lon:127},{id:'sun',cats:[ci],hours:{...wed,7:[600,1200]},lat:37,lon:127}];
  const r={walkNetwork:()=>({attributes:true,times:()=>new Map([[0,{seconds:600,method:'network'}],[1,{seconds:600,method:'network'}]])}),_nearby:()=>[],reachableFrom:()=>({status:'ok',mode:'regular_pattern',nearbyStops:[],reachableStops:[]})};
  const C=model.CATEGORIES.length,mk=at=>{const sc={departureAt:at,speed:1.2};return model.createPointEvaluator(r,fac,[sc])({lat:37,lon:127},sc,0);};
  assert.equal(mk('2026-12-02T14:00:00+09:00')[ci],2);assert.equal(mk('2026-12-06T14:00:00+09:00')[ci],1);assert.equal(mk('2026-12-02T07:00:00+09:00')[C+ci],0);
});
console.log('PASS:',passed,'accessibility sensitivity tests');
