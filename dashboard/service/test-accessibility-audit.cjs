'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const audit=require('./audit-accessibility-sensitivity.cjs'),model=require('./build-accessibility.cjs');
const temporary=fn=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'accessibility-audit-'));try{fn(dir);}finally{fs.rmSync(dir,{recursive:true,force:true});}};
test('new category counts and nearest-time nulls use the full current layout',()=>{
  const categories=[...model.CATEGORIES,{id:'new_schedule_category'}],C=categories.length;
  const run=value=>Array.from({length:3*C},(_,i)=>i<2*C?(i%C===C-1?value:0):null);
  const runs=[-20,-10,0,10,20].map(offset=>({offset,values:run(offset%20===0?1:3)}));
  const result=audit.summarizeRuns(runs,categories);
  assert.equal(result.dimensions.length,2*C);assert.equal(result.dimensions[C-1].category,'new_schedule_category');
  assert.equal(result.coarseMedian[C-1],1);assert.equal(result.denseMedian[C-1],1);
  const deltas=audit.countDeltas(run(3),run(1),categories);assert.equal(deltas.length,2*C);assert.equal(deltas[2*C-1],2);
  assert.equal(result.denseMedian[3*C-1],null);
});
test('unknown counts remain unknown and non-finite numbers abort',()=>{
  const C=model.CATEGORIES.length,values=()=>Array.from({length:3*C},(_,i)=>i<2*C?0:null);
  const runs=[-20,0,20].map(offset=>({offset,values:values()}));runs.forEach(r=>r.values[0]=null);
  const result=audit.summarizeRuns(runs);assert.equal(result.coarseMedian[0],null);assert.equal(result.dimensions[0].denseMinusCoarse,null);
  assert.equal(result.dimensions[0].min,null);assert.equal(result.dimensions[0].reachableDepartureShare,null);assert.equal(result.unknownDimensions,1);
  for(const invalid of [NaN,Infinity,undefined,-1]){const copy=runs.map(r=>({...r,values:[...r.values]}));copy[0].values[1]=invalid;assert.throws(()=>audit.summarizeRuns(copy),/Invalid or non-finite/);}
  assert.throws(()=>audit.summarizeRuns(runs.slice(1)),/Missing or duplicate/);
  assert.throws(()=>audit.aggregateAuditRuns([values().slice(1)]),/layout mismatch/);
});
test('preserved six-grid cohort never reranks and rejects loss or duplication',()=>{
  const current=Array.from({length:6},(_,i)=>({id:'g'+i,lat:37+i/1000,lon:127,population:10+i}));
  const before={results:[...current].reverse().map(p=>({origin:{id:p.id,selectionReason:'original'}}))};
  const cohort=audit.preservedOrigins(before,current,6);assert.deepEqual(cohort.map(p=>p.id),['g5','g4','g3','g2','g1','g0']);assert.ok(cohort.every(p=>p.preservedCohort));
  assert.throws(()=>audit.preservedOrigins(before,current.slice(1),6),/unavailable/);
  assert.throws(()=>audit.preservedOrigins(before,current,7),/preserved pre-fix/);
  const duplicate={results:before.results.map((r,i)=>i===1?before.results[0]:r)};assert.throws(()=>audit.preservedOrigins(duplicate,current,6),/Duplicate/);
});
test('facility audit separates raw tags from schedules actually linked to evaluator',()=>{
  const facilities=[{id:'a',name:'Known',category:'hospital',lat:37,lon:127},{id:'b',name:'Unknown',category:'hospital',lat:37.01,lon:127,sourceTags:{opening_hours:'unknown'}},{id:'c',name:'Invalid',category:'hospital',lat:37.02,lon:127}];
  const schedule={days:{1:[540,1080],7:null}},unknown={days:{1:null}},invalid={days:{1:[900,500]}};
  const evaluatedFacilities=facilities.map((f,i)=>({...f,hours:[schedule,unknown,invalid][i].days,hoursRecord:[schedule,unknown,invalid][i]}));
  const result=audit.auditFacilities(facilities,{evaluatedFacilities,hoursSources:[{source:'fixture.json',document:{facilities:{a:schedule,b:unknown,c:invalid,orphan:schedule}}}]});
  assert.equal(result.recordsWithOperatingHours,1);assert.equal(result.recordsWithLinkedOperatingHours,1);assert.equal(result.recordsWithLinkedHoursRecord,3);
  assert.deepEqual(result.hoursCoverageByCategory.hospital,{total:3,linkedWithKnownOpenDay:1,withoutKnownOpenDay:2});
  assert.ok(Object.hasOwn(result.byCategory,'hospital_open'));
  assert.deepEqual(result.hoursSourceRecords[0],{source:'fixture.json',totalRecords:4,linkedEvaluatedRecords:3,linkedWithKnownOpenDay:1});
});
test('default and wider windows keep baseline departures and distinct output targets',()=>{
  const defaults=audit.options([]);assert.equal(defaults.window,20);assert.equal(defaults.step,5);
  const extended=audit.options(['--window-minutes','60','--step-minutes','10','--output','tmp/extended-audit.json']);
  assert.equal(extended.window,60);assert.notEqual(extended.output,defaults.output);
  assert.throws(()=>audit.options(['--window-minutes','60']),/separate report path/);
  for(const value of ['19','21','Infinity','245'])assert.throws(()=>audit.options(['--window-minutes',value]),/window-minutes/);
  assert.throws(()=>audit.options(['--output']),/requires/);
});
test('changed, deleted and newly created inputs refuse report publication and preserve existing report',()=>temporary(dir=>{
  const input=path.join(dir,'hours.json'),optional=path.join(dir,'optional.json'),target=path.join(dir,'audit.json');
  fs.writeFileSync(input,'old');fs.writeFileSync(target,'previous report');const snapshot=audit.snapshotSources([input,optional]);
  fs.writeFileSync(input,'new');assert.throws(()=>audit.writeStableReport(target,{test:true},snapshot),/Inputs changed/);assert.equal(fs.readFileSync(target,'utf8'),'previous report');
  fs.writeFileSync(input,'old');fs.writeFileSync(optional,'new file');assert.throws(()=>audit.writeStableReport(target,{},snapshot),/Inputs changed/);
  fs.unlinkSync(optional);fs.unlinkSync(input);assert.throws(()=>audit.writeStableReport(target,{},snapshot),/Inputs changed/);
  fs.writeFileSync(input,'old');audit.writeStableReport(target,{accepted:true},snapshot);assert.deepEqual(JSON.parse(fs.readFileSync(target,'utf8')),{accepted:true});
  assert.throws(()=>audit.writeStableReport(input,{},snapshot),/must not replace/);
}));
