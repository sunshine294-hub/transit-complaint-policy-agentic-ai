'use strict';
const assert=require('node:assert/strict');
const {createService}=require('./server.cjs');
async function main(){
 const service=createService({key:''});
 await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+service.server.address().port;
 const post=(body,headers={})=>fetch(base+'/api/journeys',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 try{
  const options=await (await fetch(base+'/api/journey-options')).json();
  assert.equal(options.stops.length,3454);assert.equal(options.routes.length,157);
  // Choose an unobserved Saturday from the actual API inventory. New historical
  // collections must not turn this model-mode case into an observation replay.
  const observedDates=new Set(options.dates.map(d=>d.date));let candidate='2026-12-05';
  while(observedDates.has(candidate))candidate=new Date(Date.parse(candidate+'T12:00:00Z')+7*86400000).toISOString().slice(0,10);
  const input={origin:{stopId:'233000297'},destination:{stopId:'233000297'},departureAt:candidate+'T12:00',walkMinutes:15};
  let response=await post(input);assert.equal(response.status,200);
  // 관측일이 아닌 날짜는 최근 같은 요일 운행패턴 추정(현재 시각이면 실시간 예측)으로 응답합니다.
  let result=await response.json();assert.equal(result.mode,'regular_pattern');assert.notEqual(result.templateDate,candidate);assert(options.dates.some(d=>d.date===result.templateDate&&d.dayType==='saturday'));
  assert(result.nearbyStops.length>0);assert.equal(result.comparison.status,'unknown');
  const historical=options.dates.find(d=>d.date==='2026-11-28')||options.dates.find(d=>d.dayType==='saturday');
  response=await post({...input,departureAt:historical.date+'T12:00'});assert.equal(response.status,200);assert.equal((await response.json()).mode,'historical_observation_replay');
  assert.equal((await fetch(base+'/api/journeys')).status,405);
  assert.equal((await post(input,{'Origin':'https://example.com'})).status,403);
  assert.equal((await post({...input,departureAt:'2026-02-30T12:00'})).status,400);
  assert.equal((await post({...input,origin:{lat:100,lon:127}})).status,400);
  assert.equal((await post({...input,maxTransfers:1.5})).status,400);
  assert.equal((await post({...input,routeId:'not_a_route'})).status,400);
  response=await fetch(base+'/api/journeys',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'});assert.equal(response.status,400);
  response=await fetch(base+'/api/journeys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({x:'a'.repeat(17000)})});assert.equal(response.status,413);
  response=await fetch(base+'/dashboard/journey-ui.js');assert.equal(response.status,200);
  response=await fetch(base+'/dashboard/journey-ui.css');assert.equal(response.status,200);
  console.log(JSON.stringify({status:'PASS',checks:21,scope:'실제 DB HTTP 입력 검증·관측일/미관측일 모드 분리·정적 파일·동일 출처 제한'}));
 }finally{await new Promise(resolve=>service.server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
