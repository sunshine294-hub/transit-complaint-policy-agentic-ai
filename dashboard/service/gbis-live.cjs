'use strict';
// GBIS stationArrivals parsing + prediction log shared by the server and the collector.
const PUBLIC_ENDPOINT='https://m.gbis.go.kr/api/stationArrivals';
const num=v=>v!==''&&v!=null&&Number.isFinite(Number(v))?Number(v):null;
const clockSeconds=v=>{const m=String(v||'').match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*3600+Number(m[2])*60:null;};
function parseStationArrivals(body) {
  const code=String(body?.response?.msgHeader?.resultCode??'');
  if(code!=='0'&&code!=='00'&&code!=='4'&&code!=='04')throw new Error('provider_result_'+code);
  let raw=body.response?.msgBody?.busArrivalList||[];if(!Array.isArray(raw))raw=[raw];
  return raw.filter(v=>v&&v.routeId).map(v=>{
    const buses=[1,2].map(k=>({sec:num(v['predictTimeSec'+k])??(num(v['predictTime'+k])===null?null:num(v['predictTime'+k])*60),plate:String(v['plateNo'+k]||''),away:num(v['locationNo'+k]),end:num(v['endBus'+k])===1})).filter(b=>b.sec!==null&&b.sec>=0);
    let first=clockSeconds(v.firstTime),last=clockSeconds(v.lastTime);if(first!==null&&last!==null&&last<=first)last+=86400;
    return {routeId:String(v.routeId),routeName:String(v.routeName??''),staOrder:Number(v.staOrder),predSecs:buses.map(b=>b.sec),plateNos:buses.map(b=>b.plate),stopsAway:buses.map(b=>b.away),endBus:buses.map(b=>b.end),firstSeconds:first,lastSeconds:last,ended:v.drvEnd==='Y'};
  });
}
function ensureLog(db){db.exec('CREATE TABLE IF NOT EXISTS prediction_log(id INTEGER PRIMARY KEY,polled_at INTEGER,station_id TEXT,route_id TEXT,sta_order INTEGER,plate TEXT,pred_sec REAL,stops_away INTEGER,end_bus INTEGER);CREATE INDEX IF NOT EXISTS prediction_log_station ON prediction_log(station_id,polled_at);');
  // Dedupe key includes sta_order: a route can serve the same station twice (loop). Clean old duplicates once.
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='prediction_log_unique'").get()){
    db.exec("DELETE FROM prediction_log WHERE id NOT IN (SELECT min(id) FROM prediction_log GROUP BY polled_at,station_id,route_id,sta_order,ifnull(plate,''))");
    db.exec("CREATE UNIQUE INDEX prediction_log_unique ON prediction_log(polled_at,station_id,route_id,sta_order,ifnull(plate,''))");
  }
}
// One row per route even with no bus (plate NULL) so the poll time of the station is known.
const COLUMNS=['polled_at','station_id','route_id','sta_order','plate','pred_sec','stops_away','end_bus'];
function predictionRows(station,items,polledAt=Date.now()){
  const rows=[];for(const it of items){if(!it.predSecs.length)rows.push([polledAt,station,it.routeId,it.staOrder,null,null,null,0]);it.predSecs.forEach((s,k)=>rows.push([polledAt,station,it.routeId,it.staOrder,it.plateNos[k]||null,s,it.stopsAway[k],it.endBus[k]?1:0]));}
  return rows;
}
function insertRows(db,rows){
  const ins=db.prepare('INSERT OR IGNORE INTO prediction_log('+COLUMNS.join(',')+') VALUES(?,?,?,?,?,?,?,?)');let n=0;
  db.exec('BEGIN');try{for(const r of rows)n+=Number(ins.run(...r).changes);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return n;
}
const logPredictions=(db,station,items,polledAt=Date.now())=>insertRows(db,predictionRows(station,items,polledAt));
// GBIS stalls (~10 s) beyond ~20 parallel requests: cap concurrency, short timeout, one retry.
function createFetcher(fetcher=fetch,{concurrency=6,timeoutMs=3000}={}){
  let active=0;const queue=[];
  const slot=()=>new Promise(r=>{if(active<concurrency){active++;r();}else queue.push(r);});
  const release=()=>{const next=queue.shift();if(next)next();else active--;};
  return async function fetchStation(station){
    await slot();
    try{for(let attempt=0;;attempt++){try{const u=new URL(PUBLIC_ENDPOINT);u.searchParams.set('stationId',station);const res=await fetcher(u,{signal:AbortSignal.timeout(timeoutMs)});if(!res.ok)throw new Error('upstream_http_'+res.status);return parseStationArrivals(await res.json());}catch(e){if(attempt>=1)throw e;}}}
    finally{release();}
  };
}
module.exports={PUBLIC_ENDPOINT,parseStationArrivals,ensureLog,logPredictions,predictionRows,insertRows,createFetcher,clockSeconds,COLUMNS};
