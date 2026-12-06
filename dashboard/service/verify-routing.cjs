'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {initialize,DB_PATH}=require('./build-db.cjs');
const {createRouting,dayType,departure}=require('./routing.cjs');
const db=new DatabaseSync(':memory:');initialize(db);
for(const [id,lon] of [['A',127],['B',127.1],['C',127.2],['D',127.3]])db.prepare('INSERT INTO stops VALUES(?,?,?,?)').run(id,id,lon,37);
for(const [id,stopIds]of [['R',['A','B']],['S',['B','C']],['T',['A','C']],['X',['A','D']]]){db.prepare('INSERT INTO routes VALUES(?,?,?,?)').run(id,id,'test','test');for(let i=0;i<stopIds.length;i++)db.prepare('INSERT INTO route_stops VALUES(?,?,?,?,?,?)').run(id,i+1,stopIds[i],'up',1,'fixture');}
let counter=0;
function run(date,route,vehicle,events){for(let i=0;i<events.length;i++){const [stop,arr,dep]=events[i];db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(String(counter++),date,route,stop,i+1,vehicle,'1',String(i+1),null,null,arr,dep,'fixture');}}
run('2026-11-24','R','r',[['A',28800,28800],['B',29400,29400]]);
run('2026-11-24','S','s',[['B',29580,29580],['C',30180,30180]]);
run('2026-11-24','T','t',[['A',28860,28860],['C',30600,30600]]);
run('2026-11-21','T','t',[['A',29400,29400],['C',31200,31200]]);
run('2026-11-22','T','t',[['A',29700,29700],['C',31500,31500]]);
run('2026-11-24','X','x',[['A',28800,28800],['D',28000,28000]]);
const routing=createRouting(db);
const body={origin:{stopId:'A'},destination:{stopId:'C'},departureAt:'2026-11-24T08:00',walkMinutes:0,transferWalkMinutes:0,maxTransfers:1};
const result=routing.search(body);
assert.equal(result.status,'ok');assert.equal(result.journeys[0].totalMinutes,23);assert.equal(result.journeys[0].waitMinutes,3);assert.equal(result.journeys[0].rideMinutes,20);assert.equal(result.journeys[0].transfers,1);
assert.equal(result.journeys[0].fare.status,'unknown','synthetic routes have no published base fare, so the fare is never guessed');assert.equal(result.journeys[0].fare.minKrw,null);assert.equal(result.journeys[0].remainingSeats,null);assert.equal(result.journeys[0].waitingPeople,null);
assert(result.journeys.some(j=>j.transfers===0&&j.totalMinutes===30));assert(!result.reachableStops.some(s=>s.stop_id==='D'));assert.equal(result.diagnostics.rejectedRuns,1);
assert.equal(result.comparison.differences.find(d=>d.dayType==='saturday').totalMinutesDelta,17);assert.equal(result.comparison.differences.find(d=>d.dayType==='sunday').totalMinutesDelta,22);
assert.equal(dayType('2026-11-24'),'weekday');assert.equal(dayType('2026-11-21'),'saturday');assert.equal(dayType('2026-11-22'),'sunday');
assert.equal(routing.search({...body,maxTransfers:0}).journeys[0].totalMinutes,30);
const current=routing.search({...body,departureAt:'2026-11-28T08:00'});assert.equal(current.status,'unknown');assert.equal(current.journeys.length,0);assert.equal(current.nearbyStops[0].stop_id,'A');assert.equal(current.comparison.status,'historical_comparison');
assert.equal(routing.search({...body,departureAt:'2026-11-24T08:02'}).status,'unknown');assert.throws(()=>routing.search({...body,departureAt:'2026-02-30T08:00'}));assert.throws(()=>routing.search({...body,origin:{lat:37}}));assert.throws(()=>routing.search({...body,maxTransfers:1.5}));assert.equal(departure('2026-11-24T25:01').seconds,90060);
assert.equal(routing.search({...body,origin:{stopId:'C'},destination:{stopId:'A'}}).status,'unknown');
assert.throws(()=>routing.search({...body,origin:{lat:'',lon:127}}));
run('2026-11-25','R','r',[['A',28800,28800],['B',29400,29400]]);run('2026-11-25','S','s',[['B',29460,29460],['C',30000,30000]]);assert.equal(createRouting(db).search({...body,departureAt:'2026-11-25T08:00'}).status,'unknown');
run('2026-11-24','R','night',[['A',90000,90000],['B',90600,90600]]);
const night=createRouting(db).search({...body,destination:{stopId:'B'},departureAt:'2026-11-24T24:59'});
assert.equal(night.status,'ok');assert.equal(night.journeys[0].totalMinutes,11);assert.equal(night.journeys[0].arrivalSeconds,90600);
assert.equal(createRouting(db).search({...body,destination:{stopId:'B'},departureAt:'2026-11-25T00:59'}).journeys[0].arrivalSeconds,29400);
db.close();
// Independent exhaustive time-expanded itinerary oracle. It enumerates every
// board/alight pair (including overtaking services), rather than using stop
// labels or a RAPTOR round scan.
const randomDb=new DatabaseSync(':memory:');initialize(randomDb);let seed=7331;
const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
const ids=['P','Q','U','V','W','Z'];
for(let i=0;i<ids.length;i++)randomDb.prepare('INSERT INTO stops VALUES(?,?,?,?)').run(ids[i],ids[i],127+i*0.1,37);
const trips=[];let event=0;
for(let r=0;r<8;r++){
 const routeId='O'+r;const order=[r%6,(r+1)%6,(r+3)%6,(r+4)%6];
 randomDb.prepare('INSERT INTO routes VALUES(?,?,?,?)').run(routeId,routeId,'fixture','fixture');
 for(let i=0;i<order.length;i++)randomDb.prepare('INSERT INTO route_stops VALUES(?,?,?,?,?,?)').run(routeId,i+1,ids[order[i]],'up',1,'fixture');
 for(let t=0;t<4;t++){
  let clock=28800+rand(1200);const trip=[];
  for(let i=0;i<order.length;i++){
   if(i)clock+=60+rand(480);const arrival=clock;clock+=rand(60);
   const stopId=ids[order[i]];trip.push({stopId,arrival,departure:clock});
   randomDb.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('o'+event++,'2026-11-24',routeId,stopId,i+1,routeId+'v'+t,'1',String(i+1),null,null,arrival,clock,'fixture');
  }
  trips.push(trip);
 }
}
function oracle(origin,destination,start,maxBoardings){
 let best=origin===destination?start:Infinity;
 function visit(stop,at,boardings){
  if(boardings>=maxBoardings||at>=best)return;
  const buffer=boardings?120:0;
  for(const trip of trips)for(let i=0;i<trip.length-1;i++){
   const entry=trip[i];if(entry.stopId!==stop||entry.departure<at+buffer)continue;
   for(let j=i+1;j<trip.length;j++){
    const exit=trip[j];if(exit.stopId===destination)best=Math.min(best,exit.arrival);
    else visit(exit.stopId,exit.arrival,boardings+1);
   }
  }
 }
 visit(origin,start,0);return best;
}
const randomRouting=createRouting(randomDb);
for(let i=0;i<100;i++){
 const origin=ids[rand(ids.length)],destination=ids[rand(ids.length)],minutes=rand(31),maxTransfers=rand(3);
 const expected=oracle(origin,destination,28800+minutes*60,maxTransfers+1);
 const actual=randomRouting.search({origin:{stopId:origin},destination:{stopId:destination},departureAt:'2026-11-24T08:'+String(minutes).padStart(2,'0'),walkMinutes:0,transferWalkMinutes:0,maxTransfers});
 const arrived=actual.journeys.length?Math.min(...actual.journeys.map(j=>j.arrivalSeconds)):Infinity;
 assert.equal(arrived,expected,JSON.stringify({origin,destination,minutes,maxTransfers}));
}
randomDb.close();
const real=new DatabaseSync(DB_PATH,{readOnly:true});const realRouter=createRouting(real);const dest=real.prepare('SELECT stop_id FROM route_stops WHERE route_id=? AND stop_sequence=61').get('233000378').stop_id;
const actual=realRouter.search({origin:{stopId:'233000297'},destination:{stopId:dest},departureAt:'2026-11-24T08:00',routeId:'233000378',walkMinutes:0,transferWalkMinutes:0,maxTransfers:0});
assert(realRouter.options().dates.length>=19,'관측일이 줄면 실패(늘어나는 것은 정상)');assert(realRouter.options().dates.some(d=>d.date==='2026-11-26'));for(const j of actual.journeys)for(const l of j.legs)assert(l.arrivalSeconds>=l.departureSeconds);assert(actual.diagnostics.usableRuns>0);assert.equal(actual.status,'ok');real.close();
console.log(JSON.stringify({passed:true,oracleCases:100,checks:'hand calculation, independent exhaustive oracle, transfer buffer, alternatives, reverse time, date separation, missing values, date/coordinate validation, real DB smoke',realStatus:actual.status,realJourney:actual.journeys[0],realDiagnostics:actual.diagnostics},null,2));
