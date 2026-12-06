'use strict';
// Stored evidence is deliberately separate from routing labels and live TTLs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {csv,ROOT}=require('./build-db.cjs');
const FILES={fares:'data/transit/fare_rules_20261128/route_base_fare_crosswalk.csv',rules:'data/transit/fare_rules_20261128/published_fare_rules.json',seats:'data/transit/capacity_alternatives_20261128/archived_remaining_seats.csv',density:'data/transit/capacity_alternatives_20261128/h404_density_raw_events.csv',codebook:'data/transit/capacity_alternatives_20261128/discovery/density_public_past_ui_codebook.json',demand:'data/transit/capacity_alternatives_20261128/station_demand_intensity_scenarios.csv',snapshots:'data/transit/current_capacity_20261128/current_capacity.csv',locations:'data/transit/current_measurement_audit_20261128/independent_location_snapshot.csv',durations:'data/transit/schedule_alternatives_20261128/updated_through_20261126/historical_anchor_duration_quantiles.csv',evaluation:'data/transit/schedule_alternatives_20261128/updated_through_20261126/integration_summary.json'};
const numeric=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))?Number(value):null;
const count=value=>{const n=numeric(value);return Number.isInteger(n)&&n>=0?n:null;};
const dayType=date=>{const day=new Date(date+'T12:00:00Z').getUTCDay();return day===0?'sunday':day===6?'saturday':'weekday';};
function createJourneyEvidence({root=ROOT,now=()=>Date.now()}={}){
 const sources=[],unavailable=[];
 function read(key,json=false){const relative=FILES[key];try{const raw=fs.readFileSync(path.join(root,relative),'utf8');sources.push({key,path:relative,sha256:crypto.createHash('sha256').update(raw).digest('hex')});return json?JSON.parse(raw):csv(raw);}catch(error){if(error.code!=='ENOENT')throw error;unavailable.push(relative);return json?{}:[];}}
 const fares=read('fares'),rules=read('rules',true),seats=read('seats'),density=read('density'),codebook=read('codebook',true),demand=read('demand'),snapshots=read('snapshots'),locations=read('locations'),durations=read('durations'),evaluation=read('evaluation',true);
 const labels=new Map((codebook.mapping||[]).map(r=>[String(r.raw_density_code),r.public_ui_label||null]));
 const fareMap=new Map(fares.map(r=>[[r.route_id,r.age_group,r.payment].join('|'),r]));
 function source(key){return sources.find(s=>s.key===key)||{key,path:FILES[key],sha256:null};}
 function fareFor(buses,input,routeFare){
  const profile={ageGroup:input.fareProfile?.ageGroup||'adult',payment:input.fareProfile?.payment||'transport_card',standardUndiscounted:input.fareProfile?.standardUndiscounted!==false};
  const conditions=['표준 요금 참고조건이며 이용자 자격을 확인한 최종 견적이 아닙니다.','조조·지원·기타 할인 미적용','환승 전체 통행은 별도 정산 필요'];
  const legBaseFares=buses.map(b=>{const r=fareMap.get([b.routeId,profile.ageGroup,profile.payment].join('|'));return {routeId:b.routeId,routeName:b.routeName||r?.route_name||b.routeId,baseFareKrw:numeric(r?.base_fare_krw),standardSingleFareKrw:numeric(r?.standard_single_trip_fare_krw),chargingMode:r?.single_trip_charging_mode||'unknown',routeType:r?.route_type_code||null,sourceUrl:r?.fare_source_url||null,checkedDate:r?.fare_table_checked_date||null};});
  const common={profile,conditions,legBaseFares,source:source('fares'),rulesSource:source('rules'),finalFareKrw:null,calculationSource:'legacy_fallback'};
  if(routeFare!==null&&routeFare!==undefined){
   const recognized=['none','computed','estimate','range','unknown'].includes(routeFare.status);
   const valid=recognized&&routeFare.status!=='unknown'&&Number.isFinite(routeFare.minKrw)&&Number.isFinite(routeFare.maxKrw)&&routeFare.minKrw>=0&&routeFare.maxKrw>=routeFare.minKrw;
   const conditions=[...common.conditions.filter(c=>c!=='환승 전체 통행은 별도 정산 필요'),...(Array.isArray(routeFare.conditions)?routeFare.conditions:[])];
   if(routeFare.distanceSensitive&&routeFare.distanceVerified!==true)conditions.push('공식 과금거리 미검증: 금액과 범위는 추정이며 실제 결제액의 상하한을 보장하지 않습니다.');
   const chains=Array.isArray(routeFare.chains)?routeFare.chains:[];
   for(const [index,chain] of chains.entries()){
    const names=(chain.routes||[]).map(id=>buses.find(b=>b.routeId===id)?.routeName||id).join(' → ');
    const amount=Number.isFinite(chain.minKrw)&&Number.isFinite(chain.maxKrw)?(chain.minKrw===chain.maxKrw?String(chain.minKrw):chain.minKrw+'~'+chain.maxKrw)+'원 참고':'금액 미확인';
    conditions.push('요금 묶음 '+(index+1)+': '+names+' · '+(chain.mode==='transfer_chain'?'통합환승':'단독 결제')+' · '+amount);
   }
   if(buses.length>1)conditions.push('환승 할인은 승하차 태그·허용시간·동일노선 재승차 제외 등 적용 조건을 충족할 때만 유효합니다.');
   return {...common,calculationSource:'routing_fare_engine',status:valid?routeFare.status:'unknown',lowerKrw:valid?routeFare.minKrw:null,upperKrw:valid?routeFare.maxKrw:null,reason:valid?null:(routeFare.reason||'경로 요금 미확정'),distanceBasis:routeFare.distanceBasis||null,distanceVerified:routeFare.distanceVerified===true,distanceSensitive:routeFare.distanceSensitive===true,chains:Array.isArray(routeFare.chains)?routeFare.chains:[],profile:{...profile,ageGroup:routeFare.age||profile.ageGroup,payment:routeFare.payment||profile.payment},conditions:[...new Set(conditions)]};
  }
  if(!buses.length)return {...common,status:'walking_only',lowerKrw:0,upperKrw:0};
  if(buses.length!==1)return {...common,status:'transfer_pricing_unknown',lowerKrw:null,upperKrw:null};
  const first=legBaseFares[0];
  if(!profile.standardUndiscounted)return {...common,status:'concession_pricing_unknown',lowerKrw:null,upperKrw:null};
  if(first.routeId==='233000378'&&profile.ageGroup==='adult'&&profile.payment==='transport_card'&&rules.conditional_adult_card_h404_bounds){const bounds=rules.conditional_adult_card_h404_bounds;return {...common,status:'conditional_range',baseFareKrw:first.baseFareKrw,lowerKrw:bounds.lower_krw,upperKrw:bounds.upper_krw,conditions:[...conditions,'성인 교통카드·버스 1회·무환승','H404 과금방식·과금거리 미확인에 따른 범위이며 특정 구간 확정요금이 아닙니다.']};}
  if(first.standardSingleFareKrw!==null)return {...common,status:'conditional_standard_single',baseFareKrw:first.baseFareKrw,lowerKrw:first.standardSingleFareKrw,upperKrw:first.standardSingleFareKrw,conditions:[...conditions,'버스 1회·무환승 단독통행 표준조건']};
  return {...common,status:first.baseFareKrw===null?'unmapped_route_type':'base_only_total_unknown',baseFareKrw:first.baseFareKrw,lowerKrw:null,upperKrw:null};
 }
 function snapshotFor(row,kind='station_candidate'){
  const capturedAt=row.response_at_kst||null,stamp=Date.parse(capturedAt),ageSeconds=Number.isFinite(stamp)?Math.max(0,(now()-stamp)/1000):null;
  const remainingSeats=count(row.remaining_seats),crowdingCategory=count(kind==='station_candidate'?row.crowding_category:row.crowded_code);
  return {kind,status:ageSeconds===null?'snapshot_time_unknown':ageSeconds>60?'expired_snapshot':'collected_snapshot',routeId:row.route_id,routeName:row.route_name,stationId:row.station_id,stopSequence:count(kind==='station_candidate'?row.catalog_stop_sequence:row.station_sequence),candidateIndex:kind==='station_candidate'?count(row.candidate_index):null,capturedAt,providerQueryTime:row.provider_query_time||null,sensorMeasurementAt:null,ageSeconds,remainingSeats,crowdingCategory:crowdingCategory>=1&&crowdingCategory<=4?crowdingCategory:null,crowdingLabel:row.crowding_label||({1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'}[crowdingCategory]||null),predictMinutes:kind==='station_candidate'?numeric(row.predict_minutes):null,seatStatus:row.seat_status||null,source:source(kind==='station_candidate'?'snapshots':'locations'),usableForRouting:false,boardingGuaranteed:false,measurementScope:'수집 시점의 제공처 응답이며 현재값·현장 실측·도착 후 승차 보장이 아닙니다.'};
 }
 const validSnapshots=snapshots.filter(r=>r.prediction_present==='1'&&(count(r.remaining_seats)!==null||[1,2,3,4].includes(count(r.crowding_category))));
 function getSnapshots(routeIds,stationId=null,sequence=null){
  const selected=validSnapshots.filter(r=>routeIds.has(r.route_id)&&(!stationId||r.station_id===stationId)&&(sequence===null||Number(r.catalog_stop_sequence)===sequence));
  const latest=new Map();
  for(const row of selected){const key=[row.route_id,row.station_id,row.catalog_stop_sequence,row.candidate_index].join('|');const old=latest.get(key);if(!old||Date.parse(row.response_at_kst)>Date.parse(old.response_at_kst))latest.set(key,row);}
  return [...latest.values()].map(r=>snapshotFor(r));
 }
 function historicalFor(leg,date){
  const hour=Number.isFinite(leg.departureSeconds)?Math.floor(leg.departureSeconds/3600)%24:null;
  const matches=r=>r.route_id===leg.routeId&&r.station_id===leg.fromStopId&&Number(r.stop_sequence)===leg.fromSequence&&r.service_date===date&&(hour===null||Number(r.clock_hour)===hour);
  const numericSeats=seats.filter(matches).map(r=>count(r.remaining_seats)).filter(v=>v!==null),rawCodes=density.filter(matches),counts=new Map();
  for(const row of rawCodes){const label=labels.get(row.density_raw);if(!label)continue;counts.set(row.density_raw,(counts.get(row.density_raw)||0)+1);}
  return {status:numericSeats.length||rawCodes.length?'historical_observation':'not_observed',serviceDate:date,clockHour:hour,stationId:leg.fromStopId,stopSequence:leg.fromSequence,seatSampleCount:numericSeats.length,seatMinimum:numericSeats.length?Math.min(...numericSeats):null,seatMaximum:numericSeats.length?Math.max(...numericSeats):null,crowdingSampleCount:rawCodes.length,crowdingDistribution:[...counts].map(([code,n])=>({rawCode:Number(code),label:labels.get(code),eventCount:n})),currentRemainingSeats:null,currentWaitingPeople:null,seatSource:source('seats'),crowdingSource:source('density'),codebookSource:source('codebook'),scope:'같은 운행일·승차 정류장 순번·시간대의 과거 제공값이며 개별 탑승 편의 좌석이나 현재값이 아닙니다.'};
 }
 function durationFor(leg,date){
  const rows=leg.routeId==='233000378'?durations.filter(r=>r.day_type===dayType(date)&&Number(r.from_sequence)>=leg.fromSequence&&Number(r.to_sequence)<=leg.toSequence):[];
  return {status:rows.length?'historical_reference':'not_available',segments:rows.map(r=>({fromSequence:Number(r.from_sequence),toSequence:Number(r.to_sequence),fromName:r.from_stop_name,toName:r.to_stop_name,sampleCount:Number(r.sample_count),sampleDays:Number(r.sample_day_count),sampleDates:r.sample_dates.split('|'),p10Minutes:Number(r.p10_minutes),p50Minutes:Number(r.p50_minutes),p90Minutes:Number(r.p90_minutes),referenceStatus:r.reference_status})),source:source('durations'),evaluationSource:source('evaluation'),validation:evaluation.weekday_holdout?.find(r=>r.segment_kind==='anchor')||null,scope:'과거 하루 전체 직접 구간 분포입니다. 구간 분위수를 합산하거나 현재 경로의 예상 도착시각·신뢰구간으로 쓰지 않습니다.'};
 }
 function demandFor(leg,date){
  const hour=Number.isFinite(leg.departureSeconds)?Math.floor(leg.departureSeconds/3600)%24:null;
  const rows=demand.filter(r=>r.station_id===leg.fromStopId&&r.service_date===date&&(hour===null||Number(r.hour)===hour));
  return {status:rows.length?'historical_station_intensity':'not_observed',observedQueuePeople:null,rows:rows.map(r=>({serviceDate:r.service_date,hour:Number(r.hour),stationName:r.station_name,observedHourBoardings:numeric(r.observed_hour_boardings),recordedDepartures:numeric(r.observed_departures),supplyCoverageStatus:r.supply_coverage_status,uniform15MinuteScenario:numeric(r.uniform_boarding_scenario_15min),uniform30MinuteScenario:numeric(r.uniform_boarding_scenario_30min)})),source:source('demand'),scope:'정류장 전체노선 승차량과 균등 승차강도 가정입니다. 실제 대기열·현재 도착률·H404 대기인원으로 해석하지 않습니다.'};
 }
 function enrich(result,input={}){
  const date=result.serviceDate||String(input.departureAt||'').slice(0,10),routeIds=new Set(input.routeId?[String(input.routeId)]:[]);
  const journeys=(result.journeys||[]).map((journey,index)=>{
   const buses=(journey.legs||[]).filter(l=>l.type==='bus');for(const leg of buses)routeIds.add(leg.routeId);
   return {index,fare:fareFor(buses,input,journey.fare),legs:buses.map(leg=>({routeId:leg.routeId,fromStopId:leg.fromStopId,fromSequence:leg.fromSequence,historicalCapacity:historicalFor(leg,date),collectedSnapshot:{status:'stored_snapshots_not_current',candidates:getSnapshots(new Set([leg.routeId]),leg.fromStopId,leg.fromSequence)},durationReference:durationFor(leg,date),demandReference:demandFor(leg,date)}))};
  });
  if(!routeIds.size)for(const stop of result.nearbyStops||[])for(const route of stop.routes||[])routeIds.add(route.route_id);
  const collectedSnapshots=getSnapshots(routeIds),routeLocationSnapshots=locations.filter(r=>routeIds.has(r.route_id)&&(count(r.remaining_seats)!==null||[1,2,3,4].includes(count(r.crowded_code)))).map(r=>snapshotFor(r,'route_location'));
  // Mutate only the separate evidence envelope. Scalar routing metrics stay untouched.
  result.supplementalEvidence={status:'stored_evidence',fareAssumption:'별도 지정이 없으면 성인 교통카드·표준요금·할인 미적용을 참고조건으로 사용하며 최종요금은 확정하지 않습니다.',journeys,collectedSnapshots,routeLocationSnapshots,demandCoverage:{rowCount:demand.length,stationCount:new Set(demand.map(r=>r.station_id)).size,serviceDates:[...new Set(demand.map(r=>r.service_date))].sort(),source:source('demand'),scope:'정류장 전체노선 승차량과 균등 승차강도 시나리오입니다. 정확한 운행일·정류장 ID·시간대가 일치하는 경우만 연결하며, 이름·인근 위치·가까운 날짜로 결합하거나 H404 경로에 배분하지 않습니다.'},sources,unavailableSources:unavailable,waitingPeople:null,limitations:['스냅샷은 수집시각의 보관값이며 실시간 TTL을 새로 부여하지 않았습니다.','좌석 0 또는 혼잡범주만으로 승차불가·만석 우회를 결정하지 않습니다.','실제 정류장 대기인원은 미확보이며 대체 승차강도와 분리합니다.','다중 승차의 기본요금을 단순 합산하지 않으며 환승 총액은 미확인입니다.']};return result;
 }
 return {enrich,sources};
}
module.exports={createJourneyEvidence,FILES};
