'use strict';
// Phase 2 final scoring only. Frozen candidate, frozen train pairs, no development search.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {estimate}=require('./phase2-candidate-model.cjs');
const {actualReplay,summarize,compare}=require('./final-evaluate.cjs');
const OUT=__dirname,ROOT=path.resolve(OUT,'../../..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function dateClusterDifference(comparison){
 const dates=Object.keys(comparison.old.dates),differences=dates.map(d=>comparison.selected.dates[d].brier-comparison.old.dates[d].brier);
 if(!dates.length)return {dateN:0,mean:null,interval:null};
 let seed=24120602;const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};const samples=[];
 for(let i=0;i<5000;i++){let sum=0;for(let j=0;j<dates.length;j++)sum+=differences[Math.floor(random()*dates.length)];samples.push(sum/dates.length);}samples.sort((a,b)=>a-b);
 return {dateN:dates.length,mean:differences.reduce((a,b)=>a+b,0)/dates.length,interval:[samples[125],samples[4874]],method:'paired date-cluster bootstrap, 5000 fixed-seed resamples',limitation:'Only three held-out dates; interval is descriptive and does not establish robust generalization.'};
}
function main(){
 const artifactRaw=fs.readFileSync(path.join(OUT,'phase2-selected-model.json'),'utf8'),artifact=JSON.parse(artifactRaw);
 for(const file of artifact.files)if(sha(fs.readFileSync(path.join(ROOT,file.path)))!==file.sha256)throw Error('phase2_frozen_file_changed_'+file.path);
 const design=JSON.parse(fs.readFileSync(path.join(OUT,'phase2-lock.json'),'utf8')).design,training=JSON.parse(fs.readFileSync(path.join(OUT,'phase2-frozen-training-pairs.json'),'utf8'));
 const oldFile=path.join(ROOT,'data/transit/journey_reliability_20261206/independent_observations.json'),newFile=path.join(OUT,'phase2-observations.json'),ledger=JSON.parse(fs.readFileSync(path.join(OUT,'phase2-sources.json'),'utf8'));
 const oldRaw=fs.readFileSync(oldFile,'utf8'),newRaw=fs.readFileSync(newFile,'utf8'),old=JSON.parse(oldRaw),fresh=JSON.parse(newRaw);
 const release=ledger.holdoutRelease||ledger.release;
 if(!release||Date.parse(release.releasedAt||0)<Date.parse(artifact.frozenAt)||release.sha256!==sha(artifactRaw))throw Error('phase2_release_not_after_model_freeze');
 const requests=[...(ledger.sources||[]),...(ledger.attempts||[])].filter(r=>r.requestedAt&&r.sourceMode!=='archived_endpoint_reuse');
 if(requests.some(r=>Date.parse(r.requestedAt)<Date.parse(release.releasedAt)))throw Error('phase2_truth_requested_before_freeze');
 if(training.dates.some(d=>d>artifact.trainingMaxDate)||Object.values(training.routes).flat().some(r=>r.serviceDate>artifact.trainingMaxDate))throw Error('phase2_test_leak_into_training');
 const rows=[],unassessed=[];
 for(const endpoint of artifact.evaluatedEndpoints){
  const trainPairs=training.routes[endpoint.label]||[],source=endpoint.targetGroup==='old'?old:fresh;
  const truthPairs=(source.rows||[]).filter(p=>p.routeId===endpoint.routeId&&p.fromStopId===endpoint.fromStopId&&p.toStopId===endpoint.toStopId&&p.fromSequence===endpoint.fromSequence&&p.toSequence===endpoint.toSequence&&artifact.timeHeldoutDates.includes(p.serviceDate));
  for(let clock=design.clockGrid.fromMinutes;clock<=design.clockGrid.toMinutes;clock+=design.clockGrid.stepMinutes)for(const budget of design.budgetsMinutes)for(const wait of design.maxWaitMinutes){
   const trainRows=training.dates.map(date=>actualReplay(trainPairs,date,clock,budget,wait));
   for(const serviceDate of artifact.timeHeldoutDates){
    const observed=actualReplay(truthPairs,serviceDate,clock,budget,wait),oldPrediction=estimate({rows:trainRows,queryDate:serviceDate},'beta_1');
    const prior=artifact.empiricalPriorTable[JSON.stringify([endpoint.label,'weekday',budget,wait])];
    const selected=estimate({rows:trainRows,queryDate:serviceDate,priorAlpha:prior?.alpha},artifact.selectedCandidate);
    const base={endpoint:endpoint.label,routeId:endpoint.routeId,targetGroup:endpoint.targetGroup,serviceDate,clockMinutes:clock,budgetMinutes:budget,maxWaitMinutes:wait,previouslySeenInProject:endpoint.targetGroup==='old',newEndpointGeneralization:endpoint.targetGroup==='new',trainingDays:oldPrediction.sampleDays};
    if(observed.verdict==='unknown'){unassessed.push({...base,reason:'unknown_truth'});continue;}
    if(oldPrediction.probability===null||selected.probability===null){if(oldPrediction.probability!==selected.probability)throw Error('phase2_coverage_mismatch');unassessed.push({...base,reason:'insufficient_training',observedVerdict:observed.verdict});continue;}
    rows.push({...base,routeLabel:endpoint.label,y:observed.verdict==='success'?1:0,oldProbability:oldPrediction.probability,selectedProbability:selected.probability,halfProbability:.5,observedFirstWaitMinutes:observed.firstWaitMinutes,observedArrivalSeconds:observed.arrivalSeconds});
   }
  }
 }
 function enrichedCompare(subset){const c=compare(subset);for(const [key,field]of [['old','oldProbability'],['selected','selectedProbability'],['constantHalf','halfProbability']]){const routeStats=summarize(subset.map(r=>({...r,routeLabel:r.routeId})),field);c[key].endpointMacroBrier=Object.keys(c[key].routes).length?Object.values(c[key].routes).reduce((n,r)=>n+r.brier,0)/Object.keys(c[key].routes).length:null;c[key].routeIdMetrics=routeStats.routes;c[key].routeMacroBrier=Object.keys(routeStats.routes).length?Object.values(routeStats.routes).reduce((n,r)=>n+r.brier,0)/Object.keys(routeStats.routes).length:null;}c.dateClusterDifference=dateClusterDifference(c);return c;}
 const comparisons={overall:enrichedCompare(rows),oldEndpoints:enrichedCompare(rows.filter(r=>r.targetGroup==='old')),newEndpoints:enrichedCompare(rows.filter(r=>r.targetGroup==='new'))};
 const c=comparisons.overall,relativeLogLoss=c.selected.logLoss/c.old.logLoss,severeEndpointDegradation=Object.keys(c.old.routes).some(k=>c.selected.routes[k].brier>c.old.routes[k].brier+.02);
 const adoptionGate={passed:c.relativeImprovement!==null&&c.relativeImprovement>=.10&&c.selected.dateMacroBrier<c.constantHalf.dateMacroBrier&&!severeEndpointDegradation&&relativeLogLoss<=1.10,requiredRelativeImprovement:.10,relativeLogLoss,belowHalfBaseline:c.selected.dateMacroBrier<c.constantHalf.dateMacroBrier,severeEndpointDegradation};
 const report={generatedAt:new Date().toISOString(),phase:2,modelVersion:artifact.modelVersion,modelSha256:sha(artifactRaw),scope:artifact.scope,trainingMaxDate:artifact.trainingMaxDate,testDates:artifact.timeHeldoutDates,testDateN:artifact.timeHeldoutDates.length,provenance:{oldSourceSha256:sha(oldRaw),newSourceSha256:sha(newRaw),oldEndpointOutcomesPreviouslyAnalyzedInProject:true,newTargetsNotUsedInCandidateSelection:true,newTargetFirstQueriesAfterFrozenCandidate:true},coverage:{plannedQueries:rows.length+unassessed.length,evaluableQueries:rows.length,unknownTruth:unassessed.filter(r=>r.reason==='unknown_truth').length,insufficientTraining:unassessed.filter(r=>r.reason==='insufficient_training').length},...comparisons,adoptionGate,rows,unassessed,limitations:['The second search expanded candidate models on development data only after phase 1 failed the earlier gate.','Three weekday dates and four endpoints are a small validation sample; repeated query-grid cases are dependent.','Old endpoint raw observations were analyzed in previous project work; new endpoint query targets were not used in model selection.','No parameter or candidate adjustment was made after reading this second test.','The model is conditional timing of observed complete runs, not real passenger boarding or journey success.']};
 fs.writeFileSync(path.join(OUT,'phase2-time-report.json'),JSON.stringify(report,null,2));
 const compact=c=>({old:c.old.dateMacroBrier,selected:c.selected.dateMacroBrier,half:c.constantHalf.dateMacroBrier,relativeImprovement:c.relativeImprovement,queryN:c.old.queryN,dateN:c.old.dateN});
 console.log(JSON.stringify({status:'PASS',coverage:report.coverage,overall:compact(report.overall),oldEndpoints:compact(report.oldEndpoints),newEndpoints:compact(report.newEndpoints),gate:adoptionGate}));return report;
}
if(require.main===module)main();
module.exports={main,dateClusterDifference};
