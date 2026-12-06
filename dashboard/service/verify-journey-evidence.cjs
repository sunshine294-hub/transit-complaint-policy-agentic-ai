'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {ROOT,csv}=require('./build-db.cjs');
const {createJourneyEvidence,FILES}=require('./journey-evidence.cjs');
const evidence=createJourneyEvidence({now:()=>Date.parse('2026-11-28T08:00:00+09:00')});
const h404={type:'bus',routeId:'233000378',routeName:'H404',fromStopId:'233000297',toStopId:'201000592',fromSequence:1,toSequence:61,departureSeconds:28860,arrivalSeconds:33360};
const result=(legs=[h404],date='2026-11-24')=>({serviceDate:date,status:'ok',journeys:[{fare:null,remainingSeats:null,waitingPeople:null,legs}]});
let checks=0;
const sample=result(),same=evidence.enrich(sample,{routeId:'233000378'});assert.equal(same,sample);assert.equal(sample.journeys[0].fare,null);assert.equal(sample.journeys[0].remainingSeats,null);assert.equal(sample.journeys[0].waitingPeople,null);checks++;
const extra=sample.supplementalEvidence;
assert.equal(extra.journeys[0].fare.status,'conditional_range');assert.equal(extra.journeys[0].fare.lowerKrw,1650);assert.equal(extra.journeys[0].fare.upperKrw,2350);assert.equal(extra.journeys[0].fare.finalFareKrw,null);checks++;
assert.equal(extra.journeys[0].legs[0].durationReference.segments.length,2);assert(extra.journeys[0].legs[0].durationReference.segments.every(s=>s.p10Minutes<=s.p50Minutes&&s.p50Minutes<=s.p90Minutes));assert.equal(extra.journeys[0].legs[0].durationReference.validation.test_service_date,'2026-11-26');checks++;
const hHistorical=extra.journeys[0].legs[0].historicalCapacity;assert(hHistorical.crowdingSampleCount>0);assert(hHistorical.crowdingDistribution.some(s=>s.label==='여유'));assert.equal(hHistorical.seatSampleCount,0);assert.equal(hHistorical.currentRemainingSeats,null);checks++;
const unknown={status:'unknown',serviceDate:'2026-11-28',journeys:[],nearbyStops:[]};evidence.enrich(unknown,{routeId:'233000378'});const snapshot=unknown.supplementalEvidence;assert(snapshot.collectedSnapshots.length>0);assert(snapshot.collectedSnapshots.every(s=>s.remainingSeats===null&&s.crowdingCategory===1&&s.status==='expired_snapshot'&&!s.usableForRouting&&!s.boardingGuaranteed));assert.equal(snapshot.routeLocationSnapshots.length,4);checks++;
assert(snapshot.collectedSnapshots.every(s=>s.capturedAt.startsWith('2026-11-28T07:')&&s.sensorMeasurementAt===null));assert(snapshot.routeLocationSnapshots.every(s=>s.crowdingLabel==='여유'&&s.remainingSeats===null));checks++;
const transfer=result([h404,{...h404,routeId:'200000008'}]);evidence.enrich(transfer,{});assert.equal(transfer.supplementalEvidence.journeys[0].fare.status,'transfer_pricing_unknown');assert.equal(transfer.supplementalEvidence.journeys[0].fare.lowerKrw,null);assert.equal(transfer.supplementalEvidence.journeys[0].fare.upperKrw,null);checks++;
const youth=result();evidence.enrich(youth,{fareProfile:{ageGroup:'youth',payment:'transport_card'}});assert.notEqual(youth.supplementalEvidence.journeys[0].fare.status,'conditional_range');assert.equal(youth.supplementalEvidence.journeys[0].fare.lowerKrw,null);checks++;
const unmapped=result([{...h404,routeId:'unknown_route'}]);evidence.enrich(unmapped,{});assert.equal(unmapped.supplementalEvidence.journeys[0].fare.status,'unmapped_route_type');assert.equal(unmapped.supplementalEvidence.journeys[0].fare.baseFareKrw,null);checks++;
const base=csv(fs.readFileSync(path.join(ROOT,FILES.fares),'utf8')).find(r=>r.standard_single_trip_fare_krw&&r.age_group==='adult'&&r.payment==='transport_card');
const fixed=result([{...h404,routeId:base.route_id}]);evidence.enrich(fixed,{});assert.equal(fixed.supplementalEvidence.journeys[0].fare.status,'conditional_standard_single');assert.equal(fixed.supplementalEvidence.journeys[0].fare.lowerKrw,Number(base.standard_single_trip_fare_krw));assert.equal(fixed.journeys[0].fare,null);checks++;
const seatRow=csv(fs.readFileSync(path.join(ROOT,FILES.seats),'utf8'))[0];const seatResult=result([{...h404,routeId:seatRow.route_id,fromStopId:seatRow.station_id,fromSequence:Number(seatRow.stop_sequence),departureSeconds:Number(seatRow.clock_hour)*3600}],seatRow.service_date);evidence.enrich(seatResult,{});const historical=seatResult.supplementalEvidence.journeys[0].legs[0].historicalCapacity;assert(historical.seatSampleCount>0);assert(historical.seatMinimum<=Number(seatRow.remaining_seats));assert.equal(seatResult.journeys[0].remainingSeats,null);checks++;
const demandRow=csv(fs.readFileSync(path.join(ROOT,FILES.demand),'utf8')).find(r=>r.observed_hour_boardings!==''&&Number(r.observed_hour_boardings)>0);const demandResult=result([{...h404,fromStopId:demandRow.station_id,departureSeconds:Number(demandRow.hour)*3600}],demandRow.service_date);evidence.enrich(demandResult,{});const demand=demandResult.supplementalEvidence.journeys[0].legs[0].demandReference;assert.equal(demand.status,'historical_station_intensity');assert.equal(demand.rows[0].observedHourBoardings,Number(demandRow.observed_hour_boardings));assert.equal(demand.observedQueuePeople,null);assert.equal(demandResult.journeys[0].waitingPeople,null);checks++;
const demandSource=csv(fs.readFileSync(path.join(ROOT,FILES.demand),'utf8'));assert.equal(extra.demandCoverage.rowCount,demandSource.length);assert.equal(extra.demandCoverage.stationCount,new Set(demandSource.map(r=>r.station_id)).size);assert.deepEqual(extra.demandCoverage.serviceDates,[...new Set(demandSource.map(r=>r.service_date))].sort());assert.equal(extra.journeys[0].legs[0].demandReference.status,'not_observed');assert(extra.demandCoverage.scope.includes('정확한 운행일·정류장 ID·시간대'));checks++;
assert(extra.sources.every(s=>/^[a-f0-9]{64}$/.test(s.sha256)));for(const term of ['vehicle_token','vehId','plateNo'])assert.equal(JSON.stringify(extra).includes(term),false);checks++;
const blank=createJourneyEvidence({root:path.join(ROOT,'tmp','absent-evidence-directory')});const noFiles=result();blank.enrich(noFiles,{});assert.equal(noFiles.supplementalEvidence.unavailableSources.length,Object.keys(FILES).length);assert.equal(noFiles.supplementalEvidence.journeys[0].fare.status,'unmapped_route_type');checks++;

