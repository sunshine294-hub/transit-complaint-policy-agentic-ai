'use strict';
// GBIS 공개 정류장 도착정보의 노선 유형별 잔여석·혼잡도 제공 여부 조사.
// 실행: node data/transit/live_field_provision_20261128/survey.cjs  (운행 시간대에 실행, 1초 간격 70개 정류장)
// 차량번호·차량ID는 저장하지 않는다.
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../../..');
const svc=JSON.parse(fs.readFileSync(path.join(ROOT,'vulnerability_map/output/service.js'),'utf8').split('=').slice(1).join('=').trim().replace(/;$/,''));
const count=new Map();for(const k of svc.keys)if(!k.pass_only)count.set(k.stop_id,(count.get(k.stop_id)||0)+1);
const stations=[...count].sort((a,b)=>b[1]-a[1]).slice(0,70).map(x=>x[0]);
(async()=>{
 const survey=[],byType={};
 for(const s of stations){
  try{const r=await fetch('https://m.gbis.go.kr/api/stationArrivals?stationId='+s,{signal:AbortSignal.timeout(15000)});const j=await r.json();let list=j.response?.msgBody?.busArrivalList||[];if(!Array.isArray(list))list=[list];
   const items=list.map(v=>({rt:v.routeTypeCd,rid:v.routeId,p1:v.predictTime1,seat1:v.remainSeatCnt1,cr1:v.crowded1}));survey.push({s,code:j.response?.msgHeader?.resultCode,qt:j.response?.msgHeader?.queryTime,items});
   for(const it of items){const t=byType[it.rt]??={records:0,withPred:0,seatVals:{},crowdVals:{}};t.records++;if(it.p1!==''&&it.p1!=null){t.withPred++;t.seatVals[it.seat1]=(t.seatVals[it.seat1]||0)+1;t.crowdVals[it.cr1]=(t.crowdVals[it.cr1]||0)+1;}}
  }catch(e){survey.push({s,error:String(e.cause?.code||e.message).slice(0,40)});}
  await new Promise(r=>setTimeout(r,1000));
 }
 const stamp=new Date(Date.now()+9*3600e3).toISOString().slice(0,16).replace(/[-:T]/g,'').replace(/^(\d{8})/,'$1_');
 fs.writeFileSync(path.join(__dirname,'survey_'+stamp+'.json'),JSON.stringify({endpoint:'https://m.gbis.go.kr/api/stationArrivals',stations:stations.length,byType,survey},null,1));
 console.log(JSON.stringify(byType));
})();
