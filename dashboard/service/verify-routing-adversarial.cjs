'use strict';
// Regression fixtures and an independent journey-enumeration oracle.
// Product code is never modified. Historical audit failures remain test cases.
const {DatabaseSync}=require('node:sqlite');
const {initialize}=require('./build-db.cjs');
const {createRouting}=require('./routing.cjs');
const BASE=8*3600,DATE='2026-11-24';
const seconds=m=>BASE+m*60;
function metres(a,b){const rad=Math.PI/180;const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));}
function fixture(stops,runs){
 const db=new DatabaseSync(':memory:');initialize(db);let e=0;
 for(const s of stops)db.prepare('INSERT INTO stops VALUES(?,?,?,?)').run(s.id,s.id,s.lon,s.lat);
 const routes=new Set();
 for(const run of runs){
  if(!routes.has(run.route)){routes.add(run.route);db.prepare('INSERT INTO routes VALUES(?,?,?,?)').run(run.route,run.route,'test','test');run.events.forEach((v,i)=>db.prepare('INSERT INTO route_stops VALUES(?,?,?,?,?,?)').run(run.route,i+1,v[0],'up',1,'test'));}
  run.events.forEach((v,i)=>db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('audit'+e++,DATE,run.route,v[0],i+1,run.id,'1',String(i+1),null,null,seconds(v[1]),seconds(v[2]??v[1]),'test'));
 }
 return {db,router:createRouting(db),stops,runs};
}
// Enumerate every boarding/alighting occurrence. One access or transfer walk is
// allowed before each boarding, and one egress walk after each alighting.
// This oracle has no per-stop earliest label and no route-round scan.
function enumerate(f,input){
 const byId=new Map(f.stops.map(s=>[s.id,s])),origin=byId.get(input.origin.stopId),destination=byId.get(input.destination.stopId);
 const maxBoards=(input.maxTransfers??2)+1,walk=(input.walkMinutes??0)*60,transfer=(input.transferWalkMinutes??0)*60;
 const result=[];
 function visit(location,at,boards,path){
  const egress=metres(location,destination)/1.2;
  if(egress<=walk+1e-8)result.push({arrival:at+egress,transfers:Math.max(0,boards-1),path});
  if(boards>=maxBoards)return;
  for(const trip of f.runs)for(let entry=0;entry<trip.events.length-1;entry++){
   const event=trip.events[entry],stop=byId.get(event[0]),walking=metres(location,stop)/1.2;
   if(walking>(boards?transfer:walk)+1e-8)continue;
   const dep=seconds(event[2]??event[1]);if(at+walking+(boards?120:0)>dep+1e-8)continue;
   for(let exit=entry+1;exit<trip.events.length;exit++){
    const out=trip.events[exit];visit(byId.get(out[0]),seconds(out[1]),boards+1,[...path,{route:trip.route,from:entry,to:exit}]);
   }
  }
 }
 visit(origin,BASE,0,[]);
 const pareto=result.filter((j,i)=>!result.some((k,n)=>n!==i&&k.arrival<=j.arrival+1e-8&&k.transfers<=j.transfers&&(k.arrival<j.arrival-1e-8||k.transfers<j.transfers)));
 return {all:result,pareto:[...new Map(pareto.map(j=>[j.arrival.toFixed(6)+'|'+j.transfers,j])).values()]};
}
const reports=[];
function check(name,f,extra={}){
 const input={origin:{stopId:'A'},destination:{stopId:'D'},departureAt:DATE+'T08:00',walkMinutes:0,transferWalkMinutes:0,maxTransfers:2,...extra};
 try{
  const expected=enumerate(f,input),actual=f.router.search(input),primary=actual.journeys.filter(j=>!j.alternative),missing=expected.pareto.filter(j=>!primary.some(k=>Math.abs(k.arrivalSeconds-j.arrival)<1e-5&&k.transfers===j.transfers));
  // Explicit alternative-route frontiers can be globally dominated. The primary
  // full-network frontier must match every independent Pareto cost pair.
  const unexpected=primary.filter(j=>!expected.pareto.some(k=>Math.abs(j.arrivalSeconds-k.arrival)<1e-5&&j.transfers===k.transfers));
  const expectedEarliest=Math.min(...expected.all.map(j=>j.arrival)),actualEarliest=Math.min(...actual.journeys.map(j=>j.arrivalSeconds));
  reports.push({name,passed:missing.length===0&&unexpected.length===0&&(expectedEarliest===actualEarliest||Math.abs(expectedEarliest-actualEarliest)<1e-5),expectedEarliest,actualEarliest,expectedPareto:expected.pareto.map(j=>({arrival:j.arrival,transfers:j.transfers})),actualJourneys:actual.journeys.map(j=>({arrival:j.arrivalSeconds,transfers:j.transfers,alternative:!!j.alternative,routes:j.legs.filter(l=>l.type==='bus').map(l=>l.routeId)})),missingPareto:missing.map(j=>({arrival:j.arrival,transfers:j.transfers})),unexpectedPrimary:unexpected.map(j=>({arrival:j.arrivalSeconds,transfers:j.transfers}))});
 }catch(error){reports.push({name,passed:false,error:error.stack});}finally{f.db.close();}
}
const spread=[{id:'A',lon:127,lat:37},{id:'B',lon:127.1,lat:37},{id:'D',lon:127.2,lat:37}];
check('overtaking_on_same_route',fixture(spread,[{id:'slow',route:'R',events:[['A',0],['B',5],['D',20]]},{id:'fast',route:'R',events:[['A',2],['B',4],['D',8]]}]));
check('long_dwell_stay_on_vehicle',fixture(spread,[{id:'dwell',route:'R',events:[['A',0],['B',2,20],['D',25]]}]));
check('repeated_stop_occurrences',fixture(spread,[{id:'loop',route:'R',events:[['A',0],['B',3],['A',6],['D',10]]}]));
const walkStops=[...spread,{id:'C',lon:127.1005,lat:37}];
check('walking_transfer_with_buffer',fixture(walkStops,[{id:'first',route:'R',events:[['A',0],['B',5]]},{id:'second',route:'S',events:[['C',9],['D',15]]}]),{transferWalkMinutes:1});
// Six egress stops create >5 one-transfer variants, followed by a direct route
// that is slower but Pareto-optimal because it needs zero transfers. A second
// feeder prevents the alternate-route re-run from accidentally recovering it.
const crowded=[{id:'A',lon:127,lat:37},{id:'B',lon:127.1,lat:37},{id:'C',lon:127.11,lat:37},{id:'D',lon:127.2001,lat:37},...Array.from({length:6},(_,i)=>({id:'E'+i,lon:127.2+i*.00005,lat:37}))];
const manyRuns=[{id:'r1',route:'R1',events:[['A',0],['B',5]]},{id:'r2',route:'R2',events:[['A',0],['C',5]]},{id:'s1',route:'S1',events:[['B',8],...Array.from({length:6},(_,i)=>['E'+i,10+i/2])]},{id:'s2',route:'S2',events:[['C',8],...Array.from({length:6},(_,i)=>['E'+i,11+i/2])]},{id:'direct',route:'T',events:[['A',0],['D',30]]}];
check('pareto_direct_route_must_survive_many_egress_variants',fixture(crowded,manyRuns),{walkMinutes:1,maxTransfers:1});
const summary={passed:reports.every(r=>r.passed),cases:reports.length,failed:reports.filter(r=>!r.passed).length,reports};
console.log(JSON.stringify(summary,null,2));if(!summary.passed)process.exitCode=1;
