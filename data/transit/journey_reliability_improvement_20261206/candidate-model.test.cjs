'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {estimate,CANDIDATES}=require('./candidate-model.cjs');
const {metrics,DESIGN}=require('./experiment.cjs');
const rows=[{serviceDate:'2026-11-02',verdict:'failure'},{serviceDate:'2026-11-03',verdict:'failure'},{serviceDate:'2026-11-04',verdict:'failure'}];
test('selected Jeffreys smoothing is explicit and never manufactures 0 or 1 from three dates',()=>{
 assert.equal(estimate({rows,queryDate:'2026-11-05'},'beta_0.5').probability,.125);
 assert.equal(estimate({rows:rows.map(r=>({...r,verdict:'success'})),queryDate:'2026-11-05'},'beta_0.5').probability,.875);
 assert.equal(estimate({rows,queryDate:'2026-11-05'},'beta_1').probability,.2);
});
test('query-day, future labels and other weekday types cannot leak into an exact estimate',()=>{
 const added=[...rows,{serviceDate:'2026-11-05',verdict:'success'},{serviceDate:'2026-11-06',verdict:'success'},{serviceDate:'2026-11-01',verdict:'success'}];
 assert.equal(estimate({rows:added,queryDate:'2026-11-05'},'beta_0.5').probability,.125);
 assert.equal(estimate({rows:added,queryDate:'2026-11-07'},'beta_0.5').probability,null);
});
test('unknown truth does not become failure and coverage is identical for all candidates',()=>{
 for(const c of CANDIDATES){assert.equal(estimate({rows:[...rows.slice(0,2),{serviceDate:'2026-11-04',verdict:'unknown'}],queryDate:'2026-11-05'},c.id).probability,null);assert.equal(estimate({rows,queryDate:'2026-11-05'},c.id).sampleDays,3);}
});
test('kernel nearby labels have total one weight per date rather than inflating the date sample size',()=>{
 const nearby=rows.flatMap(r=>[-30,30].map(offsetMinutes=>({...r,offsetMinutes,verdict:'success'})));
 const fitted=estimate({rows,nearbyRows:nearby,queryDate:'2026-11-05'},'kernel_30');
 assert.equal(fitted.sampleDays,3);assert.equal(fitted.weightedDays,3);
 assert(fitted.probability>.2&&fitted.probability<.8);
});
test('primary metric gives equal weight to dates and reports both classes',()=>{
 const report=metrics([{date:'2026-11-02',route:'a',p:1,y:0},...Array.from({length:100},()=>({date:'2026-11-03',route:'a',p:1,y:1}))]);
 assert.equal(report.dateMacroBrier,.5);assert(Math.abs(report.microBrier-1/101)<1e-10);
 assert.equal(report.positiveN,100);assert.equal(report.negativeN,1);assert.equal(report.balancedBrier,.5);
});
test('held-out and previously inspected dates cannot enter development by the frozen cutoff',()=>{
 assert.equal(DESIGN.trainingMaxDate,'2026-11-26');
 for(const date of [...DESIGN.unseenTestDates,...DESIGN.excludedPreviouslyInspectedDates])assert(date>DESIGN.trainingMaxDate);
});
