'use strict';
// A validated estimator can replace the beta baseline; absent acceptance keeps it intact.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const base=require('./journey-reliability.cjs');
const {wilson}=require('./journey-validation.cjs');
const REL='data/transit/journey_reliability_improvement_20261206';
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const localDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
function createJourneyReliability(options={}){
 const root=options.root||path.resolve(__dirname,'../..');
 let accepted=options.acceptedModel;
 if(accepted===undefined){try{accepted=JSON.parse(fs.readFileSync(path.join(root,REL,'accepted-model.json'),'utf8'));}catch{accepted=null;}}
 if(accepted?.status!=='accepted_after_temporal_holdout')return base.createJourneyReliability(options);
 const moduleName=accepted.estimatorModule||'candidate-model.cjs';
 if(!['candidate-model.cjs','phase2-candidate-model.cjs','phase3-runtime.cjs','phase4-runtime.cjs'].includes(moduleName))throw Error('invalid_probability_estimator_module');
 const candidateFile=path.join(root,REL,moduleName);
 if(accepted.candidateSourceSha256&&crypto.createHash('sha256').update(fs.readFileSync(candidateFile)).digest('hex')!==accepted.candidateSourceSha256)throw Error('accepted_probability_model_source_changed');
 if(options.acceptedModel===undefined&&!accepted.candidateSourceSha256)throw Error('accepted_probability_model_provenance_required');
 for(const file of accepted.runtimeFiles||[]){const absolute=path.resolve(root,file.path),relative=path.relative(root,absolute);if(relative.startsWith('..')||path.isAbsolute(relative)||crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex')!==file.sha256)throw Error('accepted_probability_model_dependency_changed');}
 const {CANDIDATES,estimate,dayType}=require(candidateFile);
 const candidate=CANDIDATES.find(c=>c.id===accepted.candidate);
 if(!candidate||typeof accepted.modelVersion!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(accepted.runtimeTrainingCutoff||''))throw Error('invalid_accepted_probability_model');
 if(accepted.candidateConfigHash&&hash(candidate)!==accepted.candidateConfigHash)throw Error('accepted_probability_model_config_changed');
 const db=options.db,now=options.now||(()=>Date.now()),cutoff=accepted.runtimeTrainingCutoff;
 const sql=db.prepare('SELECT service_date,route_id,stop_id,stop_sequence,vehicle_id,route_sequence,arrival_seconds,departure_seconds,source_id FROM observations WHERE route_id=? AND service_date<=? AND stop_sequence IN (?,?)');
 const inventory=db.prepare('SELECT DISTINCT service_date FROM observations WHERE service_date<=? ORDER BY service_date').all(cutoff).map(r=>r.service_date);
 const files=['data/transit/journey_reliability_20261206/independent_observations.json',REL+'/observations.json',REL+'/phase2-observations.json',REL+'/phase3-training-observations.json',REL+'/phase3-observations.json',REL+'/phase4-observations.json'];
 let stamp='',extras=[],provenance=[];const cache=new Map();
 function refresh(){
  const states=files.map(relative=>{try{const s=fs.statSync(path.join(root,relative));return [relative,s.mtimeMs,s.size];}catch{return [relative,null];}});
  const next=JSON.stringify(states);if(next===stamp)return;
  extras=[];provenance=[];
  for(const [relative,time]of states){if(time===null)continue;const raw=fs.readFileSync(path.join(root,relative),'utf8'),j=JSON.parse(raw);if(!Array.isArray(j.rows))throw Error('invalid_probability_observations');
   extras.push(...j.rows.filter(r=>r.sourceKind==='provider_past_event'&&Number.isFinite(r.departureSeconds)&&Number.isFinite(r.arrivalSeconds)&&r.departureSeconds>=0&&r.arrivalSeconds>r.departureSeconds&&r.arrivalSeconds<=172800&&r.arrivalSeconds-r.departureSeconds<=21600));
   provenance.push({sourcePath:relative,sha256:crypto.createHash('sha256').update(raw).digest('hex'),rows:j.rows.length,collectedAt:j.collectedAt||null});
  }
  stamp=next;cache.clear();
 }
 function prepare(input){
  const spec=base.specification(input);refresh();const pairs=new Map(),dates=new Set(inventory);let rejected=0;
  const version=db.prepare('PRAGMA data_version').get()?.data_version;
  if(!spec.unsupported)for(const [i,leg]of spec.structure.entries())if(leg.type==='bus'){
   const key=JSON.stringify([version,stamp,leg]);let result=cache.get(key);
   if(!result){const raw=sql.all(leg.routeId,cutoff,leg.fromSequence,leg.toSequence),matched=base.pairEvents(raw,leg),added=extras.filter(r=>r.routeId===leg.routeId&&r.fromStopId===leg.fromStopId&&r.toStopId===leg.toStopId&&r.fromSequence===leg.fromSequence&&r.toSequence===leg.toSequence);
    const unique=new Map();for(const row of [...matched.pairs,...added])unique.set([row.serviceDate,row.departureSeconds,row.arrivalSeconds].join('|'),row);
    result={pairs:[...unique.values()],dates:[...new Set([...raw.map(r=>r.service_date),...added.map(r=>r.serviceDate)])],rejected:matched.rejected};cache.set(key,result);
   }
   pairs.set(i,result.pairs);result.dates.forEach(d=>dates.add(d));rejected+=result.rejected;
  }
  return {spec,pairs,dates:[...dates].sort(),rejected};
 }
 const known=r=>r.verdict==='success'||r.verdict==='failure';
 let fallback=null;
 function predict(input){
  const requestedSpec=base.specification(input);
  const selectionThrough=accepted.modelFittedThrough||accepted.selectionTrainingCutoff;
  if(selectionThrough&&requestedSpec.serviceDate<=selectionThrough){fallback||=base.createJourneyReliability(options);return {...fallback.predict(input),validationCoverage:'before_frozen_model_training_end',selectionNote:'동결 모델의 학습·선정 종료일 이전 질의에는 미래 학습정보를 사용하지 않고 기존 추정기를 유지합니다.'};}
  if(accepted.dayTypes&&!accepted.dayTypes.includes(dayType(requestedSpec.serviceDate))){fallback||=base.createJourneyReliability(options);return {...fallback.predict(input),selectionNote:'별도 날짜에서 개선을 확인한 요일에만 새 추정기를 적용하며, 이 요일은 기존 모델을 유지합니다.'};}
  const busLegs=requestedSpec.structure.filter(l=>l.type==='bus'),single=busLegs.length===1?busLegs[0]:null;
  const endpointEvidence=single&&(accepted.evaluatedEndpoints||[]).find(e=>['routeId','fromStopId','toStopId','fromSequence','toSequence'].every(k=>e[k]===single[k]));
  const endpointVerified=Boolean(endpointEvidence);
  const grid=accepted.evaluatedQueryGrid,budget=(requestedSpec.deadlineSeconds-requestedSpec.departureSeconds)/60,clock=requestedSpec.departureSeconds/60;
  const queryVerified=!grid||(clock>=grid.fromMinutes&&clock<=grid.toMinutes&&(clock-grid.fromMinutes)%grid.stepMinutes===0&&grid.budgetsMinutes.includes(budget)&&grid.maxWaitMinutes.includes(requestedSpec.maxWaitMinutes));
  const walkingVerified=requestedSpec.structure.filter(l=>l.type==='walk').every(l=>l.seconds===0);
  if(accepted.limitToEvaluatedScope&&(!endpointVerified||!queryVerified||!walkingVerified)){fallback||=base.createJourneyReliability(options);return {...fallback.predict(input),validationCoverage:'outside_evaluated_scope',selectionNote:'이번 개선을 검증한 직접 구간·시간 조건 밖이므로 기존 추정기를 유지합니다.'};}
  const {spec,pairs,dates,rejected}=prepare(input),time=Number(now()),today=localDay(time);
  const common={modelVersion:accepted.modelVersion,modelStatus:endpointEvidence?.evidenceRole==='supporting_time_checks'?'supporting_time_checks_improvement':'temporal_improvement_observed',validationEvidence:endpointEvidence?.metrics||null,validationRole:endpointEvidence?.evidenceRole||null,validationCoverage:endpointVerified&&queryVerified&&walkingVerified?'same_evaluated_direct_endpoint_and_conditions':'estimator_not_endpoint_verified',scope:'operation_time_only',probability:null,predictionKind:Date.parse(spec.departureAt)>time?'prospective':'retrospective',label:'관측 운행에 조건부인 시간조건 충족 확률',config:{...base.CONFIG,trainingCutoff:cutoff,estimator:candidate},criteria:input.criteria,limitations:[...base.LIMITATIONS,'인접 시각을 함께 사용하는 후보도 날짜당 가중치를 정규화합니다. 보조 질의를 독립 관측일로 세지 않습니다.']};
  if(spec.unsupported)return {...common,status:'unsupported',reason:'지원하는 버스 경로가 필요합니다.'};
  const eligible=dates.filter(d=>d<=cutoff&&d<spec.serviceDate&&d<today),rows=eligible.map(d=>base.replay(spec,d,pairs));
  const offsets=candidate.kind==='kernel'?[-60,-30,30,60].filter(n=>Math.abs(n)<=candidate.bandwidth):[];
  const nearbyRows=offsets.flatMap(offset=>{const shifted={...spec,departureSeconds:spec.departureSeconds+offset*60,deadlineSeconds:spec.deadlineSeconds+offset*60};return eligible.map(d=>({...base.replay(shifted,d,pairs),offsetMinutes:offset}));});
  const empirical=['empirical_bayes','eb'].includes(candidate.kind),peerRows=[];
  if(empirical)for(let minute=360;minute<=1320;minute+=30){const shifted={...spec,departureSeconds:minute*60,deadlineSeconds:minute*60+(spec.deadlineSeconds-spec.departureSeconds)};peerRows.push({clockMinutes:minute,rows:eligible.map(d=>base.replay(shifted,d,pairs))});}
  const peersBefore=queryDate=>empirical?peerRows.map(group=>{const observations=group.rows.filter(r=>r.serviceDate<queryDate&&dayType(r.serviceDate)===dayType(queryDate)&&known(r)),s=observations.filter(r=>r.verdict==='success').length;return {clockMinutes:group.clockMinutes,s,success:s,successes:s,n:observations.length};}):[];
  const context={departureSeconds:spec.departureSeconds,budgetMinutes:(spec.deadlineSeconds-spec.departureSeconds)/60,maxWaitMinutes:spec.maxWaitMinutes,queryDayType:dayType(spec.serviceDate)};
  const result=estimate({rows,queryDate:spec.serviceDate,context,nearbyRows,peerCounts:peersBefore(spec.serviceDate)},candidate),exact=rows.filter(r=>dayType(r.serviceDate)===dayType(spec.serviceDate)),observed=exact.filter(known),success=observed.filter(r=>r.verdict==='success').length;
  const scored=[];if(candidate.kind!=='hgb')for(const row of observed){const prior=estimate({rows,queryDate:row.serviceDate,context,nearbyRows,peerCounts:peersBefore(row.serviceDate)},candidate);if(prior.probability!==null)scored.push({serviceDate:row.serviceDate,probability:prior.probability,outcome:row.verdict==='success'?1:0});}
  const heldout=accepted.validation?.holdout;
  const evaluation=candidate.kind==='hgb'?{method:'frozen_model_separate_date_summary',querySpecific:false,testDays:heldout?.dateN||0,dates:heldout?.dates||[],brierScore:heldout?.newBrier??null,interpretation:'동결 모델의 별도 날짜 전체 조건 검증 요약입니다. 이 질의 개별 확률의 보정 성능을 뜻하지 않습니다.'}:{method:'selected_estimator_expanding_date_replay',testDays:scored.length,dates:scored.map(r=>r.serviceDate),brierScore:scored.length?scored.reduce((s,r)=>s+(r.probability-r.outcome)**2,0)/scored.length:null,interpretation:'선택한 추정기의 시간순 재생 참고값입니다. 별도로 동결한 날짜 검증과 구분합니다.'};
  const training={sampleDays:observed.length,evaluableDays:observed.length,successDays:success,failureDays:observed.length-success,unknownDays:exact.length-observed.length,probability:result.probability,observedSuccessRate:observed.length?success/observed.length:null,wilson:wilson(success,observed.length),dates:observed.map(r=>r.serviceDate),unknownDates:exact.filter(r=>!known(r)).map(r=>r.serviceDate),dayType:dayType(spec.serviceDate),cutoff,selectionTrainingCutoff:accepted.selectionTrainingCutoff||'2026-11-26',refitAfterSelection:true,queryDayExcluded:spec.serviceDate,estimator:candidate,weightedDays:result.weightedDays,weightedSuccessDays:result.weightedSuccessDays,priorProbability:result.priorProbability,priorMass:result.priorMass,fingerprint:hash({candidate,spec,rows,nearbyRows,provenance}),rejectedEndpointGroups:rejected,sources:provenance};
  training.effectiveAlpha=result.effectiveAlpha??candidate.alpha??null;
  training.empiricalPrior=result.empiricalPrior||null;
  training.probabilityClip=result.clip??candidate.clip??null;
  training.modelFittedThrough=accepted.modelFittedThrough||null;
  if(candidate.kind==='hgb')training.refitAfterSelection=false;
  training.effectiveAlpha=result.effectiveAlpha??candidate.alpha??null;
  training.empiricalPrior=result.empiricalPrior||null;
  training.probabilityClip=result.clip??candidate.clip??null;
  return {...common,status:result.probability===null?'insufficient_data':'ready',probability:result.probability,reason:result.probability===null?'같은 요일 유형의 판정 가능한 관측이 3일보다 적습니다.':null,training,evaluation,replayRows:exact,evidenceBasis:`${candidate.id}: 실제 통과기록을 날짜별 공동 재생했습니다. 같은 요일 ${observed.length}일·미판정 ${training.unknownDays}일. 인접 시각·다른 요일 보조정보는 선택한 추정기 설정에만 사용하며 학습상한 ${cutoff}, 조회일 이후 제외.`};
 }
 return {predict,replayObserved(input,date){const {spec,pairs}=prepare(input);return spec.unsupported?{serviceDate:date,verdict:'unknown',reason:'unsupported_leg'}:base.replay(spec,date,pairs);},status(){refresh();return {modelVersion:accepted.modelVersion,estimator:candidate,scope:'operation_time_only',sources:provenance,acceptance:accepted.validation};}};
}
module.exports={createJourneyReliability};
