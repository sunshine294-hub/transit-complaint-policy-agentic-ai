'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {estimate,empiricalAlpha,logGamma,CANDIDATES}=require('./phase2-candidate-model.cjs');
const {peers,DESIGN}=require('./phase2-experiment.cjs');
const dates=['2026-11-02','2026-11-03','2026-11-04','2026-11-05'];
const rows=dates.map(serviceDate=>({serviceDate,verdict:'failure'}));
test('zero prior is clipped away from certainty for unanimous historical dates',()=>{
 assert.equal(estimate({rows,queryDate:'2026-11-06'},'beta_0_clip_0.01').probability,.01);
 assert.equal(estimate({rows:rows.map(r=>({...r,verdict:'success'})),queryDate:'2026-11-06'},'beta_0_clip_0.025').probability,.975);
});
test('all candidate models share the exact three-date coverage requirement',()=>{
 for(const c of CANDIDATES)assert.equal(estimate({rows:rows.slice(0,2),queryDate:'2026-11-06'},c).probability,null);
});
test('same-day and later observations do not affect exact-query probabilities',()=>{
 const data=[...rows,{serviceDate:'2026-11-06',verdict:'success'},{serviceDate:'2026-11-09',verdict:'success'}];
 assert.equal(estimate({rows:data,queryDate:'2026-11-06'},'beta_0.1_clip_0.01').probability,estimate({rows,queryDate:'2026-11-06'},'beta_0.1_clip_0.01').probability);
});
test('consensus model weakens prior only for unanimous labels and otherwise preserves beta one',()=>{
 assert(estimate({rows,queryDate:'2026-11-06'},'consensus_0.1_clip_0.01').probability<.1);
 const mixed=rows.map((r,i)=>({...r,verdict:i===0?'success':'failure'}));
 assert.equal(estimate({rows:mixed,queryDate:'2026-11-06'},'consensus_0.1_clip_0.01').probability,estimate({rows:mixed,queryDate:'2026-11-06'},'beta_1').probability);
});
test('empirical beta-binomial prior responds to peer count heterogeneity on a fixed bounded grid',()=>{
 const bimodal=Array.from({length:10},(_,i)=>({n:5,success:i%2?5:0}));
 const centered=Array.from({length:10},()=>({n:6,success:3}));
 assert.equal(empiricalAlpha(bimodal).alpha,.01);assert.equal(empiricalAlpha(centered).alpha,4);
 assert.equal(empiricalAlpha(bimodal.slice(0,7)).alpha,1);
});
test('peer counts use strictly earlier dates and the query weekday type',()=>{
 const map=new Map([[360,[...rows,{serviceDate:'2026-11-06',verdict:'success'},{serviceDate:'2026-11-01',verdict:'success'}]]]);
 assert.deepEqual(peers(map,'2026-11-06'),[{clock:360,n:4,success:0}]);
});
test('frozen empirical alpha produces the same posterior as a previously fitted prior',()=>{
 const counts=Array.from({length:10},(_,i)=>({n:5,success:i%2?5:0}));
 const fitted=estimate({rows,queryDate:'2026-11-06',peerCounts:counts},'empirical_bayes');
 assert.equal(fitted.probability,estimate({rows,queryDate:'2026-11-06',priorAlpha:fitted.effectiveAlpha},'empirical_bayes').probability);
});
test('gamma implementation matches exact elementary values',()=>{
 assert(Math.abs(logGamma(1))<1e-12);assert(Math.abs(logGamma(5)-Math.log(24))<1e-12);
});
test('new endpoint targets are not part of development selection and all heldout dates follow cutoff',()=>{
 assert.equal(DESIGN.selectionEndpoints.length,2);assert.equal(DESIGN.timeHoldoutEndpoints.length,4);
 for(const d of [...DESIGN.timeHoldoutDates,...DESIGN.phase1HoldoutExcludedFromAllSelection])assert(d>DESIGN.trainingMaxDate);
});
