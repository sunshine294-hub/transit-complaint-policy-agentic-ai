'use strict';
const fs=require('node:fs'),path=require('node:path');
const FROM='20251215',TO='20251221',SOURCE='경기데이터드림 TBGGMETROPLBUSTKALGHTPSN';
const kind=date=>{const d=new Date(Date.UTC(+date.slice(0,4),+date.slice(4,6)-1,+date.slice(6,8))).getUTCDay();return d===0?'sunday':d===6?'saturday':'weekday';};
const dates=['20251215','20251216','20251217','20251218','20251219','20251220','20251221'];
function createActualBoarding(directory){
 let stamp=null,records=null;
 function load(){
  try{
   const progressFile=path.join(directory,'progress.json'),raw=path.join(directory,'raw');
   const next=fs.statSync(progressFile).mtimeMs+'|'+fs.statSync(raw).mtimeMs;
   if(next===stamp)return records;
   stamp=next;records=null;
   const p=JSON.parse(fs.readFileSync(progressFile,'utf8'));
   if(p.from!==FROM||p.to!==TO||!Number.isFinite(Date.parse(p.completedAt))||!Number.isInteger(p.startPage)||!Number.isInteger(p.endPage)||p.startPage<1||p.endPage<p.startPage)return null;
   const groups=new Map(),seen=new Map();
   for(let page=p.startPage;page<=p.endPage;page++){
    const body=JSON.parse(fs.readFileSync(path.join(raw,'page-'+String(page).padStart(5,'0')+'.json'),'utf8'));
    if(body.page!==page||!Array.isArray(body.kept))return null;
    for(const row of body.kept){
     const [date,hourRaw,nameRaw,idRaw,,countRaw,,operatorRaw]=row;
     if(!dates.includes(date))continue;
     const name=String(nameRaw??''),id=String(idRaw??''),key=name+'|'+id;
     if(!name||!id)continue;
     if(!groups.has(key))groups.set(key,{rows:[],operators:new Set(),invalid:false});
     const group=groups.get(key),hour=Number(hourRaw),count=Number(countRaw),operator=String(operatorRaw??'').trim();
     if(hourRaw==null||hourRaw===''||!Number.isInteger(hour)||hour<0||hour>27||countRaw==null||countRaw===''||!Number.isSafeInteger(count)||count<0){group.invalid=true;continue;}
     group.operators.add(operator);
     const unique=[date,hour,name,id,operator].join('|');
     if(seen.has(unique)){if(seen.get(unique)!==count)group.invalid=true;continue;}
     seen.set(unique,count);group.rows.push({date,hour,count});
    }
   }
   records=groups;return records;
  }catch{records=null;return null;}
 }
 return function actualBoarding(routeName,stopId,{dayType='all',hour=null}={}){
  if(!['all','weekday','saturday','sunday'].includes(dayType)||hour!==null&&(!Number.isInteger(hour)||hour<0||hour>23))return null;
  const group=load()?.get(String(routeName)+'|'+String(stopId));
  // A route number with conflicting counts or multiple operators cannot be attributed to one route ID safely.
  if(!group||group.invalid||group.operators.size!==1)return null;
  const targetDates=dates.filter(d=>dayType==='all'||kind(d)===dayType),rows=group.rows.filter(r=>targetDates.includes(r.date)&&(hour===null||r.hour===hour));
  if(!rows.length)return null;
  const boardings=rows.reduce((n,r)=>n+r.count,0);
  return {boardings,days:targetDates.length,average:boardings/targetDates.length,unit:'명/일',from:FROM,to:TO,source:SOURCE,hour,dayType,recordDays:new Set(rows.map(r=>r.date)).size,timeBasis:'원자료 운행일·시간대 기준(00~03시의 달력일 관계 미확인)'};
 };
}
module.exports={createActualBoarding};
