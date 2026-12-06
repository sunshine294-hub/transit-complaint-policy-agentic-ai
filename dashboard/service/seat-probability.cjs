'use strict';
// 광역(직행좌석) 좌석 확보 확률. JP-8(2024-2 캡스톤)의 「잔여석 + 포아송 탑승확률」 방식을 만세구 관측자료로 다시 구현한다.
//  - λ(정류장·시간대별 버스 1대당 순승차): 같은 차량의 연속 위치 관측에서 잔여석 감소량을 지나간 정류장에 고르게 나눈다.
//    (JP-8의 Prophet 재차인원 예측 대신 실제 잔여석 관측을 쓴다. 순승차 = 승차 - 하차이므로 하차가 많은 구간은 과소추정된다.)
//  - 확률: 다음 버스 잔여석 s, 내 정류장 전 정류장들의 승차 N ~ Poisson(Λ). Λ = 사이 정류장 λ 합 + 내 정류장 λ의 절반(대기 줄 가운데 가정).
//    P(좌석 확보) = P(N <= s-1). 누적확률은 반복 곱으로 계산해 큰 λ에서도 넘치지 않는다(JP-8 코드의 factorial 합·상한 절단 문제 수정).
const fs=require('node:fs'),path=require('node:path');
const MAX_GAP_MS=15*60000,MIN_PASSES=3;
function dayType(ms){const d=new Date(ms+9*3600000).getUTCDay();return d===0?'sunday':d===6?'saturday':'weekday';}
function hourOf(ms){return new Date(ms+9*3600000).getUTCHours();}
function readSnapshots(rawDir){
  const byRoute=new Map();
  for(const name of fs.existsSync(rawDir)?fs.readdirSync(rawDir).filter(f=>/^seats-\d{10}\.ndjson$/.test(f)).sort():[]){
    for(const line of fs.readFileSync(path.join(rawDir,name),'utf8').split(/\r?\n/)){
      if(!line)continue;let rec;try{rec=JSON.parse(line);}catch{continue;}
      if(rec.error||!Array.isArray(rec.rows))continue;
      if(!byRoute.has(rec.route_id))byRoute.set(rec.route_id,[]);
      for(const r of rec.rows)if(Number.isInteger(r.seq)&&Number.isInteger(r.seats)&&r.seats>=0)byRoute.get(rec.route_id).push({at:rec.at,veh:r.veh,seq:r.seq,seats:r.seats});
    }
  }
  return byRoute;
}
function buildProfile(rawDir){
  const routes={};let snapshots=0,pairs=0,first=null,last=null;
  for(const [routeId,rows] of readSnapshots(rawDir)){
    snapshots+=rows.length;
    const cells={},add=(seq,dt,h,net,full)=>{const k=seq+'|'+dt+'|'+h;const c=cells[k]||(cells[k]={seq,dayType:dt,hour:h,net:0,passes:0,observed:0,full:0});if(net!==null){c.net+=net;c.passes++;}if(full!==null){c.observed++;if(full)c.full++;}};
    const byVeh=new Map();for(const r of rows){first=first===null?r.at:Math.min(first,r.at);last=last===null?r.at:Math.max(last,r.at);if(!byVeh.has(r.veh))byVeh.set(r.veh,[]);byVeh.get(r.veh).push(r);}
    for(const list of byVeh.values()){
      list.sort((a,b)=>a.at-b.at);
      for(let i=0;i<list.length;i++){
        const q=list[i];add(q.seq,dayType(q.at),hourOf(q.at),null,q.seats===0);
        const p=list[i-1];if(!p||q.seq<=p.seq||q.at-p.at>MAX_GAP_MS)continue;
        const span=q.seq-p.seq,per=(p.seats-q.seats)/span;pairs++;
        for(let s=p.seq+1;s<=q.seq;s++)add(s,dayType(q.at),hourOf(p.at+(q.at-p.at)*(s-p.seq)/span),per,null);
      }
    }
    routes[routeId]=Object.values(cells).sort((a,b)=>a.dayType.localeCompare(b.dayType)||a.hour-b.hour||a.seq-b.seq).map(c=>({...c,lambda:c.passes?Math.max(0,c.net/c.passes):null}));
  }
  return {generatedAt:new Date().toISOString(),method:'net boardings per bus from consecutive seat counts of the same vehicle (GBIS busLocationsOfRoute)',minPasses:MIN_PASSES,observedFrom:first&&new Date(first).toISOString(),observedTo:last&&new Date(last).toISOString(),snapshots,pairs,routes};
}
function poissonCdf(k,lambda){
  if(k<0)return 0;if(!(lambda>0))return 1;
  let term=Math.exp(-lambda),sum=term;
  if(term===0){// very large lambda: normal approximation with continuity correction
    const z=(k+.5-lambda)/Math.sqrt(lambda);return .5*(1+erf(z/Math.SQRT2));}
  for(let i=1;i<=k;i++){term*=lambda/i;sum+=term;}
  return Math.min(1,sum);
}
function erf(x){const t=1/(1+.3275911*Math.abs(x)),y=1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-x*x);return x>=0?y:-y;}
function lambdaAt(profile,routeId,seq,dt,hour){
  const cells=profile?.routes?.[routeId];if(!cells)return null;
  const same=cells.find(c=>c.seq===seq&&c.dayType===dt&&c.hour===hour&&c.passes>=MIN_PASSES);
  if(same)return {lambda:same.lambda,basis:'stop_hour',passes:same.passes};
  // neighbouring hours of the same day type, then the same stop on any hour of that day type
  const near=cells.filter(c=>c.seq===seq&&c.dayType===dt&&Math.abs(c.hour-hour)<=1&&c.passes>0),n=near.reduce((s,c)=>s+c.passes,0);
  if(n>=MIN_PASSES)return {lambda:Math.max(0,near.reduce((s,c)=>s+c.net,0)/n),basis:'stop_adjacent_hours',passes:n};
  return null;
}
function seatProbability(profile,{routeId,targetSeq,stopsAway,seats,at=Date.now()}){
  if(!Number.isInteger(seats)||seats<0)return {status:'no_seat_count'};
  if(!Number.isInteger(targetSeq)||!Number.isInteger(stopsAway)||stopsAway<0)return {status:'no_position'};
  if(seats===0)return {status:'ready',probability:0,lambda:null,seats,basis:'full_on_report'};
  const dt=dayType(at),hour=hourOf(at),from=targetSeq-stopsAway+1;let lambda=0,missing=0,minPasses=Infinity;
  for(let s=from;s<=targetSeq;s++){const v=lambdaAt(profile,routeId,s,dt,hour);if(!v){missing++;continue;}lambda+=(s===targetSeq?.5:1)*v.lambda;minPasses=Math.min(minPasses,v.passes);}
  const stops=targetSeq-from+1;
  if(missing>0)return {status:'insufficient_profile',seats,stops,missingStops:missing,dayType:dt,hour};
  return {status:'ready',probability:poissonCdf(seats-1,lambda),lambda,seats,stops,dayType:dt,hour,minPasses:Number.isFinite(minPasses)?minPasses:null,basis:'poisson_net_boardings'};
}
function loadProfile(file){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}}
module.exports={buildProfile,poissonCdf,seatProbability,loadProfile,dayType,hourOf};

