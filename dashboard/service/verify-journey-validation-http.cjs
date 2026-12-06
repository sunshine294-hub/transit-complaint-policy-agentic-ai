'use strict';
// Real service routing, isolated measurement store. Fixtures never enter live records.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createService}=require('./server.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manse-validation-'));
 let clock=Date.parse('2026-12-07T00:00:00Z');
 const service=createService({key:'',noComplaintRefresh:true,journeyValidationPath:path.join(dir,'records.json'),journeyValidationNow:()=>clock});
 await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+service.server.address().port;
 const post=(url,body,headers={})=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 try{
  let response=await fetch(base+'/api/journey-validation');assert.equal(response.status,200);
  assert.equal((await response.json()).records.length,0);
  const prediction={departureAt:'2026-12-07T10:00:00+09:00',origin:'양노리',destination:'수원역',routeLabel:'H404',criteria:{arriveBy:'2026-12-07T11:00:00+09:00',maxWaitMinutes:20},prediction:{probability:0.7,modelVersion:'fixture-v1',kind:'prospective',evidenceBasis:'HTTP test fixture'}};
  response=await post('/api/journey-validation/predictions',prediction);assert.equal(response.status,201);
  const {record}=await response.json();assert.equal(record.prediction.kind,'prospective');
  const autoInput={departureAt:prediction.departureAt,criteria:{...prediction.criteria,maxWaitMinutes:30},journey:{legs:[{type:'bus',routeId:'233000378',fromStopId:'233000614',toStopId:'201000592',fromSequence:28,toSequence:61}]}};
  response=await post('/api/journey-reliability/predict',autoInput);assert.equal(response.status,200);
  const probability=await response.json();assert.equal(probability.scope,'operation_time_only');assert.equal(probability.status,'ready');
  const acceptedFile=path.resolve(__dirname,'../../data/transit/journey_reliability_improvement_20261206/accepted-model.json');
  if(fs.existsSync(acceptedFile)){
   const accepted=JSON.parse(fs.readFileSync(acceptedFile,'utf8'));
   assert.equal(probability.modelVersion,accepted.modelVersion);
   assert.equal(probability.validationRole,'supporting_time_checks');
   assert(probability.validationEvidence.newBrier<probability.validationEvidence.oldBrier);
   const status=await(await fetch(base+'/api/journey-reliability/status')).json();assert.equal(status.improvement.validation.adoptionGate.passed,true);
   const outside=await(await post('/api/journey-reliability/predict',{...autoInput,criteria:{...autoInput.criteria,maxWaitMinutes:20}})).json();
   assert.equal(outside.modelVersion,'observed-joint-replay-beta-v1');assert.equal(outside.validationCoverage,'outside_evaluated_scope');
  }
  assert(probability.training.sampleDays>=3);assert(probability.training.dates.every(d=>d<'2026-12-07'&&d<='2026-12-04'));
  assert(Number.isFinite(probability.probability));
  response=await post('/api/journey-validation/predictions',{...prediction,criteria:autoInput.criteria,requestKey:'http_automatic_fixture',prediction:{mode:'automatic',probability:.999,modelVersion:'untrusted-client',kind:'prospective'},journeySnapshot:{journey:autoInput.journey}});
  assert.equal(response.status,201);const autoRecord=(await response.json()).record;
  assert.equal(autoRecord.prediction.probability,probability.probability);assert.equal(autoRecord.prediction.scope,'operation_time_only');
  assert.notEqual(autoRecord.prediction.modelVersion,'untrusted-client');
  assert.equal((await fetch(base+'/api/journey-reliability/predict')).status,405);
  assert.equal((await post('/api/journey-reliability/predict',autoInput,{Origin:'https://example.com'})).status,403);
  assert.equal((await post('/api/journey-reliability/predict',{...autoInput,criteria:{arriveBy:'2026-02-30T12:00'}})).status,400);
  assert.equal((await post('/api/journey-validation/predictions',{...prediction,prediction:{mode:'none',probability:.9,kind:'prospective'}})).status,400);
  assert.equal((await post('/api/journey-validation/predictions',prediction,{Origin:'https://example.com'})).status,403);
  assert.equal((await fetch(base+'/api/journey-validation/predictions')).status,405);
  assert.equal((await fetch(base+'/api/journey-validation/predictions',{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'})).status,415);
  assert.equal((await fetch(base+'/api/journey-validation/predictions',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal((await post('/api/journey-validation/predictions',{x:'a'.repeat(70000)})).status,413);
  clock=Date.parse('2026-12-07T03:00:00Z');
  const outcome={source:'user_report',arrivedAt:'2026-12-07T10:55:00+09:00',firstWaitMinutes:10,completed:true,abandonedReason:null,capacityDenied:true,missedTransfer:true,note:'Recovered with next bus'};
  response=await post('/api/journey-validation/'+record.id+'/outcome',outcome);assert.equal(response.status,201);
  assert.equal((await response.json()).record.outcome.verdict,'success');
  assert.equal((await post('/api/journey-validation/'+record.id+'/outcome',outcome)).status,409);
  response=await fetch(base+'/api/journey-validation');
  const data=await response.json();assert.equal(data.records.length,2);assert.equal(data.records[0].criteria.maxWaitMinutes,20);
  assert.equal(data.summary.calibration.eligibleCount,1);
  assert(Math.abs(data.summary.calibration.brierScore-0.09)<1e-10);
  for(const file of ['journey-validation.js','journey-validation.css'])assert.equal((await fetch(base+'/vulnerability_map/'+file)).status,200);
  assert.equal((await fetch(base+'/data/private/journey-validation.json')).status,403);
  console.log(JSON.stringify({status:'PASS',scope:'HTTP registration/outcome/aggregation, origin and input validation, duplicate rejection, private store isolation, static assets'}));
 }finally{
  await new Promise(resolve=>service.server.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
