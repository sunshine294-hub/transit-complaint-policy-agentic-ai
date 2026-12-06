'use strict';
// Frozen HGB weights and causal features scored on the three new endpoint targets.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {actualReplay,compare,summarize}=require('./final-evaluate.cjs');
const {dateClusterDifference}=require('./phase2-final-evaluate.cjs');
const {estimate:referenceEstimate}=require('./phase2-candidate-model.cjs');
const {estimate,buildFeatures}=require('./phase3-runtime.cjs');
const OUT=__dirname,ROOT=path.resolve(OUT,'../../..'),sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
function comparison(rows){const c=compare(rows);c.dateClusterDifference=dateClusterDifference(c);c.phase2Reference=summarize(rows,'phase2Probability');c.relativeImprovementFromPhase2=c.phase2Reference.dateMacroBrier?(c.phase2Reference.dateMacroBrier-c.selected.dateMacroBrier)/c.phase2Reference.dateMacroBrier:null;for(const [key,field]of [['old','oldProbability'],['selected','selectedProbability'],['constantHalf','halfProbability'],['phase2Reference','phase2Probability']]){const r=summarize(rows.map(row=>({...row,routeLabel:row.routeId})),field);c[key].endpointMacroBrier=Object.keys(c[key].routes).length?Object.values(c[key].routes).reduce((n,e)=>n+e.brier,0)/Object.keys(c[key].routes).length:null;c[key].routeIdMetrics=r.routes;c[key].routeMacroBrier=Object.keys(r.routes).length?Object.values(r.routes).reduce((n,e)=>n+e.brier,0)/Object.keys(r.routes).length:null;}return c;}
function main(){
 const artifactRaw=fs.readFileSync(path.join(OUT,'phase3-selected-model.json'),'utf8'),artifact=JSON.parse(artifactRaw);
 for(const file of artifact.files)if(sha(fs.readFileSync(path.join(ROOT,file.path)))!==file.sha256)throw Error('phase3_frozen_file_changed_'+file.path);
 const design=JSON.parse(fs.readFileSync(path.join(OUT,'phase3-lock.json'),'utf8')).design,training=JSON.parse(fs.readFileSync(path.join(OUT,'phase3-frozen-training-pairs.json'),'utf8'));
 const truthRaw=fs.readFileSync(path.join(OUT,'phase3-observations.json'),'utf8'),truth=JSON.parse(truthRaw),ledger=JSON.parse(fs.readFileSync(path.join(OUT,'phase3-sources.json'),'utf8')),release=ledger.release||ledger.holdoutRelease;
 if(!release||release.sha256!==sha(artifactRaw)||Date.parse(release.releasedAt||0)<Date.parse(artifact.frozenAt))throw Error('phase3_truth_release_not_after_freeze');
 const requests=[...(ledger.sources||[]),...(ledger.attempts||[])].filter(r=>r.requestedAt&&r.sourceMode!=='archived_endpoint_reuse');
 if(requests.some(r=>Date.parse(r.requestedAt)<Date.parse(release.releasedAt)))throw Error('phase3_truth_request_before_release');
 if(training.dates.some(d=>d>artifact.trainingMaxDate)||Object.values(training.routes).flat().some(r=>r.serviceDate>artifact.trainingMaxDate))throw Error('phase3_test_in_training');
 const comparisonAmendment=JSON.parse(fs.readFileSync(path.join(OUT,'phase3-comparison-amendment.json'),'utf8'));if(Date.parse(comparisonAmendment.recordedAt)>=Date.parse(release.releasedAt))throw Error('comparison_not_prespecified');
 const reference=JSON.parse(fs.readFileSync(path.join(ROOT,comparisonAmendment.referenceModelPath),'utf8'));if(sha(fs.readFileSync(path.join(ROOT,comparisonAmendment.referenceModelPath)))!==comparisonAmendment.referenceModelSha256)throw Error('phase2_reference_changed');
 const rows=[],unassessed=[];
 for(const endpoint of artifact.evaluatedEndpoints){const trainPairs=training.routes[endpoint.label]||[],testPairs=(truth.rows||[]).filter(r=>r.routeId===endpoint.routeId&&r.fromStopId===endpoint.fromStopId&&r.toStopId===endpoint.toStopId&&r.fromSequence===endpoint.fromSequence&&r.toSequence===endpoint.toSequence&&artifact.timeHeldoutDates.includes(r.serviceDate));
  for(let clock=design.clockGrid.fromMinutes;clock<=design.clockGrid.toMinutes;clock+=design.clockGrid.stepMinutes)for(const budget of design.budgetsMinutes)for(const wait of design.maxWaitMinutes){
   const history=training.dates.map(date=>actualReplay(trainPairs,date,clock,budget,wait)),context={departureSeconds:clock*60,budgetMinutes:budget,maxWaitMinutes:wait};
   for(const serviceDate of artifact.timeHeldoutDates){
    const observed=actualReplay(testPairs,serviceDate,clock,budget,wait),features=buildFeatures({rows:history,queryDate:serviceDate,context}),baseline=features.beta1Probability,selected=estimate({rows:history,queryDate:serviceDate,context},artifact.selectedCandidate),phase2=referenceEstimate({rows:history,queryDate:serviceDate},reference.selectedCandidate);
    const base={endpoint:endpoint.label,routeLabel:endpoint.label,routeId:endpoint.routeId,serviceDate,clockMinutes:clock,budgetMinutes:budget,maxWaitMinutes:wait,trainingDays:features.sampleDays,newEndpointGeneralization:true,previouslyEvaluatedTargetInProject:false};
    if(observed.verdict==='unknown'){unassessed.push({...base,reason:'unknown_truth'});continue;}
    if(baseline===null||selected.probability===null||phase2.probability===null){if(!(baseline===null&&selected.probability===null&&phase2.probability===null))throw Error('phase3_common_coverage_mismatch');unassessed.push({...base,reason:'insufficient_training',observedVerdict:observed.verdict});continue;}
    if(features.pastDates.some(d=>d>=serviceDate))throw Error('phase3_feature_future_leak');
    rows.push({...base,y:observed.verdict==='success'?1:0,oldProbability:baseline,selectedProbability:selected.probability,phase2Probability:phase2.probability,halfProbability:.5,weightsFitThrough:artifact.weightsFitThrough,observedFirstWaitMinutes:observed.firstWaitMinutes,observedArrivalSeconds:observed.arrivalSeconds});
   }
  }
 }
 const overall=comparison(rows),relativeLogLoss=overall.selected.logLoss/overall.old.logLoss,severeEndpointDegradation=Object.keys(overall.old.routes).some(k=>overall.selected.routes[k].brier>overall.old.routes[k].brier+.02);
 const gate={passed:overall.relativeImprovement!==null&&overall.relativeImprovement>=.10&&overall.selected.dateMacroBrier<.25&&relativeLogLoss<=1.10&&!severeEndpointDegradation,requiredRelativeBrierImprovement:.10,relativeLogLoss,belowHalfBaseline:overall.selected.dateMacroBrier<.25,severeEndpointDegradation};
 const report={generatedAt:new Date().toISOString(),phase:3,modelVersion:artifact.modelVersion,scope:artifact.scope,modelSha256:sha(artifactRaw),trainingMaxDate:artifact.trainingMaxDate,weightsFitThrough:artifact.weightsFitThrough,testDates:artifact.timeHeldoutDates,testDateN:artifact.timeHeldoutDates.length,sourceSha256:sha(truthRaw),coverage:{plannedQueries:rows.length+unassessed.length,evaluableQueries:rows.length,unknownTruth:unassessed.filter(r=>r.reason==='unknown_truth').length,insufficientTraining:unassessed.filter(r=>r.reason==='insufficient_training').length},overall,adoptionGate:gate,rows,unassessed,limitations:['Three weekday dates and three new query endpoints; routes/dates/vehicles overlap earlier experiments and are not fully independent passenger journeys.','New endpoint target outcomes were not used in training or model selection. Some endpoint source events are archived and explicitly reused.','Model weights and hyperparameters were frozen before collection of new target truth.','Causal feature histories use only dates <=November 26 and strictly earlier than each query day.','The earlier phase 2 selected estimator is a prespecified comparison only; it is not used to reselect or adjust the HGB model.','Date-cluster intervals on only three dates are descriptive and do not prove robust future accuracy.','Conditional timing of observed complete vehicle runs is not actual passenger boarding or journey-success probability.']};
 fs.writeFileSync(path.join(OUT,'phase3-time-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:'PASS',coverage:report.coverage,overall:{old:overall.old.dateMacroBrier,selected:overall.selected.dateMacroBrier,half:overall.constantHalf.dateMacroBrier,phase2:overall.phase2Reference.dateMacroBrier,relativeImprovement:overall.relativeImprovement,relativeImprovementFromPhase2:overall.relativeImprovementFromPhase2},gate}));return report;
}
if(require.main===module)main();
module.exports={main,comparison};
