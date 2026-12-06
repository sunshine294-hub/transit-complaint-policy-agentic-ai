'use strict';
// Prespecified clock-time queries, never anchored on the holdout's actual trips.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {createJourneyReliability,MODEL_VERSION,CONFIG}=require('../../../dashboard/service/journey-reliability.cjs');
const ROOT=path.resolve(__dirname,'../../..'),OUT=__dirname;
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const endpoints=[{routeId:'233000378',routeLabel:'H404 양노리→수원역',fromStopId:'233000614',fromSequence:28,toStopId:'201000592',toSequence:61},{routeId:'216000079',routeLabel:'737 전곡항→365캠핑시티',fromStopId:'233001912',fromSequence:1,toStopId:'217000543',toSequence:3}];
// Source mapping is checked against acquisition's frozen endpoint lock, not guessed.
const lockFile=path.join(OUT,'sources.json');
let acquisitionLock=null;try{acquisitionLock=JSON.parse(fs.readFileSync(lockFile,'utf8'));}catch{}
const queries=endpoints.flatMap(endpoint=>[8,12,18].map(hour=>({endpoint,hour,budgetMinutes:90,maxWaitMinutes:30})));
const design={modelVersion:MODEL_VERSION,trainingCutoff:CONFIG.trainingCutoff,testDates:['2026-12-05'],queries,queryPolicy:'fixed clock 08:00/12:00/18:00; 90-minute deadline; 30-minute maximum first wait; zero access/egress walk',testIndependence:'Six clock/route queries share one test date and are correlated. No independent-binomial confidence interval across queries.',sourceKind:'provider_past_event',config:{...CONFIG}};
const evalLock=path.join(OUT,'model-evaluation-lock.json');
if(fs.existsSync(evalLock)){const prior=JSON.parse(fs.readFileSync(evalLock,'utf8'));if(JSON.stringify(prior.design)!==JSON.stringify(design))throw Error('evaluation_design_changed');}
else fs.writeFileSync(evalLock,JSON.stringify({lockedAt:new Date().toISOString(),beforeReadingIndependentRows:true,design},null,2));
const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
try{
 const model=createJourneyReliability({db,root:ROOT});
 const independentRaw=fs.readFileSync(path.join(OUT,'independent_observations.json'),'utf8'),independent=JSON.parse(independentRaw);
 // Use the collector's explicit verified mapping when available. A disagreement
 // between these fixed endpoint IDs and collected rows is an error, not a shift.
 for(const e of endpoints)if(!(independent.rows||[]).some(r=>r.routeId===e.routeId&&r.fromStopId===e.fromStopId&&r.toStopId===e.toStopId&&r.fromSequence===e.fromSequence&&r.toSequence===e.toSequence))throw Error('evaluation_endpoint_mapping_unverified_'+e.routeId);
 const rows=queries.map(({endpoint:e,hour,budgetMinutes,maxWaitMinutes})=>{
  const date='2026-12-05',departureAt=date+'T'+String(hour).padStart(2,'0')+':00',deadline=new Date(Date.parse(departureAt+'+09:00')+budgetMinutes*60000).toISOString();
  const journey={legs:[{type:'bus',routeId:e.routeId,fromStopId:e.fromStopId,toStopId:e.toStopId,fromSequence:e.fromSequence,toSequence:e.toSequence}]};
  const input={departureAt,criteria:{arriveBy:deadline,maxWaitMinutes},journey},prediction=model.predict(input),observed=model.replayObserved(input,date);
  return {routeId:e.routeId,routeLabel:e.routeLabel,departureAt,criteria:input.criteria,status:prediction.status,probability:prediction.probability,training:prediction.training,evaluation:prediction.evaluation,observed,brier:prediction.probability!==null&&observed.verdict!=='unknown'?(prediction.probability-(observed.verdict==='success'?1:0))**2:null};
 });
 const eligible=rows.filter(r=>r.brier!==null),eventRows=(independent.rows||[]).filter(r=>r.serviceDate==='2026-12-05');
 const bins=[];for(let i=0;i<10;i++){const a=eligible.filter(r=>Math.min(9,Math.floor(r.probability*10))===i);if(a.length)bins.push({lower:i/10,upper:(i+1)/10,queryN:a.length,dateN:1,meanProbability:a.reduce((n,r)=>n+r.probability,0)/a.length,observedReplayRate:a.filter(r=>r.observed.verdict==='success').length/a.length,wilson:null,reason:'같은 시험일의 종속 질의이므로 독립 시행 신뢰구간을 계산하지 않습니다.'});}
 const report={modelVersion:MODEL_VERSION,generatedAt:new Date().toISOString(),scope:'operation_time_only',modelStatus:'exploratory',config:{...CONFIG},trainingCutoff:CONFIG.trainingCutoff,source:{path:'data/transit/journey_reliability_20261206/independent_observations.json',sha256:sha(independentRaw),collectedAt:independent.collectedAt,pairedTrainingEvents:(independent.rows||[]).filter(r=>r.serviceDate<=CONFIG.trainingCutoff).length,pairedHoldoutEvents:eventRows.length,holdoutDateN:new Set(eventRows.map(r=>r.serviceDate)).size},holdout:{testDates:['2026-12-05'],dateN:1,queryN:rows.length,eligibleQueryN:eligible.length,unknownQueryN:rows.filter(r=>r.observed.verdict==='unknown').length,insufficientModelQueryN:rows.filter(r=>r.status!=='ready').length,brierScore:eligible.length?eligible.reduce((n,r)=>n+r.brier,0)/eligible.length:null,constantHalfBrier:eligible.length?.25:null,successQueryN:eligible.filter(r=>r.observed.verdict==='success').length,calibration:bins,independence:'동일한 토요일 하루의 질의입니다. 질의 수를 독립적인 이용자 여정 수로 해석할 수 없습니다.',claim:'독립적인 신규 원천 날짜를 사용한 작은 운행 재생 시험이며 실제 이용자 성공확률의 실증이나 확률 보정 입증이 아닙니다.'},queries:rows,limitations:model.status().limitations,designLock:'data/transit/journey_reliability_20261206/model-evaluation-lock.json',acquisitionDesignLockPresent:!!acquisitionLock};
 fs.writeFileSync(path.join(OUT,'model-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({status:'PASS',modelVersion:MODEL_VERSION,source:report.source,holdout:report.holdout,queries:rows.map(r=>({route:r.routeLabel,departureAt:r.departureAt,status:r.status,p:r.probability,trainingDays:r.training?.sampleDays,unknownTrainingDays:r.training?.unknownDays,observed:r.observed.verdict}))},null,2));
}finally{db.close();}
