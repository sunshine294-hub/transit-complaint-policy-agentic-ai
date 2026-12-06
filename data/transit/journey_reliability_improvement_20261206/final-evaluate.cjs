'use strict';
// Separate time-heldout scoring. Never invokes the development search or changes
// the chosen estimator. Fit rows come exclusively from the frozen training file.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {estimate,dayType}=require('./candidate-model.cjs');
const OUT=__dirname,ROOT=path.resolve(OUT,'../../..');
const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
function actualReplay(pairs,date,clock,budget,wait){
 const available=pairs.filter(p=>p.serviceDate===date&&p.departureSeconds>=clock*60).sort((a,b)=>a.departureSeconds-b.departureSeconds||a.arrivalSeconds-b.arrivalSeconds);
 if(!available.length)return {serviceDate:date,verdict:'unknown',reason:'no_complete_observed_next_run'};
 const first=available[0],firstWaitMinutes=(first.departureSeconds-clock*60)/60;
 return {serviceDate:date,verdict:first.arrivalSeconds<=(clock+budget)*60&&(wait===null||firstWaitMinutes<=wait)?'success':'failure',firstWaitMinutes,arrivalSeconds:first.arrivalSeconds};
}
function summarize(rows,field){
 const dates=new Map(),routes=new Map(),types=new Map();let total=0,positive=0,negative=0,positiveLoss=0,negativeLoss=0,logs=0;
 const add=(map,key,loss)=>{if(!map.has(key))map.set(key,{n:0,sum:0});const a=map.get(key);a.n++;a.sum+=loss;};
 for(const r of rows){const p=r[field],loss=(p-r.y)**2;total+=loss;const clipped=Math.max(1e-6,Math.min(1-1e-6,p));logs-=r.y*Math.log(clipped)+(1-r.y)*Math.log(1-clipped);if(r.y){positive++;positiveLoss+=loss;}else{negative++;negativeLoss+=loss;}add(dates,r.serviceDate,loss);add(routes,r.routeLabel,loss);add(types,dayType(r.serviceDate),loss);}
 const formatted=map=>Object.fromEntries([...map].map(([k,v])=>[k,{queryN:v.n,brier:v.sum/v.n}]));
 const bins=[];for(let i=0;i<10;i++){const a=rows.filter(r=>Math.min(9,Math.floor(r[field]*10))===i);if(a.length)bins.push({lower:i/10,upper:(i+1)/10,queryN:a.length,dateN:new Set(a.map(r=>r.serviceDate)).size,meanProbability:a.reduce((n,r)=>n+r[field],0)/a.length,observedRate:a.reduce((n,r)=>n+r.y,0)/a.length});}
 return {queryN:rows.length,dateN:dates.size,dateMacroBrier:dates.size?[...dates.values()].reduce((n,d)=>n+d.sum/d.n,0)/dates.size:null,microBrier:rows.length?total/rows.length:null,logLoss:rows.length?logs/rows.length:null,positiveN:positive,negativeN:negative,positiveBrier:positive?positiveLoss/positive:null,negativeBrier:negative?negativeLoss/negative:null,balancedBrier:positive&&negative?(positiveLoss/positive+negativeLoss/negative)/2:null,dates:formatted(dates),routes:formatted(routes),dayTypes:formatted(types),calibration:bins};
}
function compare(rows){const old=summarize(rows,'oldProbability'),selected=summarize(rows,'selectedProbability'),half=summarize(rows,'halfProbability');return {old,selected,constantHalf:half,relativeImprovement:old.dateMacroBrier?(old.dateMacroBrier-selected.dateMacroBrier)/old.dateMacroBrier:null};}
function main(){
 const artifactRaw=fs.readFileSync(path.join(OUT,'selected-model.json'),'utf8'),artifact=JSON.parse(artifactRaw);
 for(const file of artifact.files)if(sha(fs.readFileSync(path.join(ROOT,file.path)))!==file.sha256)throw Error('frozen_artifact_changed_'+file.path);
 const design=JSON.parse(fs.readFileSync(path.join(OUT,'protocol-amendment.json'),'utf8')).effectiveDesign;
 const training=JSON.parse(fs.readFileSync(path.join(OUT,'frozen-training-pairs.json'),'utf8'));
 if(training.dates.some(d=>d>artifact.trainingMaxDate)||Object.values(training.routes).flat().some(r=>r.serviceDate>artifact.trainingMaxDate))throw Error('heldout_in_training');
 const truthRaw=fs.readFileSync(path.join(OUT,'observations.json'),'utf8'),truth=JSON.parse(truthRaw);
 const sourceLedger=JSON.parse(fs.readFileSync(path.join(OUT,'sources.json'),'utf8')),release=sourceLedger.holdoutRelease;
 if(!release||Date.parse(artifact.frozenAt)>Date.parse(release.releasedAt||0)||release.sha256!==sha(artifactRaw))throw Error('holdout_release_before_freeze_or_model_hash_mismatch');
 const requests=[...(sourceLedger.sources||[]),...(sourceLedger.attempts||[])].filter(r=>r.stage==='holdout'&&r.requestedAt);
 if(requests.some(r=>Date.parse(r.requestedAt)<Date.parse(release.releasedAt)))throw Error('heldout_request_before_release');
 const testDates=artifact.timeHeldoutDates,rows=[],unassessed=[];
 for(const endpoint of design.endpoints){
  const trainPairs=training.routes[endpoint.routeId]||[],testPairs=(truth.rows||[]).filter(p=>p.routeId===endpoint.routeId&&p.fromStopId===endpoint.fromStopId&&p.toStopId===endpoint.toStopId&&p.fromSequence===endpoint.fromSequence&&p.toSequence===endpoint.toSequence&&testDates.includes(p.serviceDate));
  for(let clock=design.clockGrid.fromMinutes;clock<=design.clockGrid.toMinutes;clock+=design.clockGrid.stepMinutes)for(const budget of design.budgetsMinutes)for(const wait of design.maxWaitMinutes){
   const trainRows=training.dates.map(date=>actualReplay(trainPairs,date,clock,budget,wait));
   for(const serviceDate of testDates){
    const truthValue=actualReplay(testPairs,serviceDate,clock,budget,wait),selectedId=dayType(serviceDate)==='weekday'?artifact.selectedCandidate.id:'beta_1';
    const old=estimate({rows:trainRows,queryDate:serviceDate},'beta_1'),selected=estimate({rows:trainRows,queryDate:serviceDate},selectedId);
    const seen=artifact.knownProjectRouteDates.some(r=>r.routeId===endpoint.routeId&&r.serviceDate===serviceDate);
    const base={routeId:endpoint.routeId,routeLabel:endpoint.label,serviceDate,clockMinutes:clock,budgetMinutes:budget,maxWaitMinutes:wait,previouslySeenInProject:seen,selectedCandidate:selectedId,trainingDays:old.sampleDays};
    if(truthValue.verdict==='unknown'){unassessed.push({...base,reason:'unknown_truth'});continue;}
    if(old.probability===null||selected.probability===null){if(old.probability!==selected.probability)throw Error('coverage_mismatch');unassessed.push({...base,reason:'insufficient_training',observedVerdict:truthValue.verdict});continue;}
    rows.push({...base,y:truthValue.verdict==='success'?1:0,oldProbability:old.probability,selectedProbability:selected.probability,halfProbability:.5,observedFirstWaitMinutes:truthValue.firstWaitMinutes,observedArrivalSeconds:truthValue.arrivalSeconds});
   }
  }
 }
 const overall=compare(rows),weekday=compare(rows.filter(r=>dayType(r.serviceDate)==='weekday')),notPreviouslySeen=compare(rows.filter(r=>!r.previouslySeenInProject)),previouslySeen=compare(rows.filter(r=>r.previouslySeenInProject));
 const severeRouteDegradation=Object.keys(overall.old.routes).some(route=>overall.selected.routes[route].brier>overall.old.routes[route].brier+.02);
 const gate=overall.relativeImprovement!==null&&overall.relativeImprovement>=.10&&overall.selected.dateMacroBrier<overall.constantHalf.dateMacroBrier&&!severeRouteDegradation;
 const result={generatedAt:new Date().toISOString(),modelVersion:artifact.modelVersion,scope:artifact.scope,selectedModelSha256:sha(artifactRaw),trainingMaxDate:artifact.trainingMaxDate,testDates,testDateN:testDates.length,truthSourceSha256:sha(truthRaw),coverage:{plannedQueries:rows.length+unassessed.length,evaluableQueries:rows.length,unknownTruth:unassessed.filter(r=>r.reason==='unknown_truth').length,insufficientTraining:unassessed.filter(r=>r.reason==='insufficient_training').length},overall,weekday,notPreviouslySeenInProject:notPreviouslySeen,previouslySeenInProject:previouslySeen,adoptionGate:{passed:gate,requiredRelativeImprovement:.10,belowHalfBaseline:overall.selected.dateMacroBrier<overall.constantHalf.dateMacroBrier,severeRouteDegradation,weekdayApplicabilityOnly:true},rows,unassessed,limitations:['Time-held-out dates are separated from model selection, but flagged 737 route-dates were used in earlier project work.','Queries share routes, vehicles and dates; query count is not independent passenger journey count.','Weekends retain the existing beta_1 model because development folds were weekdays only.','Model predicts conditional timing of observed complete runs, not boarding or actual passenger journey success.','No selection or parameter adjustment was performed after reading these test labels.']};
 fs.writeFileSync(path.join(OUT,'time-holdout-report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({status:'PASS',coverage:result.coverage,overall:{old:overall.old.dateMacroBrier,selected:overall.selected.dateMacroBrier,half:overall.constantHalf.dateMacroBrier,relativeImprovement:overall.relativeImprovement},weekday:{old:weekday.old.dateMacroBrier,selected:weekday.selected.dateMacroBrier,relativeImprovement:weekday.relativeImprovement},notPreviouslySeen:{old:notPreviouslySeen.old.dateMacroBrier,selected:notPreviouslySeen.selected.dateMacroBrier},gate:result.adoptionGate}));return result;
}
if(require.main===module)main();
module.exports={main,actualReplay,summarize,compare};
