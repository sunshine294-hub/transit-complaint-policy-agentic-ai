'use strict';
// A conditional model of fixed-itinerary timetable replay, not passenger boarding.
// Fitting never consumes the query day, held-out dates, or a route's predicted ETA.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {timestamp,wilson}=require('./journey-validation.cjs');
const MODEL_VERSION='observed-joint-replay-beta-v1';
const CONFIG=Object.freeze({trainingCutoff:'2026-12-04',minimumDays:3,alpha:1,beta:1,transferBufferSeconds:120,maxLegs:4,maxRideSeconds:21600,scope:'operation_time_only'});
const LIMITATIONS=[
 '관측으로 연결된 운행에 조건부인 시간조건 충족 확률입니다. 실제 이용자의 승차·이동 성공확률이 아닙니다.',
 '관측 누락·모호한 연결은 실패가 아니라 미판정으로 제외합니다. 누락된 더 빠른 편 때문에 대기·도착이 늦게 재생될 수 있습니다.',
 '관측 날짜 목록에 포함된 날짜만 평가합니다. 전체 네트워크와 추가 수집 모두에 기록이 전혀 없는 날은 운행 실패로 판단하지 않습니다.',
 '보행시간은 선택 경로의 추정값으로 고정하고 환승마다 최소 2분을 더합니다. 만차·미탑승·개인 행동은 관측하지 않았습니다.',
 '같은 요일 유형 과거일의 하루 한 결과를 사용합니다. 최소 3일은 탐색용 하한이며 미래 정확도나 확률 보정을 보장하지 않습니다.',
 '95% Wilson 구간은 평활 전 관측 비율의 독립 시행 가정 구간입니다. 날짜 간 상관이나 분포 변화는 보정하지 않습니다.'
];
const hash=x=>crypto.createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex');
const dayType=date=>{const n=new Date(date+'T12:00:00Z').getUTCDay();return n===0?'sunday':n===6?'saturday':'weekday';};
const localDate=time=>new Date(time+9*3600000).toISOString().slice(0,10);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function bad(message){throw Object.assign(new Error(message),{status:400});}
function specification(input){
 if(!input||typeof input!=='object'||Array.isArray(input))bad('확률 조회 조건을 확인해 주세요.');
 const departureAt=timestamp(input.departureAt,'출발'),d=Date.parse(departureAt),date=localDate(d);
 if(!input.criteria||typeof input.criteria!=='object')bad('성공 기준을 확인해 주세요.');
 const arriveBy=timestamp(input.criteria.arriveBy,'목표 도착'),a=Date.parse(arriveBy);
 if(a<d||a-d>7*86400000)bad('목표 도착은 출발 이후 7일 이내여야 합니다.');
 const maxWaitMinutes=input.criteria.maxWaitMinutes??null;
 if(maxWaitMinutes!==null&&(!finite(maxWaitMinutes)||maxWaitMinutes<0||maxWaitMinutes>1440))bad('대기시간 기준을 확인해 주세요.');
 const legs=input.journey?.legs;
 if(!Array.isArray(legs)||!legs.length||legs.length>32)bad('선택 경로를 확인해 주세요.');
 let buses=0;
 const structure=legs.map(leg=>{
  if(!leg||typeof leg!=='object')bad('경로 구간을 확인해 주세요.');
  if(leg.type==='walk'){
   if(!finite(leg.minutes)||leg.minutes<0||leg.minutes>240)bad('보행시간을 확인해 주세요.');
   return {type:'walk',seconds:leg.minutes*60,fromStopId:leg.fromStopId||null,toStopId:leg.toStopId||null};
  }
  if(leg.type!=='bus')return {type:'unsupported'};
  buses++;
  const keys=['routeId','fromStopId','toStopId'];
  if(keys.some(k=>typeof leg[k]!=='string'||!/^\d{1,20}$/.test(leg[k]))||!Number.isInteger(leg.fromSequence)||!Number.isInteger(leg.toSequence)||leg.fromSequence<1||leg.toSequence<=leg.fromSequence||leg.toSequence>10000)bad('버스 승하차 정류장과 순번을 확인해 주세요.');
  return {type:'bus',routeId:leg.routeId,fromStopId:leg.fromStopId,toStopId:leg.toStopId,fromSequence:leg.fromSequence,toSequence:leg.toSequence};
 });
 let previousBus=null,between=[];
 for(const leg of structure){
  if(leg.type==='walk'){between.push(leg);continue;}
  if(leg.type!=='bus')continue;
  if(previousBus){
   let atStop=previousBus.toStopId;
   for(const walk of between){if(walk.fromStopId&&walk.fromStopId!==atStop)bad('환승 보행의 출발 정류장이 앞 구간과 연결되지 않습니다.');if(walk.toStopId)atStop=walk.toStopId;}
   if(atStop!==leg.fromStopId)bad('서로 다른 환승 정류장은 승하차 지점이 명시된 보행 구간으로 연결해 주세요.');
  }
  previousBus=leg;between=[];
 }
 const midnight=Date.parse(date+'T00:00:00+09:00');
 return {departureAt,serviceDate:date,departureSeconds:(d-midnight)/1000,deadlineSeconds:(a-midnight)/1000,maxWaitMinutes,structure,buses,unsupported:structure.some(l=>l.type==='unsupported')||!buses||buses>CONFIG.maxLegs};
}
function pairEvents(rows,leg){
 const groups=new Map();
 for(const row of rows){
  if(!row.vehicle_id||row.route_sequence===null||row.route_sequence===undefined||row.route_sequence==='')continue;
  if(row.stop_sequence===leg.fromSequence&&row.stop_id!==leg.fromStopId||row.stop_sequence===leg.toSequence&&row.stop_id!==leg.toStopId)continue;
  const key=JSON.stringify([row.service_date,row.vehicle_id,row.route_sequence]);
  if(!groups.has(key))groups.set(key,{date:row.service_date,departures:new Set(),arrivals:new Set(),sources:new Set()});
  const g=groups.get(key);
  if(row.stop_sequence===leg.fromSequence&&finite(row.departure_seconds))g.departures.add(row.departure_seconds);
  if(row.stop_sequence===leg.toSequence&&finite(row.arrival_seconds))g.arrivals.add(row.arrival_seconds);
  if(row.source_id)g.sources.add(String(row.source_id));
 }
 const pairs=[];let rejected=0;
 for(const g of groups.values()){
  const departureSeconds=[...g.departures][0],arrivalSeconds=[...g.arrivals][0];
  if(g.departures.size!==1||g.arrivals.size!==1||departureSeconds<0||arrivalSeconds>172800||arrivalSeconds<=departureSeconds||arrivalSeconds-departureSeconds>CONFIG.maxRideSeconds){rejected++;continue;}
  pairs.push({serviceDate:g.date,routeId:leg.routeId,fromStopId:leg.fromStopId,toStopId:leg.toStopId,fromSequence:leg.fromSequence,toSequence:leg.toSequence,departureSeconds,arrivalSeconds,sourceIds:[...g.sources].sort()});
 }
 return {pairs,rejected};
}
function replay(spec,date,pairsByLeg){
 let at=spec.departureSeconds,firstWaitMinutes=null,buses=0;const chosen=[];
 for(let i=0;i<spec.structure.length;i++){
  const leg=spec.structure[i];
  if(leg.type==='walk'){at+=leg.seconds;continue;}
  if(leg.type!=='bus')return {serviceDate:date,verdict:'unknown',reason:'unsupported_leg'};
  const ready=at+(buses?CONFIG.transferBufferSeconds:0);
  const candidates=(pairsByLeg.get(i)||[]).filter(p=>p.serviceDate===date&&p.departureSeconds>=ready);
  if(!candidates.length){
   // A missing later observation cannot undo a condition already violated by
   // a matched earlier leg. The final arrival itself remains unobserved.
   const reasons=[];
   if(buses>0&&at>spec.deadlineSeconds)reasons.push('late_arrival');
   if(firstWaitMinutes!==null&&spec.maxWaitMinutes!==null&&firstWaitMinutes>spec.maxWaitMinutes)reasons.push('wait_limit_exceeded');
   if(reasons.length)return {serviceDate:date,verdict:'failure',reason:'confirmed_failure_before_missing_connection',arrivalSeconds:null,partialArrivalSeconds:at,partialEvidence:true,firstWaitMinutes,reasons,chosen};
   return {serviceDate:date,verdict:'unknown',reason:'no_matched_observed_connection'};
  }
  // Fixed boarding policy: first complete observed departure, tie -> earliest arrival.
  candidates.sort((a,b)=>a.departureSeconds-b.departureSeconds||a.arrivalSeconds-b.arrivalSeconds);
  const trip=candidates[0];
  if(!buses)firstWaitMinutes=(trip.departureSeconds-at)/60;
  at=trip.arrivalSeconds;buses++;
  chosen.push({routeId:trip.routeId,departureSeconds:trip.departureSeconds,arrivalSeconds:trip.arrivalSeconds});
 }
 const late=at>spec.deadlineSeconds,waitExceeded=spec.maxWaitMinutes!==null&&firstWaitMinutes>spec.maxWaitMinutes;
 return {serviceDate:date,verdict:late||waitExceeded?'failure':'success',arrivalSeconds:at,firstWaitMinutes,reasons:[...(late?['late_arrival']:[]),...(waitExceeded?['wait_limit_exceeded']:[])],chosen};
}
function fit(rows){
 const known=rows.filter(r=>r.verdict==='success'||r.verdict==='failure'),successes=known.filter(r=>r.verdict==='success').length;
 return {sampleDays:known.length,evaluableDays:known.length,successDays:successes,failureDays:known.length-successes,unknownDays:rows.length-known.length,probability:known.length>=CONFIG.minimumDays?(successes+CONFIG.alpha)/(known.length+CONFIG.alpha+CONFIG.beta):null,observedSuccessRate:known.length?successes/known.length:null,wilson:wilson(successes,known.length),dates:known.map(r=>r.serviceDate),unknownDates:rows.filter(r=>r.verdict==='unknown').map(r=>r.serviceDate)};
}
function evaluateChronologically(rows){
 const known=rows.filter(r=>r.verdict!=='unknown').sort((a,b)=>a.serviceDate.localeCompare(b.serviceDate));
 const test=[];
 for(let i=CONFIG.minimumDays;i<known.length;i++){
  const prior=known.slice(0,i),p=fit(prior).probability,y=known[i].verdict==='success'?1:0;
  test.push({serviceDate:known[i].serviceDate,probability:p,outcome:y,trainingEnd:prior.at(-1).serviceDate});
 }
 const bins=[];
 for(let i=0;i<10;i++){
  const a=test.filter(t=>Math.min(9,Math.floor(t.probability*10))===i);if(!a.length)continue;
  const successes=a.reduce((n,t)=>n+t.outcome,0);
  bins.push({lower:i/10,upper:(i+1)/10,n:a.length,meanProbability:a.reduce((n,t)=>n+t.probability,0)/a.length,successRate:successes/a.length,wilson:wilson(successes,a.length)});
 }
 return {method:'expanding_date_origin_backtest',testDays:test.length,dates:test.map(r=>r.serviceDate),brierScore:test.length?test.reduce((n,t)=>n+(t.probability-t.outcome)**2,0)/test.length:null,bins,rows:test,interpretation:'각 시험일보다 앞선 관측일만으로 추정한 시간 순서 재생 검증입니다. 최종 모델의 외부 검증과 구분합니다.'};
}
function createJourneyReliability({db,root=path.resolve(__dirname,'../..'),now=()=>Date.now(),externalPath}={}){
 if(!db||typeof db.prepare!=='function')throw new Error('journey_reliability_database_required');
 const extraFile=externalPath||path.join(root,'data/transit/journey_reliability_20261206/independent_observations.json');
 const query=db.prepare('SELECT service_date,route_id,stop_id,stop_sequence,vehicle_id,route_sequence,arrival_seconds,departure_seconds,source_id FROM observations WHERE route_id=? AND service_date<=? AND stop_sequence IN (?,?) ORDER BY service_date,vehicle_id,route_sequence');
 const observedDateInventory=db.prepare('SELECT DISTINCT service_date FROM observations WHERE service_date<=? ORDER BY service_date').all(CONFIG.trainingCutoff).map(r=>r.service_date);
 const cache=new Map();let extraStamp=null,extraRows=[],extraMeta={status:'not_available',rows:0};
 function external(){
  let stat;try{stat=fs.statSync(extraFile);}catch{if(extraStamp!==null){cache.clear();extraRows=[];extraStamp=null;}return;}
  const stamp=stat.mtimeMs+':'+stat.size;if(stamp===extraStamp)return;
  const raw=fs.readFileSync(extraFile,'utf8'),value=JSON.parse(raw),rows=Array.isArray(value)?value:value.rows;
  if(!Array.isArray(rows))throw new Error('journey_reliability_external_schema');
  extraRows=rows.filter(r=>r&&typeof r.serviceDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.serviceDate)&&r.sourceKind==='provider_past_event'&&finite(r.departureSeconds)&&finite(r.arrivalSeconds)&&r.arrivalSeconds>r.departureSeconds&&r.departureSeconds>=0&&r.arrivalSeconds<=172800&&r.arrivalSeconds-r.departureSeconds<=CONFIG.maxRideSeconds);
  extraMeta={status:'loaded',rows:extraRows.length,sha256:hash(raw),sourcePath:path.relative(root,extraFile).replaceAll('\\','/'),collectedAt:value.collectedAt||value.createdAt||null};extraStamp=stamp;cache.clear();
 }
 function dataFor(leg){
  external();const version=db.prepare('PRAGMA data_version').get()?.data_version||0;
  const key=JSON.stringify([version,extraStamp,leg]);if(cache.has(key))return cache.get(key);
  const raw=query.all(leg.routeId,CONFIG.trainingCutoff,leg.fromSequence,leg.toSequence);
  const matched=pairEvents(raw,leg);
  const added=extraRows.filter(r=>r.routeId===leg.routeId&&r.fromStopId===leg.fromStopId&&r.toStopId===leg.toStopId&&r.fromSequence===leg.fromSequence&&r.toSequence===leg.toSequence).map(r=>({...r,sourceIds:[r.sourceId||extraMeta.sourcePath]}));
  // Exact endpoint times count once even when the same event is present in two sources.
  const unique=new Map();for(const p of [...matched.pairs,...added]){const identity=[p.serviceDate,p.departureSeconds,p.arrivalSeconds].join('|');if(!unique.has(identity))unique.set(identity,p);}
  const result={pairs:[...unique.values()],dates:[...new Set([...raw.map(r=>r.service_date),...added.map(r=>r.serviceDate)])],rejected:matched.rejected,sourceRows:raw.length,externalRows:added.length};cache.set(key,result);return result;
 }
 function prepare(input){
  const spec=specification(input),pairs=new Map(),dates=new Set(observedDateInventory);let rejected=0,sourceRows=0,externalRows=0;
  if(!spec.unsupported)for(let i=0;i<spec.structure.length;i++){const l=spec.structure[i];if(l.type!=='bus')continue;const d=dataFor(l);pairs.set(i,d.pairs);for(const date of d.dates)dates.add(date);rejected+=d.rejected;sourceRows+=d.sourceRows;externalRows+=d.externalRows;}
  return {spec,pairs,dates,rejected,sourceRows,externalRows};
 }
 function predict(input){
  const {spec,pairs,dates:allDates,rejected,sourceRows,externalRows}=prepare(input),time=Number(now());
  if(!Number.isFinite(time))throw new Error('invalid_clock');
  const base={modelVersion:MODEL_VERSION,scope:CONFIG.scope,probability:null,predictionKind:Date.parse(spec.departureAt)>time?'prospective':'retrospective',label:'관측 운행에 조건부인 시간조건 충족 확률',criteria:{arriveBy:input.criteria.arriveBy,maxWaitMinutes:spec.maxWaitMinutes},limitations:[...LIMITATIONS],config:{...CONFIG}};
  if(spec.unsupported)return {...base,status:'unsupported',reason:!spec.buses?'도보만 있는 경로는 운행관측 모형 대상이 아닙니다.':'지원하지 않는 구간 또는 4회 초과 버스 탑승이 포함돼 있습니다.'};
  const today=localDate(time),dates=[...allDates].filter(d=>d<=CONFIG.trainingCutoff&&d<spec.serviceDate&&d<today&&dayType(d)===dayType(spec.serviceDate)).sort();
  const replayRows=dates.map(date=>replay(spec,date,pairs)),training=fit(replayRows),evaluation=evaluateChronologically(replayRows);
  const fingerprint=hash({config:CONFIG,structure:spec.structure,departureSeconds:spec.departureSeconds,deadlineSeconds:spec.deadlineSeconds,maxWaitMinutes:spec.maxWaitMinutes,rows:replayRows});
  return {...base,status:training.probability===null?'insufficient_data':'ready',probability:training.probability,reason:training.probability===null?'같은 요일 유형의 판정 가능한 과거 관측이 최소 3일보다 적습니다.':null,training:{...training,dayType:dayType(spec.serviceDate),cutoff:CONFIG.trainingCutoff,queryDayExcluded:spec.serviceDate,fingerprint,fetchedSourceRows:sourceRows,fetchedExternalRows:externalRows,sourceRowInterpretation:'스캔한 원천 행수이며 학습 표본수는 sampleDays/dates입니다. 외부 시험 행도 파일 스캔 수에는 포함될 수 있습니다.',rejectedEndpointGroups:rejected,externalSource:{...extraMeta}},evaluation,evidenceBasis:`동일 노선열·승하차 지점의 과거 실제 통과시각을 날짜별로 공동 재생했습니다. 성공 ${training.successDays}일 / 판정 ${training.sampleDays}일, 미판정 ${training.unknownDays}일. Beta(1,1) 평활, 학습상한 ${CONFIG.trainingCutoff}, 조회일 이후 제외.`,replayRows};
 }
 function replayObserved(input,date){
  const {spec,pairs}=prepare(input);
  if(spec.unsupported)return {serviceDate:date,verdict:'unknown',reason:'unsupported_leg'};
  return replay(spec,date,pairs);
 }
 return {predict,replayObserved,status:()=>{external();return {modelVersion:MODEL_VERSION,config:{...CONFIG},externalSource:{...extraMeta},limitations:[...LIMITATIONS]};}};
}
module.exports={createJourneyReliability,specification,pairEvents,replay,fit,evaluateChronologically,MODEL_VERSION,CONFIG,LIMITATIONS};
