'use strict';
const SOURCE='https://www.gg.go.kr/opendata/openDataContent.do?gg_content_idx=11896&decodeIdx=5101';
const RULES={baseKrw:4800,baseMeters:1800,stepMeters:104,stepKrw:100,nightRate:0.3,effectiveFrom:'2023-07-01T04:00',checkedAt:'2026-12-01',sourceUrl:SOURCE};
function validate(input){
 for(const side of ['origin','destination']){const p=input?.[side];if(!p||typeof p.lat!=='number'||typeof p.lon!=='number'||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||p.lat<33||p.lat>39||p.lon<124||p.lon>132)throw Error('invalid_coordinates');}
 const time=String(input.departureAt||''),parsed=Date.parse(time+'+09:00');if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)||!Number.isFinite(parsed)||new Date(parsed+9*3600000).toISOString().slice(0,16)!==time)throw Error('invalid_departure');
 return {origin:{lat:input.origin.lat,lon:input.origin.lon},destination:{lat:input.destination.lat,lon:input.destination.lon},departureAt:time};
}
function distanceFare(meters,departureAt){
 if(!Number.isFinite(meters)||meters<0||departureAt<RULES.effectiveFrom)return null;
 const hour=Number(departureAt.slice(11,13)),night=hour>=23||hour<4;
 const base=RULES.baseKrw+Math.ceil(Math.max(0,meters-RULES.baseMeters)/RULES.stepMeters-1e-9)*RULES.stepKrw;
 return {status:'partial_estimate',distanceComponentKrw:Math.round(base*(night?1.3:1)),nightApplied:night,nightBasis:'departure_time_assumption',rateLabel:'화성 중형택시 가형 요율 가정',rules:RULES,excluded:['저속·정체 시간요금','시계외 할증','통행료·호출료'],finalFareKrw:null};
}
function createTaxiRouting({fetcher=fetch,baseUrl=process.env.MANSE_TAXI_OSRM_URL||'https://router.project-osrm.org',minIntervalMs=1100}={}){
 const reference=require('./taxi-reference.cjs').createTaxiReference();
 const cache=new Map(),inFlight=new Map();let queue=Promise.resolve(),nextAt=0;
 async function road(input){
  const key=[input.origin.lon,input.origin.lat,input.destination.lon,input.destination.lat].join('|');
  const hit=cache.get(key);if(hit&&Date.now()-hit.at<15*60000)return hit.value;
  if(inFlight.has(key))return inFlight.get(key);
  if(inFlight.size>=5)return {status:'unavailable',reason:'busy'};
  const task=queue.catch(()=>{}).then(async()=>{
   const delay=Math.max(0,nextAt-Date.now());if(delay)await new Promise(resolve=>setTimeout(resolve,delay));nextAt=Date.now()+minIntervalMs;
   try{
    const coords=`${input.origin.lon},${input.origin.lat};${input.destination.lon},${input.destination.lat}`;
    const url=new URL('/route/v1/driving/'+coords,baseUrl);url.searchParams.set('overview','false');url.searchParams.set('radiuses','200;200');
    const response=await fetcher(url,{headers:{'User-Agent':'ManseTransitResearch/1.0'},signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('upstream_http');const body=await response.json(),route=body.routes?.[0],points=body.waypoints;
    if(body.code!=='Ok'||!route||!Number.isFinite(route.distance)||!Number.isFinite(route.duration)||route.distance<0||route.duration<0||!Array.isArray(points)||points.length!==2||points.some(p=>!Number.isFinite(p.distance)||p.distance<0||p.distance>200))throw Error('no_road_route');
    const value={status:'estimate',distanceMeters:route.distance,rideMinutes:route.duration/60,endpointSnapMeters:points.map(p=>p.distance),queriedAt:new Date().toISOString(),source:'OSRM · OpenStreetMap 자동차 도로 경로',sourceUrl:'https://project-osrm.org/',trafficIncluded:false,waitMinutes:null,totalMinutes:null};
    cache.set(key,{at:Date.now(),value});if(cache.size>500)cache.delete(cache.keys().next().value);return value;
   }catch{return {status:'unavailable',reason:'road_route_unavailable',rideMinutes:null,distanceMeters:null,totalMinutes:null};}
  });
  queue=task;inFlight.set(key,task);try{return await task;}finally{inFlight.delete(key);}
 }
 return {async estimate(raw){const input=validate(raw),result=await road(input);return {...result,origin:input.origin,destination:input.destination,departureAt:input.departureAt,navigationReference:reference(input),fare:result.status==='estimate'?distanceFare(result.distanceMeters,input.departureAt):null};}};
}
module.exports={createTaxiRouting,distanceFare,validate,RULES};
