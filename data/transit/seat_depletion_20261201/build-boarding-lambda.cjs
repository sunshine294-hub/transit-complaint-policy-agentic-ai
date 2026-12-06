'use strict';
// 일반·마을버스 정류장별 "버스 1대당 평균 승차 인원" λ 표를 만든다(포아송 탑승 인원 예측용).
//   λ(정류장) = 2025 STCIS 정류장 일평균 승차(모든 노선 합) / GBIS 관측 일평균 출발 대수(같은 정류장, 모든 노선)
//   node data/transit/seat_depletion_20261201/build-boarding-lambda.cjs
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..');
const BOM=String.fromCharCode(0xFEFF);
function csv(file){const t=fs.readFileSync(file,'utf8').replace(BOM,'');const [h,...rows]=t.split(/\r?\n/).filter(Boolean);const k=h.split(',');return rows.map(l=>{const v=l.split(',');return Object.fromEntries(k.map((x,i)=>[x,v[i]]));});}
const stcis=csv(path.join(ROOT,'data/ridership/stcis_2025_hwaseong_suwon_bus_stop_daily_average.csv'));
const region=n=>n.startsWith('화성')?'화성':n.startsWith('수원')?'수원':null;
const byArs=new Map();for(const r of stcis){const g=region(r['시군구명']||'');if(!g||!r['모바일ID'])continue;const key=g+'|'+Number(r['모바일ID']);const b=Number(r['평균승차이용량']);if(!Number.isFinite(b))continue;byArs.set(key,(byArs.get(key)||0)+b);}
const stations=csv(path.join(ROOT,'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'));
const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
const days=db.prepare("select count(distinct service_date) n from observations where service_date>='2026-11-11'").get().n;
const dep=new Map(db.prepare("select stop_id,count(*) n from observations where service_date>='2026-11-11' group by stop_id").all().map(r=>[String(r.stop_id),r.n/days]));
const routes={};let matched=0,total=0;
for(const s of stations){
  total++;
  // GBIS 관측(출발 대수)은 만세구 안 정류장만 모든 노선을 담는다. 구 밖 정류장은 분모가 모자라 λ가 부풀므로 계산하지 않는다.
  if(s.mansegu_candidate_stop!=='1'){(routes[s.route_id]||(routes[s.route_id]={}))[s.stationSeq]={stop_id:s.stationId,name:s.stationName,lambda:null,reason:'outside_manse'};continue;}
  const g=region(s.regionName||'');const b=g&&s.mobileNo?byArs.get(g+'|'+Number(s.mobileNo)):undefined;const d=dep.get(String(s.stationId));
  const lambda=Number.isFinite(b)&&d>=1?b/d:null;if(lambda!==null)matched++;
  (routes[s.route_id]||(routes[s.route_id]={}))[s.stationSeq]={stop_id:s.stationId,name:s.stationName,daily_boardings:Number.isFinite(b)?b:null,daily_departures:d?Math.round(d*10)/10:null,lambda:lambda===null?null:Math.round(lambda*100)/100};
}
const out={generatedAt:new Date().toISOString(),method:'lambda = STCIS 2025 stop daily average boardings (all routes) / GBIS observed average daily departures at the stop (all routes, '+days+' days from 2026-11-11)',sources:['data/ridership/stcis_2025_hwaseong_suwon_bus_stop_daily_average.csv','data/followup/service/manse_route_registry_20261125/manse_route_stations.csv','dashboard/service/transit.sqlite observations'],observedDays:days,matchedRouteStops:matched,routeStops:total,routes};
fs.writeFileSync(path.join(__dirname,'boarding_lambda.json'),JSON.stringify(out));
const all=Object.values(routes).flatMap(r=>Object.values(r)).filter(x=>x.lambda!==null).map(x=>x.lambda).sort((a,b)=>a-b);
console.log(JSON.stringify({observedDays:days,matched,total,median:all[Math.floor(all.length/2)],p90:all[Math.floor(all.length*.9)],max:all[all.length-1]}));
