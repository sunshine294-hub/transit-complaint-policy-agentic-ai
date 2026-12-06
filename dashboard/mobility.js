(function(root){
'use strict';
const minute = value => {if(typeof value!=='string'||!/^\d{1,2}:\d{2}$/.test(value))return null;const [h,m]=value.split(':').map(Number);return h<24&&m<60?h*60+m:null;};
const number = (v,max=1000000) => v==null||(typeof v==='string'&&v.trim()==='')?null:Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=max?Number(v):null;
function change(before,after){if(!Number.isFinite(before)||!Number.isFinite(after))return {minutes:null,percent:null};return {minutes:before-after,percent:before>0?(before-after)/before*100:null};}
function trip(data,input,scenario='S0'){
 const ready=minute(input.time), access=number(input.access,240), egress=number(input.egress,240);
 if(ready===null||access===null||egress===null)return {status:'invalid',reason:'출발 시각과 양쪽 보행 시간을 확인해 주세요.'};
 if(!['up','dn'].includes(input.direction))return {status:'invalid',reason:'종점 간 이동 방향을 선택해 주세요.'};
 if(input.day!=='saturday')return {status:'unavailable',reason:'평일 종점 간 운행시간 모형은 검증되지 않았습니다.'};
 const times=data.model?.scenarios?.[scenario]?.[input.direction];
 const runtime=data.model?.runtime?.[input.direction]?.median;
 if(!times||!runtime)return {status:'unavailable',reason:'해당 시나리오의 시간표·운행시간이 미확보입니다.'};
 const departure=times.map(t=>typeof t==='number'?t:minute(t)).filter(Number.isFinite).sort((a,b)=>a-b).find(t=>t>=ready+access);
 if(departure==null)return {status:'no-service',reason:'정류장 도착 이후 남은 모형 출발편이 없습니다.'};
 const ride=runtime[Math.floor(departure/60)];
 if(!Number.isFinite(ride)||ride<0)return {status:'unavailable',reason:'선택 편의 운행시간이 미확보입니다.'};
 const wait=departure-ready-access,total=access+wait+ride+egress;
 return {status:'ready',scenario,departure,arrival:departure+ride+egress,access,wait,ride,egress,total};
}
function compare(data,input){
 const scenarios=['S0','S4','S6'].map(id=>trip(data,input,id));
 const base=scenarios[0];
 const taxiWait=number(input.taxiWait,240),taxiRide=number(input.taxiRide,1440),taxiAccess=number(input.taxiAccess,240);
 const taxiTotal=[taxiWait,taxiRide,taxiAccess].every(Number.isFinite)?taxiWait+taxiRide+taxiAccess:null;
 const people=number(input.people,4), validPeople=Number.isInteger(people)&&people>=1;
 const busFare=number(input.busFare),taxiFare=number(input.taxiFare);
 const taxiPerPerson=validPeople&&taxiFare!==null?taxiFare/people:null;
 const comparisons=scenarios.map(row=>({...row,reduction:change(base.total,row.total),waitReduction:change(base.wait,row.wait),extraVsTaxi:row.status==='ready'&&taxiTotal!==null?row.total-taxiTotal:null,timeRatio:row.status==='ready'&&taxiTotal>0?row.total/taxiTotal:null}));
 return {status:base.status,input:{...input},scenarios:comparisons,taxi:{wait:taxiWait,ride:taxiRide,access:taxiAccess,total:taxiTotal,fare:taxiFare,people:validPeople?people:null,perPerson:taxiPerPerson,extraCostPerPerson:taxiPerPerson!==null&&busFare!==null?taxiPerPerson-busFare:null},otherTimes:[-30,30].map(offset=>{const time=minute(input.time);if(time===null||time+offset<0||time+offset>=1440)return {status:'invalid',offset};const value=time+offset;return {...trip(data,{...input,time:String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')},'S0'),offset};})};
}
function prioritize(cases,mode='none',settings={}){
 const boundary=number(settings.boundary??10,1000),cap=number(settings.cap??2,10);
 if(!['none','short','long'].includes(mode)||boundary===null||boundary<=0||cap===null||cap<1)throw new Error('거리 경계는 0 초과, 가중치 상한은 1~10으로 입력해 주세요.');
 const rows=cases.map((row,index)=>{const score=number(row.score),distance=number(row.distance,1000);const known=score!==null&&(mode==='none'||distance!==null);const weight=mode==='none'?1:distance===null?null:mode==='short'?Math.min(cap,Math.max(1,boundary/Math.max(0.1,distance))):Math.min(cap,Math.max(1,distance/boundary));return {...row,index,score,distance,weight,weighted:known?score*weight:null};});
 const rank=(key)=>[...rows].filter(r=>r[key]!==null).sort((a,b)=>b[key]-a[key]||a.index-b.index).forEach((row,index,list)=>{row[key+'Rank']=index>0&&list[index-1][key]===row[key]?list[index-1][key+'Rank']:index+1;});
 rank('score');rank('weighted');return rows;
}
function sample(data,input){
 const departures=Array.from({length:37},(_,i)=>300+i*30);
 return ['S0','S4','S6'].map(id=>{const rows=departures.map(t=>trip(data,{...input,time:String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')},id));const served=rows.filter(r=>r.status==='ready');return {id,samples:rows.length,served:served.length,failed:rows.filter(r=>r.status==='no-service').length,unknown:rows.filter(r=>!['ready','no-service'].includes(r.status)).length,meanWait:served.length?served.reduce((sum,r)=>sum+r.wait,0)/served.length:null,meanTotal:served.length?served.reduce((sum,r)=>sum+r.total,0)/served.length:null};});
}
const api={trip,compare,change,prioritize,sample};root.H404Mobility=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
