'use strict';
// GBIS 공개 차량위치 조회(busLocationsOfRoute)로 노선별 차량의 잔여석·혼잡도·위치를 주기적으로 기록한다.
// 인증키 없음. 번호판은 저장하지 않고 차량ID는 로컬 salt로 해시한다(같은 차량의 정류장별 변화 추적용).
//   광역(직행좌석 11): node data/transit/seat_depletion_20261201/collect-seats.cjs
//   일반형(13)·마을(30): node data/transit/seat_depletion_20261201/collect-seats.cjs --routes routes_local.json --raw raw_local --interval 120
//   옵션: [--interval 60] [--until 2026-12-05T12:00:00+09:00] [--once] [--routes routes.json] [--raw raw] [--build build-seat-profile.cjs]
// 네트워크 끊김: 요청마다 최대 2회 재시도하고, 연속 3회 네트워크 오류면 회차를 멈추고 15초마다 연결을 확인하다가 복구되면 바로 재개한다.
// 프로세스가 죽는 경우는 run-collector.ps1 이 다시 띄운다.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d;};
const DIR=__dirname,RAW=path.resolve(DIR,arg('raw','raw'));fs.mkdirSync(RAW,{recursive:true});
const ROUTES=JSON.parse(fs.readFileSync(path.resolve(DIR,arg('routes','routes.json')),'utf8')).routes;
const saltPath=path.join(DIR,'.vehicle_salt');
if(!fs.existsSync(saltPath))fs.writeFileSync(saltPath,crypto.randomBytes(16).toString('hex'));
const salt=fs.readFileSync(saltPath,'utf8').trim();
const vh=v=>crypto.createHash('sha256').update(salt+String(v)).digest('hex').slice(0,12);
const interval=Number(arg('interval',60))*1000,until=Date.parse(arg('until','2026-12-05T12:00:00+09:00')),once=process.argv.includes('--once');
const URL_='https://m.gbis.go.kr/api/busLocationsOfRoute?routeId=';
const OFFLINE_PROBE_MS=15000,OFFLINE_AFTER=3;
// --build <스크립트>: 30분마다 프로파일을 다시 만든다(서버는 파일 변경을 자동 반영). 실패해도 수집은 계속한다.
const BUILD=arg('build',null),BUILD_MS=30*60000;let lastBuild=0;
function maybeBuild(){if(!BUILD||Date.now()-lastBuild<BUILD_MS)return;lastBuild=Date.now();require('node:child_process').execFile(process.execPath,[path.resolve(DIR,BUILD)],{timeout:10*60000},(e)=>console.log(new Date().toISOString(),'profile build',e?'failed: '+e.message.split('\n')[0]:'ok'));}
let stop=false;for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{stop=true;});
process.on('uncaughtException',e=>console.error(new Date().toISOString(),'uncaught',e?.message||e));
process.on('unhandledRejection',e=>console.error(new Date().toISOString(),'unhandled',e?.message||e));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function kstHour(t){return new Date(t+9*3600000).toISOString().slice(0,13).replace(/[-T]/g,'');}
async function pollOnce(route){
  const at=Date.now();
  try{
    const res=await fetch(URL_+route.route_id,{signal:AbortSignal.timeout(15000),headers:{'User-Agent':'manse-seat-study/1.0'}});
    if(!res.ok)return {at,error:'http_'+res.status,rows:[]};
    const body=JSON.parse(await res.text()),h=body.response?.msgHeader||{};
    const code=String(h.resultCode??'');
    let list=body.response?.msgBody?.busLocationList||[];if(!Array.isArray(list))list=[list];
    if(code==='4')return {at,queryTime:h.queryTime,rows:[]};
    if(code!=='0')return {at,error:'provider_'+code,rows:[]};
    return {at,queryTime:h.queryTime,rows:list.filter(Boolean).map(v=>({veh:vh(v.vehId),seq:Number(v.stationSeq),station:String(v.stationId),seats:Number.isInteger(v.remainSeatCnt)?v.remainSeatCnt:null,crowded:v.crowded??null,state:v.stateCd??null,endBus:v.endBus??null}))};
  }catch(e){return {at,error:'network_'+String(e?.cause?.code||e?.name||'error').replace(/[^A-Za-z0-9_]/g,'').slice(0,30),rows:[],network:true};}
}
async function poll(route){
  let out=await pollOnce(route);
  for(const wait of [2000,5000]){if(!out.network||stop)break;await sleep(wait);out=await pollOnce(route);}
  return out;
}
function record(route,out){
  fs.appendFileSync(path.join(RAW,'seats-'+kstHour(out.at)+'.ndjson'),JSON.stringify({at:out.at,queryTime:out.queryTime??null,route_id:route.route_id,error:out.error??null,rows:out.rows})+'\n');
}
async function waitOnline(){
  const since=Date.now();console.log(new Date().toISOString(),'network down; probing every',OFFLINE_PROBE_MS/1000,'s');
  while(!stop&&Date.now()<until){await sleep(OFFLINE_PROBE_MS);const out=await pollOnce(ROUTES[0]);if(!out.network){console.log(new Date().toISOString(),'network back after',Math.round((Date.now()-since)/1000),'s');return;}}
}
(async()=>{
  console.log(new Date().toISOString(),'seat collector routes',ROUTES.length,'interval',interval/1000,'until',new Date(until).toISOString(),'raw',RAW);
  while(!stop&&Date.now()<until){
    const started=Date.now();let ok=0,fail=0,veh=0,netRun=0,offline=false;
    for(const r of ROUTES){if(stop)break;const out=await poll(r);
      if(out.network){netRun++;fail++;if(netRun>=OFFLINE_AFTER){offline=true;break;}continue;}
      netRun=0;if(out.error)fail++;else ok++;veh+=out.rows.length;record(r,out);
      await sleep(300);}
    console.log(new Date().toISOString(),'cycle ok',ok,'fail',fail,'vehicles',veh,'ms',Date.now()-started,offline?'(offline)':'');
    if(offline){await waitOnline();continue;}
    maybeBuild();
    if(once)break;
    await sleep(Math.max(1000,interval-(Date.now()-started)));
  }
  console.log(new Date().toISOString(),'seat collector stopped');
  process.exit(0);
})();
