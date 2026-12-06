'use strict';
// Public regular schedules are evidence, not a guarantee of service on arrival.
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../..');
const HOURS_INPUT_PATHS=[path.join(ROOT,'data/destinations/nemc_hours_20261202/facility_hours.json'),path.join(ROOT,'data/destinations/public_hours_20261202/facility_hours.json')];
const CALENDAR_PATH=path.join(ROOT,'data/transit/stage2_20261129/service_calendar_2026_2027.json');
function read(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
function loadHours(paths=HOURS_INPUT_PATHS){
  const records={};
  paths.forEach((file,i)=>{
    // A missing source stays unknown; malformed present evidence is a build error.
    if(!fs.existsSync(file))return;
    const data=read(file);if(!data.facilities||typeof data.facilities!=='object')throw new Error('Invalid facility-hour source: '+file);
    for(const [id,value]of Object.entries(data.facilities)){
      if(records[id])throw new Error('Conflicting facility-hour sources for '+id);
      if(!value||typeof value.days!=='object')throw new Error('Missing day schedule for '+id);
      records[id]={...value,status:value.status||(i===0?'source_linked_schedule':'unknown'),sourceFile:path.relative(ROOT,file).replaceAll('\\','/'),sourceUrl:value.sourceUrl||data.source||null};
    }
  });return records;
}
function holidayCalendar(file=CALENDAR_PATH){
  if(!fs.existsSync(file))return {known:false,dates:new Set(),first:null,last:null};
  const data=read(file);if(!Array.isArray(data.holidays))throw new Error('Invalid holiday calendar');
  return {known:true,dates:new Set(data.holidays.map(h=>h.date)),first:'2026-11-01',last:'2027-01-31',sourceFile:path.relative(ROOT,file).replaceAll('\\','/')};
}
function arriveClock(clock,travelMin){
  if(!clock||!Number.isFinite(clock.minutes)||!Number.isFinite(travelMin)||travelMin<0)return null;
  const total=clock.minutes+travelMin,days=Math.floor(total/1440),minutes=total-days*1440;
  if(clock.date){const date=new Date(clock.date+'T00:00:00Z');if(!Number.isFinite(date.getTime()))return null;date.setUTCDate(date.getUTCDate()+days);const dow=date.getUTCDay()||7;return {date:date.toISOString().slice(0,10),dow,dayOfMonth:date.getUTCDate(),minutes};}
  if(!Number.isInteger(clock.dow)||clock.dow<1||clock.dow>7)return null;
  return {date:null,dow:(clock.dow-1+days)%7+1,dayOfMonth:null,minutes};
}
function spans(value){
  if(value===null||value===undefined)return null;
  if(!Array.isArray(value))throw new Error('Invalid schedule interval');
  if(value.length===0)return [];
  const arr=typeof value[0]==='number'?[value]:value;
  if(arr.some(v=>!Array.isArray(v)||v.length!==2||!v.every(Number.isFinite)||v[0]<0||v[1]>1440||v[1]<=v[0]))throw new Error('Invalid schedule interval');
  return arr;
}
function openStatus(record,clock,travelMin,{holiday,calendar}={}){
  const at=arriveClock(clock,travelMin);
  if(!record||!at||!record.days)return 'unknown';
  if(at.date&&record.closedDates?.includes(at.date))return 'closed';
  if(record.monthlyClosed?.some(rule=>rule.dow===at.dow)){
    if(!at.date)return 'unknown';
    const week=Math.floor((at.dayOfMonth-1)/7)+1;
    if(record.monthlyClosed.some(rule=>rule.dow===at.dow&&rule.weeks?.includes(week)))return 'closed';
  }
  let isHoliday=holiday;
  if(isHoliday===undefined&&calendar&&at.date)isHoliday=calendar.known&&at.date>=calendar.first&&at.date<=calendar.last?calendar.dates.has(at.date):null;
  // A calendar snapshot explicitly shows each date in this scope as closed or
  // scheduled; holiday-policy ambiguity outside that month remains unknown.
  const inSnapshot=at.date&&record.calendarScope&&at.date>=record.calendarScope[0]&&at.date<=record.calendarScope[1];
  let key=at.dow;
  if(isHoliday===true&&!inSnapshot){
    if(record.holidayPolicy==='closed')return 'closed';
    if(Object.hasOwn(record.days,'8'))key=8;else return 'unknown';
  }else if(isHoliday===null&&!inSnapshot)return 'unknown';
  const times=spans(record.days[key]);
  if(times===null)return 'unknown';
  return times.some(([start,end])=>at.minutes>=start&&at.minutes<end)?'open':'closed';
}
function coverage(all,records=loadHours()){
  const categories=['hospital','public_service','welfare','market','library'];
  return {byCategory:Object.fromEntries(categories.map(category=>{const f=all.filter(f=>f.category===category),known=f.filter(f=>records[f.id]&&['verified_schedule','source_linked_schedule'].includes(records[f.id].status));return [category,{total:f.length,scheduleLinked:known.length,scheduleUnknown:f.length-known.length}];})),
          meaning:'Open-only counts include confirmed regular opening intervals only. Unknown hours are excluded, not treated as verified closure. A zero is a lower-bound count, not proof all facilities are closed.',
          sourceFiles:HOURS_INPUT_PATHS.filter(p=>fs.existsSync(p)).map(p=>path.relative(ROOT,p).replaceAll('\\','/'))};
}
module.exports={HOURS_INPUT_PATHS,CALENDAR_PATH,loadHours,holidayCalendar,arriveClock,spans,openStatus,coverage};
