'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite'),{initialize}=require('./build-db.cjs'),{createRouting}=require('./routing.cjs');
const DATE='2026-11-24',BASE=8*3600,NOW=Date.parse(DATE+'T08:00:00+09:00');
async function main(){
 const db=new DatabaseSync(':memory:');initialize(db);let event=0;
 for(const [id,lon]of [['A',126],['B',126.5],['D',127]])db.prepare('INSERT INTO stops VALUES(?,?,?,?)').run(id,id,lon,37);
 const routes=[['10001',['A','D'],[5,15]],['10002',['A','B'],[6,12]],['10003',['B','D'],[15,25]]];
 for(const [id,stops,times]of routes){
  db.prepare('INSERT INTO routes VALUES(?,?,?,?)').run(id,id,'test','fixture');
  stops.forEach((stop,i)=>{db.prepare('INSERT INTO route_stops VALUES(?,?,?,?,?,?)').run(id,i+1,stop,'up',1,'fixture');db.prepare('INSERT INTO observations(event_id,service_date,route_id,stop_id,stop_sequence,vehicle_id,route_sequence,run_sequence,arrival_seconds,departure_seconds,source_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('event'+event++,DATE,id,stop,i+1,'vehicle'+id,'1',String(i+1),BASE+times[i]*60,BASE+times[i]*60,'fixture');});
 }
 const registration={describe:()=>({status:'unchanged'}),mapLive:(_route,sequence)=>({sequence,status:'unchanged',remapped:false})};
 const router=createRouting(db,{walkNetwork:false,endpointProfile:false,currentRegistration:registration}),input={origin:{stopId:'A'},destination:{stopId:'D'},departureAt:DATE+'T08:00',walkMinutes:0,transferWalkMinutes:0,maxTransfers:1};
 const calls=[],lookup=async id=>{calls.push(id);return id==='A'?[{routeId:'10001',staOrder:1,predSecs:[300],plateNos:['FULL']},{routeId:'10002',staOrder:1,predSecs:[360],plateNos:['OTHER']}]:id==='B'?[{routeId:'10003',staOrder:1,predSecs:[900],plateNos:['TRANSFER']}]:[];};
 const busIds=j=>j.legs.filter(l=>l.type==='bus').map(l=>l.routeId);
 try{
  const baseline=await router.searchLive(input,lookup,NOW);assert(baseline.journeys.length>0);assert(baseline.journeys.every(j=>busIds(j).includes('10001')),'Faster direct route dominates the transfer path in the original frontier');
  calls.length=0;
  const result=await router.searchLive({...input,alternativeForRouteId:'10001'},lookup,NOW);
  assert.equal(result.mode,'live_prediction');
  assert(result.journeys.some(j=>busIds(j).includes('10001')),'Original route remains available');
  const alternate=result.journeys.find(j=>j.alternative&&busIds(j).join('|')==='10002|10003');
  assert(alternate,'Route exclusion exposes the slower transfer alternative without a selected routeId');
  assert(calls.includes('B'),'The alternative transfer stop is looked up inside the existing live loop');
  assert.equal(calls.filter(id=>id==='A').length,1);assert.equal(calls.filter(id=>id==='B').length,1);
  assert(alternate.legs.filter(l=>l.type==='bus').every(l=>l.evidence==='live_arrival_prediction'));
  assert.deepEqual(alternate.legs.filter(l=>l.type==='bus').map(l=>l.plateNo),['OTHER','TRANSFER']);
  assert.equal(new Set(result.journeys.map(j=>JSON.stringify(j.legs))).size,result.journeys.length,'Merged paths are deduplicated');
  const selected=await router.searchLive({...input,routeId:'10001',alternativeForRouteId:'10001'},lookup,NOW);
  assert(selected.journeys.some(j=>j.alternative&&!busIds(j).includes('10001')),'Works together with a selected route');
  let historicalCalls=0;const historical=await router.searchLive({...input,alternativeForRouteId:'10001'},async()=>{historicalCalls++;return [];},NOW+3600000);
  assert.equal(historicalCalls,0,'Non-current departures never trigger live lookup');assert.equal(historical.mode,'pattern_estimate');
  assert(historical.journeys.some(j=>j.alternative&&!busIds(j).includes('10001')));
  for(const invalid of ['','bad','99999','1000110011001',['10001'],true,{}])await assert.rejects(router.searchLive({...input,alternativeForRouteId:invalid},lookup,NOW),/대체 경로 기준 노선/);
  console.log(JSON.stringify({status:'PASS',scope:'dominated alternative restored, same live snapshot and transfer probes, vehicle identity, deduplication, historical isolation, invalid route IDs'}));
 }finally{db.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
