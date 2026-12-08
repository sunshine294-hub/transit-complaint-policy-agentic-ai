'use strict';
// 혼잡 구간 지도(기관용): GBIS busLocationsOfRoute 수집 원자료(collect-seats.cjs)의 차내 혼잡도(crowded)를
// 정류장 사이 구간(정류장 i → 다음 정류장 i+1)별로 모은다.
//  - 차량이 정류장 i에서 보고한 혼잡도를 "i를 떠나 i+1로 가는 구간"의 상태로 본다.
//  - 같은 차량·같은 운행·같은 정류장의 반복 보고(정차·폴링 중복)는 마지막 값 1건만 쓴다.
//  - 혼잡도 1 여유 · 2 보통 · 3 혼잡 · 4 매우혼잡. 0/-1(마을버스·공항버스·광역 일부)은 미제공이라 제외한다.
//  - 여러 노선이 같은 정류장 쌍을 지나면 한 구간으로 합친다(이 구간을 지나는 버스 전체의 혼잡 비율).
//  GBIS는 혼잡도 단계 기준을 공개하지 않으므로 실제 재차인원·혼잡률(%)이 아니다.
const fs=require('node:fs'),path=require('node:path');
const BANDS={all:[0,24],am:[6,9],day:[9,17],pm:[17,20],night:[20,24]};
const BAND_LABELS={all:'전체 시간',am:'출근 06–09시',day:'낮 09–17시',pm:'퇴근 17–20시',night:'저녁 20–24시'};
const MIN_N=5,TRIP_GAP_MS=20*60000;
// 노선 유형 묶음: 광역(직행좌석 11) / 일반·마을(일반형 13, 마을 30). 마을버스는 GBIS가 혼잡도를 주지 않아 실제로는 일반형만 남는다.
const GROUPS={all:'전체 버스',wide:'광역버스',local:'일반·마을버스'};
function routeGroups(root){const map=new Map();for(const f of ['routes.json','routes_local.json']){try{for(const r of JSON.parse(fs.readFileSync(path.join(root,'data/transit/seat_depletion_20261201',f),'utf8')).routes)map.set(String(r.route_id),Number(r.type)===11?'wide':'local');}catch{}}return map;}
const kst=ms=>new Date(ms+9*3600000);
const dayType=ms=>{const d=kst(ms).getUTCDay();return d===0||d===6?'weekend':'weekday';};
function readObservations(dirs){
  const byKey=new Map();let files=0,first=null,last=null;
  for(const dir of dirs){if(!fs.existsSync(dir))continue;
    for(const name of fs.readdirSync(dir).filter(f=>/^seats-\d{10}\.ndjson$/.test(f)).sort()){files++;
      for(const line of fs.readFileSync(path.join(dir,name),'utf8').split(/\r?\n/)){
        if(!line)continue;let rec;try{rec=JSON.parse(line);}catch{continue;}
        if(rec.error||!Array.isArray(rec.rows))continue;
        for(const r of rec.rows){if(!Number.isInteger(r.seq)||![1,2,3,4].includes(r.crowded))continue;
          const k=rec.route_id+'|'+r.veh;if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push({at:rec.at,route:String(rec.route_id),seq:r.seq,station:String(r.station||''),c:r.crowded});
          first=first===null?rec.at:Math.min(first,rec.at);last=last===null?rec.at:Math.max(last,rec.at);}
      }
    }
  }
  return {byKey,files,first,last};
}
// 같은 차량 기록을 운행 단위로 끊고, 같은 정류장 반복 보고는 마지막 값만 남긴다.
function tripVisits(list){
  list.sort((a,b)=>a.at-b.at);const visits=[];
  for(const o of list){const p=visits[visits.length-1];
    if(p&&(o.seq<p.seq||o.at-p.at>TRIP_GAP_MS)){visits.push(o);continue;}
    if(p&&o.seq===p.seq){visits[visits.length-1]=o;continue;}
    visits.push(o);}
  return visits;
}
function periodKeys(at){const h=kst(at).getUTCHours(),dt=dayType(at),keys=[];for(const [band,[lo,hi]] of Object.entries(BANDS))if(h>=lo&&h<hi)for(const d of ['all',dt])keys.push(d+'|'+band);return keys;}
// 길찾기용: 노선별(노선 ID) 정류장 순번 구간의 혼잡도 건수. 여러 노선을 합치지 않는다.
// routes[routeId]={name,s:{순번:[출발 정류장 ID,{'요일|시간대':[여유,보통,혼잡,매우혼잡]}]}} — 순번 i는 i→i+1 구간.
function buildRouteCrowding({db,root,dirs}){
  dirs=dirs||['raw','raw_local'].map(d=>path.join(root,'data/transit/seat_depletion_20261201',d));
  const {byKey,files,first,last}=readObservations(dirs);
  const pos=new Map();for(const r of db.prepare('SELECT route_id,stop_sequence,stop_id FROM route_stops').all())pos.set(r.route_id+'|'+r.stop_sequence,String(r.stop_id));
  const names=new Map(db.prepare('SELECT route_id,name FROM routes').all().map(r=>[String(r.route_id),r.name]));
  const routes={};let used=0,unmatched=0;
  for(const list of byKey.values())for(const o of tripVisits(list)){
    const a=pos.get(o.route+'|'+o.seq),b=pos.get(o.route+'|'+(o.seq+1));
    if(!a||!b||(o.station&&a!==o.station)){unmatched++;continue;}
    const r=routes[o.route]||(routes[o.route]={name:names.get(o.route)||o.route,s:{}}),seg=r.s[o.seq]||(r.s[o.seq]=[a,{}]);
    for(const k of periodKeys(o.at)){const t=seg[1][k]||(seg[1][k]=[0,0,0,0]);t[o.c-1]++;}
    used++;
  }
  // 혼잡도를 GBIS가 주지 않는 노선(마을버스·똑버스 등)용 대체 지표: boarding_lambda.json의 정류장별 버스 1대당 평균 승차 λ.
  // lambda[routeId]={순번:λ}. 등급 구분값은 만세구 전체 정류장 λ의 분위수(상대 비교)이며 차내 혼잡 관측이 아니다.
  const lambda={},all=[];
  try{const L=JSON.parse(fs.readFileSync(path.join(root,'data/transit/seat_depletion_20261201/boarding_lambda.json'),'utf8'));
    for(const [rid,stops] of Object.entries(L.routes||{})){const m={};for(const [seq,s] of Object.entries(stops))if(Number.isFinite(s.lambda)){m[seq]=s.lambda;all.push(s.lambda);}if(Object.keys(m).length)lambda[rid]=m;}
  }catch{}
  all.sort((a,b)=>a-b);const q=p=>all.length?Math.round(all[Math.min(all.length-1,Math.floor(p*all.length))]*100)/100:null;
  const lambdaInfo={source:'boarding_lambda.json: 2025 STCIS 정류장 일평균 승차(모든 노선) ÷ GBIS 관측 일평균 출발 대수(2026-11-11부터 19일)',stops:all.length,p50:q(.5),p80:q(.8),p95:q(.95)};
  const routeNames=Object.fromEntries([...names].filter(([id])=>lambda[id]||routes[id]));
  return {generatedAt:new Date().toISOString(),source:'GBIS busLocationsOfRoute crowded (data/transit/seat_depletion_20261201/raw, raw_local)',lambda,lambdaInfo,routeNames,
    method:'노선별로 정류장 순번 i에서 보고된 차내 혼잡도를 i→i+1 구간에 배정. 같은 차량·운행·정류장 반복 보고는 1건. 혼잡도 0/-1(미제공) 제외.',
    levels:['여유','보통','혼잡','매우혼잡'],bands:BAND_LABELS,dayTypes:{all:'전체 요일',weekday:'평일',weekend:'주말'},minN:MIN_N,
    observedFrom:first&&new Date(first).toISOString(),observedTo:last&&new Date(last).toISOString(),files,observations:used,unmatched,routes};
}
function buildSegments({db,root,dirs,manseStops}){
  dirs=dirs||['raw','raw_local'].map(d=>path.join(root,'data/transit/seat_depletion_20261201',d));
  const {byKey,files,first,last}=readObservations(dirs);
  const rs=db.prepare('SELECT rs.route_id,rs.stop_sequence,rs.stop_id,s.name,s.lon,s.lat FROM route_stops rs JOIN stops s USING(stop_id)').all();
  const pos=new Map(),routeNames=new Map(db.prepare('SELECT route_id,name FROM routes').all().map(r=>[String(r.route_id),r.name]));
  for(const r of rs)pos.set(r.route_id+'|'+r.stop_sequence,r);
  const segs=new Map(),groupOf=routeGroups(root||path.resolve(__dirname,'../..')),groupObs={all:0,wide:0,local:0};let used=0,unmatched=0;
  for(const list of byKey.values()){
    for(const o of tripVisits(list)){
      const a=pos.get(o.route+'|'+o.seq),b=pos.get(o.route+'|'+(o.seq+1));
      if(!a||!b||(o.station&&String(a.stop_id)!==o.station)||!Number.isFinite(a.lon)||!Number.isFinite(b.lon)||a.stop_id===b.stop_id){unmatched++;continue;}
      if(manseStops&&!manseStops.has(String(a.stop_id))&&!manseStops.has(String(b.stop_id)))continue;
      const id=a.stop_id+'>'+b.stop_id;let s=segs.get(id);
      if(!s)segs.set(id,s={id,from:{id:String(a.stop_id),name:a.name,lon:a.lon,lat:a.lat},to:{id:String(b.stop_id),name:b.name,lon:b.lon,lat:b.lat},routes:{all:new Set(),wide:new Set(),local:new Set()},stats:{}});
      const g=groupOf.get(o.route)||'local',rn=routeNames.get(o.route)||o.route;s.routes.all.add(rn);s.routes[g].add(rn);groupObs.all++;groupObs[g]++;
      const h=kst(o.at).getUTCHours(),dt=dayType(o.at);
      for(const [band,[lo,hi]] of Object.entries(BANDS))if(h>=lo&&h<hi)for(const gg of ['all',g])for(const d of ['all',dt]){const k=gg+'|'+d+'|'+band,t=s.stats[k]||(s.stats[k]=[0,0,0,0]);t[o.c-1]++;}
      used++;
    }
  }
  const segments=[...segs.values()].map(s=>({id:s.id,from:s.from,to:s.to,routes:Object.fromEntries(Object.entries(s.routes).map(([k,v])=>[k,[...v].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true}))])),stats:s.stats}));
  return {generatedAt:new Date().toISOString(),source:'GBIS busLocationsOfRoute crowded (data/transit/seat_depletion_20261201/raw, raw_local)',
    method:'정류장 i에서 보고된 차내 혼잡도를 i→i+1 구간에 배정. 같은 차량·운행·정류장 반복 보고는 1건. 혼잡도 0/-1(미제공) 제외. stats[노선묶음|요일|시간대]=[여유,보통,혼잡,매우혼잡] 건수. 노선묶음 all/wide(광역 11)/local(일반 13·마을 30).',groups:GROUPS,groupObservations:groupObs,
    levels:['여유','보통','혼잡','매우혼잡'],bands:BAND_LABELS,dayTypes:{all:'전체 요일',weekday:'평일',weekend:'주말'},minN:MIN_N,
    observedFrom:first&&new Date(first).toISOString(),observedTo:last&&new Date(last).toISOString(),files,observations:used,unmatched,segments};
}
// 구간 등급: 표본 부족 / 원활 / 보통 / 혼잡 / 매우 혼잡
function classify(counts,minN=MIN_N){
  const n=counts?counts.reduce((a,b)=>a+b,0):0;if(n<minN)return {level:'insufficient',n};
  const crowded=(counts[2]+counts[3])/n,busy=(counts[1]+counts[2]+counts[3])/n,mean=(counts[0]+2*counts[1]+3*counts[2]+4*counts[3])/n;
  const level=crowded>=.3||counts[3]/n>=.1?'severe':crowded>=.1?'crowded':busy>=.3?'busy':'free';
  return {level,n,crowdedShare:crowded,busyShare:busy,mean};
}
function manseStopSet(root){try{const t=JSON.parse(fs.readFileSync(path.join(root,'data/transit/seat_depletion_20261201/boarding_lambda.json'),'utf8'));const set=new Set();for(const stops of Object.values(t.routes||{}))for(const s of Object.values(stops))if(s.reason!=='outside_manse')set.add(String(s.stop_id));return set.size?set:null;}catch{return null;}}
module.exports={buildSegments,buildRouteCrowding,classify,manseStopSet,BANDS,BAND_LABELS,MIN_N,GROUPS};
if(require.main===module){
  const root=path.resolve(__dirname,'../..'),{DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
  const out=buildSegments({db,root,manseStops:manseStopSet(root)});
  const byRoute=buildRouteCrowding({db,root});db.close();
  const routeFile=path.join(root,'vulnerability_map/output/route_crowding.js');
  fs.writeFileSync(routeFile,'window.MANSE_ROUTE_CROWDING='+JSON.stringify(byRoute)+';\n');
  console.log(JSON.stringify({routeFile,routes:Object.keys(byRoute.routes).length,observations:byRoute.observations,unmatched:byRoute.unmatched}));
  const file=path.join(root,'vulnerability_map/output/crowding_segments.json');fs.writeFileSync(file,JSON.stringify(out));
  const lv={};for(const s of out.segments){const c=classify(s.stats['all|all|all']).level;lv[c]=(lv[c]||0)+1;}
  console.log(JSON.stringify({file,segments:out.segments.length,observations:out.observations,unmatched:out.unmatched,observedFrom:out.observedFrom,observedTo:out.observedTo,levels:lv}));
}
