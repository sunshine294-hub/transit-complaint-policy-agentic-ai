'use strict';
// 수도권 통합요금(경기 공개 규칙, data/transit/fare_rules_20261128) 경로 요금 계산.
// 환승 묶음 요금 = 묶음 안 최고 기본요금 + 총 이용거리 추가요금(기본거리 10km, 좌석·직행·광역·순환 포함 시 30km, 5km마다 100원, 성인).
// 일반형 단독 1회 탑승은 노선별 단일요금/거리비례 여부가 미확인이라 범위(기본요금 ~ +최대 700원)로 낸다.
const fs=require('node:fs'),path=require('node:path');
const DIR=path.join(__dirname,'..','..','data','transit','fare_rules_20261128');
const LONG_BASE_TYPES=new Set([11,12,14,16,21,22]);
function readCsv(file){const [head,...lines]=fs.readFileSync(file,'utf8').replace(/^\u{FEFF}/u,'').split(/\r?\n/).filter(Boolean);const cols=head.split(',');return lines.map(l=>{const v=l.split(',');return Object.fromEntries(cols.map((c,i)=>[c,v[i]]));});}
function loadFareTables(dir=DIR){
  const rules=JSON.parse(fs.readFileSync(path.join(dir,'published_fare_rules.json'),'utf8'));
  const base=new Map();
  for(const r of readCsv(path.join(dir,'route_base_fare_crosswalk.csv'))){const v=Number(r.base_fare_krw);base.set([r.route_id,r.age_group,r.payment].join('|'),{fare:Number.isFinite(v)&&r.base_fare_krw!==''?v:null,type:Number(r.route_type_code)});}
  return {rules,base};
}
// legs: [{routeId, routeType?, distanceKm, boardSeconds, alightSeconds}] (버스 구간만, 시간순)
function journeyFare(legs,{age='adult',payment='transport_card'}={},tables){
  const {rules,base}=tables,tr=rules.transfer_eligibility,dr=rules.distance_rules;
  const shapeBased=legs.length>0&&legs.every(l=>l.distanceBasis==='route_shape'||l.distanceBasis==='route_shape_interpolated');
  const conditions=['교통카드 승하차 모두 태그','조조·지원·화성시 무상교통 등 개인 할인 미적용',shapeBased?'과금거리는 공식 노선 형상을 따라 잰 거리(경기 BMS 정산거리 대비 중앙 오차 0.4%)':'과금거리는 정류장 좌표를 이은 거리로 근사'];
  if(!legs.length)return {status:'none',minKrw:0,maxKrw:0,chains:[],conditions};
  const info=legs.map(l=>{const b=base.get([l.routeId,age,payment].join('|'));return {...l,base:b?.fare??null,type:l.routeType??b?.type??null};});
  if(info.some(l=>!Number.isFinite(l.distanceKm)||l.distanceKm<0))return {status:'unknown',minKrw:null,maxKrw:null,reason:'유효한 구간 거리 미확보',chains:[],conditions};
  if(info.some(l=>l.base===null))return {status:'unknown',minKrw:null,maxKrw:null,reason:'기본요금 미확정 노선 포함(유형50 화성도시형·공항 등)',unknownRoutes:info.filter(l=>l.base===null).map(l=>l.routeId),chains:[],conditions};
  // 환승 묶음 나누기
  const chains=[];let cur=[];
  for(const l of info){
    const prev=cur.at(-1);
    let ok=payment==='transport_card'&&prev&&cur.length<=tr.maximum_transfers;
    if(ok){const gap=(l.boardSeconds-prev.alightSeconds)/60,h=Math.floor((l.boardSeconds%86400)/3600),night=h>=21||h<7;ok=gap>=0&&gap<=(night?tr.night_window_minutes:tr.day_window_minutes)&&l.routeId!==prev.routeId;}
    if(!ok&&cur.length){chains.push(cur);cur=[];}
    cur.push(l);
  }
  chains.push(cur);
  let min=0,max=0,distanceSensitive=false;const out=[];
  for(const c of chains){
    const top=Math.max(...c.map(l=>l.base)),km=c.reduce((s,l)=>s+l.distanceKm,0);
    const step=(over,cap)=>{const v=over>0?Math.ceil(over/dr.ordinary_distance_fare_step_km-1e-9)*dr.adult_distance_step_krw:0;return cap==null?v:Math.min(v,cap);};
    let lo,hi,mode;
    if(c.length===1){
      const t=c[0].type;
      if(t===13){mode='single_ordinary_flat_or_distance';lo=top;hi=top+step(km-dr.ordinary_distance_fare_single_trip_base_km,dr.ordinary_single_trip_adult_maximum_surcharge_krw);}
      else if(t===16){mode='single_circulation_distance';lo=hi=top+step(km-dr.seat_express_circulation_transfer_base_km,dr.ordinary_single_trip_adult_maximum_surcharge_krw);}
      else {mode='single_flat';lo=hi=top;}
    }else{
      const baseKm=c.some(l=>LONG_BASE_TYPES.has(l.type))?dr.seat_express_circulation_transfer_base_km:dr.ordinary_transfer_base_km;
      mode='transfer_chain';lo=hi=top+step(km-baseKm,null);
    }
    if(c.length>1||c[0].type===13||c[0].type===16)distanceSensitive=true;
    if(age!=='adult'&&hi>top){conditions.push('청소년·어린이 거리 추가요금 단가는 지역별 규칙이 엇갈려 성인 단가를 상한으로 둠');lo=top;}
    min+=lo;max+=hi;out.push({routes:c.map(l=>l.routeId),distanceKm:+km.toFixed(1),baseFareKrw:top,mode,minKrw:lo,maxKrw:hi});
  }
  const verifiedDistance=info.every(l=>l.distanceVerified===true);
  if(distanceSensitive&&!verifiedDistance)conditions.push(shapeBased?'정산거리 자체는 아님: 5km 요금 구간 경계 근처에서는 실제 결제액과 100원 차이가 날 수 있음':'공식 과금거리 미확보: 표시 금액·범위는 거리 근사에 따른 계산이며 실제 결제액의 상하한을 보장하지 않음');
  return {status:min===max?(distanceSensitive&&!verifiedDistance?'estimate':'computed'):'range',minKrw:min,maxKrw:max,age,payment,chains:out,distanceSensitive,distanceVerified:verifiedDistance,distanceBasis:verifiedDistance?'verified_fare_distance':shapeBased?(info.some(l=>l.distanceBasis==='route_shape_interpolated')?'route_shape_interpolated':'route_shape'):'stop_coordinate_estimate',conditions:[...new Set(conditions)]};
}
module.exports={loadFareTables,journeyFare};
