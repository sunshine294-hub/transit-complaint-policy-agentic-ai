'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {buildFeatures,FEATURE_NAMES,predictModel,estimate}=require('./phase3-runtime.cjs');
const context={departureSeconds:28800,budgetMinutes:90,maxWaitMinutes:30};
const rows=[{serviceDate:'2026-11-02',verdict:'success',firstWaitMinutes:10,arrivalSeconds:32400},{serviceDate:'2026-11-03',verdict:'success',firstWaitMinutes:20,arrivalSeconds:33600},{serviceDate:'2026-11-04',verdict:'failure',firstWaitMinutes:40,arrivalSeconds:34800}];
test('causal features exclude query-day and later observations and do not consume predicted ETA',()=>{
 const original=buildFeatures({rows,queryDate:'2026-11-05',context});
 const augmented=buildFeatures({rows:[...rows,{serviceDate:'2026-11-05',verdict:'failure',firstWaitMinutes:999,arrivalSeconds:99999},{serviceDate:'2026-11-06',verdict:'failure',firstWaitMinutes:999,arrivalSeconds:99999}],queryDate:'2026-11-05',context:{...context,predictedArrivalSeconds:100000}});
 assert.deepEqual(original,augmented);assert.equal(original.sampleDays,3);assert.equal(original.features.length,FEATURE_NAMES.length);
});
test('time margins and no-wait-limit flag use minutes consistently',()=>{
 const built=buildFeatures({rows,queryDate:'2026-11-05',context});const at=name=>built.features[FEATURE_NAMES.indexOf(name)];
 assert.equal(at('wait_q50'),20);assert.equal(at('total_q50'),80);assert.equal(at('budget_minus_total_q50'),10);assert.equal(at('wait_limit_minus_q50'),10);
 const noLimit=buildFeatures({rows,queryDate:'2026-11-05',context:{...context,maxWaitMinutes:null}});assert.equal(noLimit.features[FEATURE_NAMES.indexOf('no_wait_limit')],1);assert.equal(noLimit.features[FEATURE_NAMES.indexOf('wait_limit_minus_q50')],0);
});
test('missing and different weekday-type history does not inflate available observed days',()=>{
 const built=buildFeatures({rows:[...rows,{serviceDate:'2026-11-01',verdict:'success',firstWaitMinutes:1,arrivalSeconds:29000},{serviceDate:'2026-10-30',verdict:'unknown'}],queryDate:'2026-11-05',context});assert.equal(built.sampleDays,3);assert(built.features.every(Number.isFinite));
});
test('tree prediction follows <= thresholds, missing direction and already-scaled leaves',()=>{
 const model={featureNames:['x'],baselinePrediction:0,probabilityClip:0,trees:[[{isLeaf:false,featureIndex:0,threshold:2,missingGoToLeft:true,left:1,right:2},{isLeaf:true,value:1},{isLeaf:true,value:-1}]]};
 assert.equal(predictModel([2],model),1/(1+Math.exp(-1)));assert.equal(predictModel([NaN],model),predictModel([2],model));assert.equal(predictModel([3],model),Math.exp(-1)/(1+Math.exp(-1)));
});
test('frozen HGB cannot masquerade as a causal prediction before its fit cutoff',()=>{
 const model=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-model.json'),'utf8'));
 const value=estimate({rows,queryDate:'2026-11-05',context},model.selectedCandidate);assert.equal(value.probability,null);assert.match(value.reason,/future/);
});
test('runtime reproduces sklearn probabilities on all 1000 deterministic reference cases',()=>{
 const model=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-model.json'),'utf8')),parity=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-parity-inputs.json'),'utf8'));
 assert.equal(parity.rows.length,1000);for(const r of parity.rows)assert(Math.abs(predictModel(r.x,model)-r.expected)<=1e-8);
 assert.equal(model.earlyStopping,false);assert(model.threadPools.every(p=>p.num_threads<=2));
});
test('whole-date training folds exclude the scored date at every fit',()=>{
 const report=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-development-report.json'),'utf8'));
 for(const candidate of report.ranking)for(const fold of candidate.folds)assert(fold.trainingLastDate<fold.date);
 assert.equal(report.coverage.evaluableQueries,5268);
});