// ── 일반형(13) 좌석 여유 확률: GBIS가 숫자 잔여석을 주지 않으므로 차내 혼잡도(1 여유·2 보통·3 혼잡·4 매우혼잡)를 쓴다.
//  같은 차량을 따라가며 "지금 혼잡도 c, 내 정류장까지 k정류장 남음" 상태였던 버스가 내 정류장 직전(seq-1)에서 1(여유)이었던 비율을 센다.
//  좌석 여유 = 혼잡도 1(여유)로 본다. 이 대응은 GBIS가 기준을 공개하지 않아 가정이며, 실제 착석 보장이 아니다.
const SPAN_BUCKETS=[[0,2],[3,5],[6,10],[11,20],[21,Infinity]],MIN_CROWD_N=5,MAX_TRIP_MS=120*60000;
const spanBucket=k=>SPAN_BUCKETS.findIndex(([a,b])=>k>=a&&k<=b);
function readCrowding(rawDir){
  const byRoute=new Map();
  for(const name of fs.existsSync(rawDir)?fs.readdirSync(rawDir).filter(f=>/^seats-\d{10}\.ndjson$/.test(f)).sort():[]){
    for(const line of fs.readFileSync(path.join(rawDir,name),'utf8').split(/\r?\n/)){
      if(!line)continue;let rec;try{rec=JSON.parse(line);}catch{continue;}
      if(rec.error||!Array.isArray(rec.rows))continue;
      for(const r of rec.rows)if(Number.isInteger(r.seq)&&[1,2,3,4].includes(r.crowded)){if(!byRoute.has(rec.route_id))byRoute.set(rec.route_id,[]);byRoute.get(rec.route_id).push({at:rec.at,veh:r.veh,seq:r.seq,crowded:r.crowded});}
    }
  }
  return byRoute;
}
function buildCrowdingProfile(rawDir){
  const routes={};let observations=0,pairs=0,first=null,last=null;
  for(const [routeId,rows] of readCrowding(rawDir)){
    observations+=rows.length;const cells={};
    const add=(k,ok)=>{const c=cells[k]||(cells[k]={n:0,ok:0});c.n++;if(ok)c.ok++;};
    const byVeh=new Map();for(const r of rows){first=first===null?r.at:Math.min(first,r.at);last=last===null?r.at:Math.max(last,r.at);if(!byVeh.has(r.veh))byVeh.set(r.veh,[]);byVeh.get(r.veh).push(r);}
    for(const list of byVeh.values()){
      list.sort((a,b)=>a.at-b.at);
      // 같은 운행(trip)으로 자른다: 순번이 줄거나 시간이 크게 비면 새 운행.
      const trips=[];let cur=[];
      for(const r of list){const p=cur[cur.length-1];if(p&&(r.seq<p.seq||r.at-p.at>20*60000)){trips.push(cur);cur=[];}if(!p||r.seq!==p.seq||r.crowded!==p.crowded)cur.push(r);}
      if(cur.length)trips.push(cur);
      for(const trip of trips)for(let j=0;j<trip.length;j++){
        const to=trip[j],dt=dayType(to.at),h=hourOf(to.at),okTo=to.crowded===1;
        // to.seq 를 "내 정류장 직전"으로 본다 → 내 정류장 = to.seq+1
        for(let i=0;i<j;i++){const fr=trip[i];if(to.at-fr.at>MAX_TRIP_MS||to.seq<=fr.seq)continue;
          const k=to.seq+1-fr.seq,b=spanBucket(k);pairs++;
          add(['S',to.seq,dt,h,fr.crowded,b].join('|'),okTo);
          add(['R',dt,h,fr.crowded,b].join('|'),okTo);
        }
      }
    }
    routes[routeId]=cells;
  }
  return {generatedAt:new Date().toISOString(),method:'share of tracked vehicles at crowding 1 (여유) just before the target stop, by current crowding and stops away (GBIS busLocationsOfRoute crowded)',minN:MIN_CROWD_N,spanBuckets:SPAN_BUCKETS.map(([a,b])=>[a,Number.isFinite(b)?b:null]),observedFrom:first&&new Date(first).toISOString(),observedTo:last&&new Date(last).toISOString(),observations,pairs,routes};
}
function sumCells(cells,keys){let n=0,ok=0;for(const k of keys){const c=cells[k];if(c){n+=c.n;ok+=c.ok;}}return {n,ok};}
function crowdingSeatProbability(profile,{routeId,targetSeq,stopsAway,crowding,at=Date.now()}){
  if(![1,2,3,4].includes(crowding))return {status:'no_crowding'};
  if(!Number.isInteger(targetSeq)||!Number.isInteger(stopsAway)||stopsAway<0)return {status:'no_position'};
  const cells=profile?.routes?.[routeId];if(!cells)return {status:'insufficient_profile',crowding};
  const dt=dayType(at),hour=hourOf(at),b=spanBucket(Math.max(1,stopsAway)),hours=[hour,hour-1,hour+1].map(x=>(x+24)%24);
  const tries=[
    ['stop_hour',hours.slice(0,1).flatMap(x=>[targetSeq-1,targetSeq-2,targetSeq].map(s=>['S',s,dt,x,crowding,b].join('|')))],
    ['stop_adjacent_hours',hours.flatMap(x=>[targetSeq-1,targetSeq-2,targetSeq].map(s=>['S',s,dt,x,crowding,b].join('|')))],
    ['route_hours',hours.map(x=>['R',dt,x,crowding,b].join('|'))],
  ];
  for(const [basis,keys] of tries){const {n,ok}=sumCells(cells,keys);if(n>=MIN_CROWD_N)return {status:'ready',probability:(ok+1)/(n+2),observed:n,seatedLike:ok,crowding,stops:stopsAway,dayType:dt,hour,basis:'crowding_'+basis};}
  return {status:'insufficient_profile',crowding,dayType:dt,hour};
}
module.exports.buildCrowdingProfile=buildCrowdingProfile;module.exports.crowdingSeatProbability=crowdingSeatProbability;

