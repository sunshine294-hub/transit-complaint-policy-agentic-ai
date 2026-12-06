'use strict';
// Polls GBIS stationArrivals along given routes and logs every prediction.
//   DB mode (local):  node collect-predictions.cjs [--routes 99-1,22-4] [--minutes 20] [--interval 60] [--every 3]
//   Export stations:  node collect-predictions.cjs --export-stations collector-stations.json [--routes ...] [--every 3]
//   Server mode (no DB, for an always-on machine; --minutes 0 = forever):
//                     node collect-predictions.cjs --stations collector-stations.json --out ./predictions --minutes 0
//   Import later:     node import-predictions.cjs ./predictions
const fs=require('node:fs'),path=require('node:path');
const gbis=require('./gbis-live.cjs');
const arg=(k,d)=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:d;};
const keepDays=Number(arg('keep-days',14)),minutes=Number(arg('minutes',20)),interval=Number(arg('interval',60))*1000,every=Number(arg('every',3)),out=arg('out',null);
function stationsFromDb(db){
  const names=arg('routes','22-4,10,99-1,H120B,123,1008,12').split(',');
  const routes=db.prepare('SELECT route_id,name FROM routes WHERE name IN ('+names.map(()=>'?').join(',')+')').all(...names);
  return {routes:routes.map(r=>r.name),stations:[...new Set(routes.flatMap(r=>db.prepare('SELECT stop_id FROM route_stops WHERE route_id=? ORDER BY stop_sequence').all(r.route_id).map(x=>x.stop_id).filter((_,i)=>i%every===0)))]};
}
let db=null,list;
if(arg('stations',null))list=JSON.parse(fs.readFileSync(arg('stations'),'utf8'));
else{const {DatabaseSync}=require('node:sqlite');db=new DatabaseSync(require('./build-db.cjs').DB_PATH);db.exec('PRAGMA busy_timeout=5000');list=stationsFromDb(db);}
if(arg('export-stations',null)){fs.writeFileSync(arg('export-stations'),JSON.stringify({exportedAt:new Date().toISOString(),every,...list},null,1));console.log('stations',list.stations.length,'->',arg('export-stations'));process.exit(0);}
if(out)fs.mkdirSync(out,{recursive:true});else gbis.ensureLog(db);
// File mode: one NDJSON file per KST hour; each line is [polled_at,station_id,route_id,sta_order,plate,pred_sec,stops_away,end_bus].
function save(station,items,at){
  if(!out)return gbis.logPredictions(db,station,items,at);
  const hour=new Date(at+9*3600000).toISOString().slice(0,13).replace(/[-T]/g,'');
  fs.appendFileSync(path.join(out,'predictions-'+hour+'.ndjson'),gbis.predictionRows(station,items,at).map(r=>JSON.stringify(r)).join('\n')+'\n');
}
// Retention (DB mode): drop rows older than --keep-days (default 14) and fold the WAL back into the DB.
// Runs at start and hourly; freed pages are reused, so the file stops growing at about keepDays of data.
function maintain(){
  if(!db||!(keepDays>0))return;
  try{const deleted=db.prepare('DELETE FROM prediction_log WHERE polled_at<?').run(Date.now()-keepDays*86400000).changes;
    const ck=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    console.log(new Date().toISOString(),'retention keep',keepDays+'d','deleted',deleted,'checkpoint',JSON.stringify(ck));}
  catch(e){console.log(new Date().toISOString(),'retention error',e.message);}
}
const fetchStation=gbis.createFetcher(fetch);
console.log(new Date().toISOString(),'routes',list.routes.join(','),'stations',list.stations.length,'minutes',minutes||'forever',out?'out '+out:'db');
let stop=false;for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{stop=true;});
const sleepMs=ms=>new Promise(r=>setTimeout(r,ms));
// Network down (every station failed): back off 10 s -> 5 min probing one station, resume when it answers.
async function waitOnline(){
  let wait=10000;console.log(new Date().toISOString(),'offline: 재연결 대기');
  while(!stop){await sleepMs(wait);try{await fetchStation(list.stations[0]);console.log(new Date().toISOString(),'reconnected');return;}catch{wait=Math.min(wait*2,300000);}}
}
(async()=>{
  const end=minutes>0?Date.now()+minutes*60000:Infinity;let cycle=0;maintain();
  while(!stop&&Date.now()<end){
    const start=Date.now();let ok=0,fail=0;
    await Promise.all(list.stations.map(async s=>{try{const items=await fetchStation(s);save(s,items,Date.now());ok++;}catch{fail++;}}));
    console.log(new Date().toISOString(),'cycle',++cycle,'ok',ok,'fail',fail,'ms',Date.now()-start);
    if(cycle%60===0)maintain();
    if(!ok&&fail){await waitOnline();continue;}
    while(!stop&&Date.now()-start<interval)await new Promise(r=>setTimeout(r,Math.min(1000,interval-(Date.now()-start))));
  }
})();