const {journeyFare}=require('./fare.cjs');
const engineTables={rules:JSON.parse(fs.readFileSync(path.join(ROOT,FILES.rules),'utf8')),base:new Map([['233000378|adult|transport_card',{fare:1650,type:13}],['200000008|adult|transport_card',{fare:3200,type:11}]])};
const engineLeg=(routeId,distanceKm,boardSeconds=36000)=>({routeId,distanceKm,boardSeconds,alightSeconds:boardSeconds+600});
const computedTransfer=journeyFare([engineLeg('233000378',17),engineLeg('200000008',14,37200)],{},engineTables);
assert.equal(computedTransfer.status,'estimate');
const engineResult=result([h404,{...h404,routeId:'200000008'}]);engineResult.journeys[0].fare=computedTransfer;
const beforeEngine=JSON.stringify(engineResult.journeys[0]);evidence.enrich(engineResult,{});
const envelope=engineResult.supplementalEvidence.journeys[0].fare;
assert.equal(envelope.calculationSource,'routing_fare_engine');assert.equal(envelope.status,'estimate');assert.equal(envelope.lowerKrw,computedTransfer.minKrw);assert.equal(envelope.upperKrw,computedTransfer.maxKrw);assert.equal(envelope.finalFareKrw,null);assert.deepEqual(envelope.chains,computedTransfer.chains);assert.equal(JSON.stringify(engineResult.journeys[0]),beforeEngine);
assert(envelope.conditions.some(c=>c.includes('요금 묶음 1')&&c.includes('통합환승')));assert(envelope.conditions.some(c=>c.includes('동일노선 재승차')));assert(envelope.conditions.some(c=>c.includes('개인 할인')));assert(envelope.conditions.some(c=>c.includes('과금거리 미검증')));assert(!envelope.conditions.includes('환승 전체 통행은 별도 정산 필요'));checks++;
const engineRange=result();engineRange.journeys[0].fare=journeyFare([engineLeg('233000378',17)],{},engineTables);evidence.enrich(engineRange,{});
const rangeEnvelope=engineRange.supplementalEvidence.journeys[0].fare;assert.equal(rangeEnvelope.status,'range');assert.equal(rangeEnvelope.distanceVerified,false);assert.equal(rangeEnvelope.finalFareKrw,null);checks++;
const engineUnknown=result();engineUnknown.journeys[0].fare={status:'unknown',minKrw:null,maxKrw:null,reason:'구간 거리 계산 불가'};evidence.enrich(engineUnknown,{});
const unknownEnvelope=engineUnknown.supplementalEvidence.journeys[0].fare;assert.equal(unknownEnvelope.status,'unknown');assert.equal(unknownEnvelope.lowerKrw,null);assert.equal(unknownEnvelope.upperKrw,null);assert.equal(unknownEnvelope.finalFareKrw,null);assert.equal(unknownEnvelope.reason,'구간 거리 계산 불가');checks++;
const invalidEngine=result();invalidEngine.journeys[0].fare={status:'computed',minKrw:NaN,maxKrw:0};evidence.enrich(invalidEngine,{});assert.equal(invalidEngine.supplementalEvidence.journeys[0].fare.status,'unknown');checks++;
const fixedEngine=result([{...h404,routeId:'200000008'}]);fixedEngine.journeys[0].fare=journeyFare([engineLeg('200000008',20)],{},engineTables);evidence.enrich(fixedEngine,{});assert.equal(fixedEngine.supplementalEvidence.journeys[0].fare.status,'computed');assert.equal(fixedEngine.supplementalEvidence.journeys[0].fare.finalFareKrw,null);checks++;
assert.equal(extra.journeys[0].fare.calculationSource,'legacy_fallback');checks++;
// Both production UI formatters consume the mapped evidence envelope.
const vm=require('node:vm'),ui={window:{}};vm.createContext(ui);vm.runInContext(fs.readFileSync(path.join(ROOT,'vulnerability_map','journey-panel.js'),'utf8'),ui);
require(path.join(ROOT,'vulnerability_map','ai-agent.js'));const buddy=globalThis.BuddyAgent;
for(const [f,pattern] of [[envelope,/거리 미검증 추정/],[rangeEnvelope,/거리 미검증 추정/],[unknownEnvelope,/미확인/],[fixedEngine.supplementalEvidence.journeys[0].fare,/표준조건 참고/]]){
 const res={supplementalEvidence:{journeys:[{index:0,fare:f}]}},display=buddy.fareOf(res,0);
 assert.match(ui.window.ManseJourneyFare.label(f),pattern);assert.match(display.text,pattern);assert.match(ui.window.ManseJourneyFare.conditions(f),/할인/);assert(display.conditions.some(c=>c.includes('할인')));checks++;
}
assert(Number.isNaN(buddy.fareOf({supplementalEvidence:{journeys:[{index:0,fare:envelope}]}},0).low),'미검증 거리로 최저 요금 판정하지 않음');checks++;

console.log(JSON.stringify({passed:true,checks,sources:extra.sources.length,scope:'stored fare envelopes, exact dated stop/hour historical evidence, archived snapshot separation, direct duration references, null queue and scalar metric preservation'}));