// ── 일반형·마을버스 탑승 인원 예측: 정류장별 버스 1대당 평균 승차 λ(build-boarding-lambda.cjs)로 포아송 분포를 쓴다.
//  내 정류장에서 이 버스에 타는 인원 N ~ Poisson(λ내정류장), 버스가 오는 동안 앞 정류장들에서 타는 인원 ~ Poisson(Σλ).
//  λ는 2025 교통카드 정류장 일평균 승차를 그 정류장의 일평균 출발 대수로 나눈 하루 평균이라 시간대(첨두) 차이는 반영하지 않는다.
function poissonQuantile(p,lambda){if(!(lambda>0))return 0;let k=0,term=Math.exp(-lambda),sum=term;if(term===0)return Math.max(0,Math.round(lambda+Math.sqrt(lambda)*(p<.5?-1.2816:1.2816)));while(sum<p&&k<10000){k++;term*=lambda/k;sum+=term;}return k;}
function boardingForecast(table,{routeId,targetSeq,stopsAway}){
  const stops=table?.routes?.[routeId];if(!stops)return {status:'no_table'};
  if(!Number.isInteger(targetSeq))return {status:'no_position'};
  const here=stops[targetSeq];if(!here||here.lambda==null)return {status:'no_stop_lambda',reason:here?.reason||'unmatched'};
  const r2=x=>Math.round(x*100)/100;
  const res={status:'ready',stop:{name:here.name,lambda:here.lambda,range90:[poissonQuantile(.05,here.lambda),poissonQuantile(.95,here.lambda)],probAtLeastOne:r2(1-Math.exp(-here.lambda))},basis:'poisson_stcis2025_daily_average'};
  if(Number.isInteger(stopsAway)&&stopsAway>0){let lam=0,missing=0;for(let s=targetSeq-stopsAway;s<targetSeq;s++){const v=stops[s];if(!v||v.lambda==null)missing++;else lam+=v.lambda;}
    res.ahead={stops:stopsAway,lambda:r2(lam),missingStops:missing,range90:[poissonQuantile(.05,lam),poissonQuantile(.95,lam)]};}
  return res;
}
module.exports.poissonQuantile=poissonQuantile;module.exports.boardingForecast=boardingForecast;
