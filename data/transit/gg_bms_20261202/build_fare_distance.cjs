'use strict';
// BMS 노선 경유정류소의 확정거리(DCSN_DSTN, 요금 정산 거리)를 현재 노선 정류장 순서(transit.sqlite route_stops)와 맞춰 본다.
// 정류장 ID 순서가 현재와 완전히 같은 노선은 'matched'. 다르면 'sequence_mismatch'이지만, 경로 계산은 탑승~하차 사이의
// 경로 요금은 이 값을 직접 쓰지 않고 노선 형상 거리의 검증 기준으로만 쓴다(dashboard/service/verify-route-distance.cjs). 2022~2023 등록 자료다.
// 실행: node --no-warnings data/transit/gg_bms_20261202/build_fare_distance.cjs
const fs=require('node:fs'),path=require('node:path');const {DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..');
const rows=JSON.parse(fs.readFileSync(path.join(__dirname,'bms_route_stations_manse157.json'),'utf8'));
const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
const cur=new Map();for(const r of db.prepare('select route_id,stop_sequence,stop_id from route_stops order by route_id,stop_sequence').all()){if(!cur.has(r.route_id))cur.set(r.route_id,[]);cur.get(r.route_id).push(String(r.stop_id));}
const names=new Map(db.prepare('select route_id,name from routes').all().map(r=>[r.route_id,r.name]));
const bms=new Map();for(const r of rows){const k=String(r.ROUTE_ID);if(!bms.has(k))bms.set(k,new Map());const m=bms.get(k);const o=Number(r.STTN_ORDR);if(!m.has(o))m.set(o,r);}
const out={generatedAt:new Date().toISOString(),source:'경기데이터드림 TBBMSROUTESTATIONM(경기도_BMS 노선 경유정류소 정보), 2026-12-02 수집',meaning:'cumulative_m은 BMS 확정거리(DCSN_DSTN)의 누적. 운임 정산 거리로 쓰이는 값이지만 등록일(2022~2023) 이후 노선 변경은 반영되지 않을 수 있다.',routes:{},summary:{}};
const status={matched:0,sequence_mismatch:0,not_in_current:0};
for(const [rid,m] of bms){
  const seq=[...m.keys()].sort((a,b)=>a-b).map(o=>m.get(o));const ids=seq.map(r=>String(r.STTN_ID));const now=cur.get(rid);
  if(!now){status.not_in_current++;out.routes[rid]={name:names.get(rid)||null,status:'not_in_current'};continue;}
  const same=now.length===ids.length&&now.every((s,i)=>s===ids[i]);
  let cum=0;const cumulative=seq.map(r=>(cum+=Number(r.DCSN_DSTN)||0));
  const regist=[...new Set(seq.map(r=>String(r.REGIST_DE||'').slice(0,8)))].sort();
  const dcsn=seq.map(r=>Number(r.DCSN_DSTN));const common=ids.filter(s=>now.includes(s)).length;
  if(same)status.matched++;else status.sequence_mismatch++;
  out.routes[rid]={name:names.get(rid)||null,status:same?'matched':'sequence_mismatch',bmsStops:ids.length,currentStops:now.length,commonStops:common,registered:regist,stopIds:ids,decidedDistanceM:dcsn,cumulative_m:cumulative};
}
out.summary={bmsRoutes:bms.size,currentRoutes:cur.size,...status,missingFromBms:[...cur.keys()].filter(r=>!bms.has(r)).length};
fs.writeFileSync(path.join(__dirname,'fare_distance.json'),JSON.stringify(out));
console.log(JSON.stringify(out.summary),JSON.stringify(Object.entries(out.routes).filter(([,v])=>v.status!=='matched').map(([k,v])=>v.name+':'+v.status+(v.commonStops!=null?'('+v.commonStops+'/'+v.currentStops+')':''))));
