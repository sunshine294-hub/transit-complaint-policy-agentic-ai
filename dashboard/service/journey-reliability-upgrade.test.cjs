'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createJourneyReliability}=require('./journey-reliability-upgrade.cjs');
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec('CREATE TABLE observations(service_date TEXT,route_id TEXT,stop_id TEXT,stop_sequence INTEGER,vehicle_id TEXT,route_sequence TEXT,arrival_seconds REAL,departure_seconds REAL,source_id TEXT)');
 const insert=db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?)');
 for(const d of ['2026-11-23','2026-11-24','2026-11-25']){
  insert.run(d,'1','10',1,'bus','1',31200,31200,'fixture');
  insert.run(d,'1','20',2,'bus','1',33000,33000,'fixture');
 }
 const options={db,now:()=>Date.parse('2026-12-07T00:00:00Z')};
 const input={departureAt:'2026-11-26T08:00',criteria:{arriveBy:'2026-11-26T09:30',maxWaitMinutes:30},journey:{legs:[{type:'bus',routeId:'1',fromStopId:'10',toStopId:'20',fromSequence:1,toSequence:2}]}};
 const accepted={status:'accepted_after_temporal_holdout',candidate:'beta_0.5',modelVersion:'fixture-v2',runtimeTrainingCutoff:'2026-12-04'};
 return {db,options,input,accepted};
}
test('absence of explicit acceptance preserves the beta baseline',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:null}),r=model.predict(f.input);
 assert.equal(r.modelVersion,'observed-joint-replay-beta-v1');assert.equal(r.probability,.2);
});
test('accepted estimator uses the locked candidate and preserves day counts and scope',t=>{
 const f=fixture(t),r=createJourneyReliability({...f.options,acceptedModel:f.accepted}).predict(f.input);
 assert.equal(r.modelVersion,'fixture-v2');assert.equal(r.status,'ready');assert.equal(r.probability,.125);
 assert.equal(r.scope,'operation_time_only');assert.equal(r.training.sampleDays,3);assert.equal(r.training.successDays,0);
 assert.equal(r.training.estimator.id,'beta_0.5');assert.equal(r.training.priorMass,1);
});
test('query-day and future observations cannot change an accepted forecast',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:f.accepted});
 f.db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?)').run('2026-11-26','1','10',1,'future','1',28800,28800,'future');
 f.db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?)').run('2026-11-26','1','20',2,'future','1',29000,29000,'future');
 const r=model.predict(f.input);assert.equal(r.probability,.125);assert(r.training.dates.every(d=>d<'2026-11-26'));
});
test('kernel estimates use additional times without inflating independent day count',t=>{
 const f=fixture(t),r=createJourneyReliability({...f.options,acceptedModel:{...f.accepted,candidate:'kernel_60'}}).predict(f.input);
 assert.equal(r.training.sampleDays,3);assert.equal(r.training.weightedDays,3);assert(r.probability>.2);assert(r.probability<1);
});
test('non-bus paths remain unsupported and an unknown accepted estimator is rejected',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:f.accepted});
 assert.equal(model.predict({...f.input,journey:{legs:[{type:'walk',minutes:2}]}}).status,'unsupported');
 assert.throws(()=>createJourneyReliability({...f.options,acceptedModel:{...f.accepted,candidate:'not_allowed'}}));
});
test('weekends and unevaluated itineraries retain the existing estimator',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:{...f.accepted,dayTypes:['weekday'],limitToEvaluatedScope:true,evaluatedEndpoints:[{routeId:'1',fromStopId:'10',toStopId:'20',fromSequence:1,toSequence:2}],evaluatedQueryGrid:{fromMinutes:360,toMinutes:1320,stepMinutes:30,budgetsMinutes:[60,90,120],maxWaitMinutes:[15,30,60,null]}}});
 assert.equal(model.predict(f.input).modelVersion,'fixture-v2');
 const outside=model.predict({...f.input,criteria:{...f.input.criteria,maxWaitMinutes:17}});
 assert.equal(outside.modelVersion,'observed-joint-replay-beta-v1');assert.equal(outside.validationCoverage,'outside_evaluated_scope');
 const weekend=model.predict({...f.input,departureAt:'2026-11-28T08:00',criteria:{...f.input.criteria,arriveBy:'2026-11-28T09:30'}});
 assert.equal(weekend.modelVersion,'observed-joint-replay-beta-v1');assert.match(weekend.selectionNote,/기존 모델/);
});
test('accepted source drift is rejected before prediction',t=>{
 const f=fixture(t);
 assert.throws(()=>createJourneyReliability({...f.options,acceptedModel:{...f.accepted,candidateSourceSha256:'0'.repeat(64)}}),/source_changed/);
 assert.throws(()=>createJourneyReliability({...f.options,acceptedModel:{...f.accepted,candidateConfigHash:'0'.repeat(64)}}),/config_changed/);
});
test('second-stage probability candidates preserve clipping and historical sample support',t=>{
 const f=fixture(t),r=createJourneyReliability({...f.options,acceptedModel:{...f.accepted,estimatorModule:'phase2-candidate-model.cjs',candidate:'beta_0.1_clip_0.01'}}).predict(f.input);
 assert(Math.abs(r.probability-.03125)<1e-12);assert.equal(r.training.effectiveAlpha,.1);assert.equal(r.training.probabilityClip,.01);assert.equal(r.training.sampleDays,3);
});
test('empirical prior is fitted only from earlier dates and discloses small-peer fallback',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:{...f.accepted,estimatorModule:'phase2-candidate-model.cjs',candidate:'empirical_bayes'}});
 const r=model.predict(f.input);assert.equal(r.probability,.2);assert.equal(r.training.empiricalPrior.fallback,true);assert(r.training.empiricalPrior.clockN<8);
 assert(r.training.dates.every(d=>d<'2026-11-26'));
});
test('frozen supervised weights use only a future query and never masquerade as chronological refitting',t=>{
 const f=fixture(t),model=createJourneyReliability({...f.options,acceptedModel:{...f.accepted,estimatorModule:'phase3-runtime.cjs',candidate:'hgb_l7_i80_lr05_r1',modelFittedThrough:'2026-11-26',validation:{holdout:{dateN:3,newBrier:.04,dates:['2026-12-02','2026-12-03','2026-12-04']}}}});
 const historic=model.predict(f.input);assert.equal(historic.modelVersion,'observed-joint-replay-beta-v1');
 const r=model.predict({...f.input,departureAt:'2026-11-27T08:00',criteria:{...f.input.criteria,arriveBy:'2026-11-27T09:30'}});
 assert.equal(r.status,'ready');assert(r.probability>=.025&&r.probability<=.975);assert.equal(r.training.refitAfterSelection,false);
 assert.equal(r.training.modelFittedThrough,'2026-11-26');assert.equal(r.evaluation.method,'frozen_model_separate_date_summary');assert.equal(r.evaluation.querySpecific,false);assert.equal(r.evaluation.brierScore,.04);
 assert(r.training.dates.every(d=>d<'2026-11-27'));
});
