'use strict';
// 유형51(공항 8822·8835) 잔여석·혼잡도 제공 여부 조사. survey.cjs와 같은 GBIS 공개 정류장 도착정보만 사용.
// 배차가 110~360분이라 한 번의 조회로는 판단할 수 없어, 공항버스가 서는 만세구 정류장 3곳을 10분 간격으로 반복 조회한다.
// 실행: node data/transit/live_field_provision_20261128/survey-airport.cjs [회수=16] [간격분=10]
// 차량번호·차량ID는 저장하지 않는다.
const fs=require('node:fs'),path=require('node:path');
const STATIONS=['233000841','233000189','233001435'];
const rounds=Number(process.argv[2]||16),gapMin=Number(process.argv[3]||10);
const stamp=new Date(Date.now()+9*3600e3).toISOString().slice(0,16).replace(/[-:T]/g,'').replace(/^(\d{8})/,'$1_');
const out=path.join(__dirname,'survey_airport_'+stamp+'.json');
const doc={endpoint:'https://m.gbis.go.kr/api/stationArrivals',stations:STATIONS,routeType:51,rounds:[],summary:{}};
const save=()=>{const s={records:0,withPred:0,seatVals:{},crowdVals:{},byRoute:{}};for(const r of doc.rounds)for(const st of r.stations)for(const it of st.items||[]){s.records++;const b=s.byRoute[it.rid]??={records:0,withPred:0};b.records++;if(it.p1!==''&&it.p1!=null){s.withPred++;b.withPred++;s.seatVals[it.seat1]=(s.seatVals[it.seat1]||0)+1;s.crowdVals[it.cr1]=(s.crowdVals[it.cr1]||0)+1;}}doc.summary=s;fs.writeFileSync(out,JSON.stringify(doc,null,1));};
(async()=>{
 for(let k=0;k<rounds;k++){
  const round={at:new Date(Date.now()+9*3600e3).toISOString().slice(0,19)+'+09:00',stations:[]};
  for(const s of STATIONS){
   try{const r=await fetch('https://m.gbis.go.kr/api/stationArrivals?stationId='+s,{signal:AbortSignal.timeout(15000)});const j=await r.json();let list=j.response?.msgBody?.busArrivalList||[];if(!Array.isArray(list))list=[list];
    round.stations.push({s,code:j.response?.msgHeader?.resultCode,items:list.filter(v=>String(v.routeTypeCd)==='51').map(v=>({rid:v.routeId,name:v.routeName,p1:v.predictTime1,loc1:v.locationNo1,seat1:v.remainSeatCnt1,cr1:v.crowded1}))});}
   catch(e){round.stations.push({s,error:String(e.cause?.code||e.message).slice(0,40)});}
   await new Promise(r=>setTimeout(r,1000));
  }
  doc.rounds.push(round);save();console.log(round.at,JSON.stringify(doc.summary.byRoute));
  if(k<rounds-1)await new Promise(r=>setTimeout(r,gapMin*60000));
 }
 console.log('saved',out,JSON.stringify(doc.summary));
})();
