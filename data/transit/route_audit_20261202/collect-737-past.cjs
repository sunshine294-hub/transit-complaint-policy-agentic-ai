'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=n=>path.join(__dirname,n),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 const stations=JSON.parse(fs.readFileSync(file('routeStations_216000079.source.json'),'utf8')).records;
 const sources=[],results=[];
 for(const sequence of [1,3,42,70]){
  const stop=stations.find(s=>Number(s.stationSeq)===sequence),url=new URL('https://m.gbis.go.kr/api/pastArrival');
  for(const [k,v] of Object.entries({routeId:'216000079',stationId:String(stop.stationId),staOrder:String(sequence),sDay:'2026-12-01'}))url.searchParams.set(k,v);
  let res;for(let attempt=0;attempt<2;attempt++){try{res=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});break;}catch(error){if(attempt)throw error;await new Promise(resolve=>setTimeout(resolve,700));}}
  const at=new Date().toISOString(),text=await res.text(),name=`pastArrival_737_20261201_${sequence}.source.json`;fs.writeFileSync(file(name),text);
  const b=JSON.parse(text),rows=b.response?.msgBody?.pastArrivalList||[];
  sources.push({url:String(url),requested_at:at,response_at:new Date().toISOString(),http_status:res.status,path:name,sha256:sha(text),result_code:b.response?.msgHeader?.resultCode});results.push({sequence,stopId:String(stop.stationId),stopName:stop.stationName,count:rows.length,rows});
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 fs.writeFileSync(file('737_past_arrival_audit.json'),JSON.stringify({date:'2026-12-01',generated_at:new Date().toISOString(),sources,results,scope:'Official historical observations for specific stops, not a future operational timetable.'},null,2));
 const p=JSON.parse(fs.readFileSync(file('provenance.json'),'utf8'));p.sources.push(...sources);p.files=Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!=='provenance.json').map(n=>[n,sha(fs.readFileSync(file(n)))]));fs.writeFileSync(file('provenance.json'),JSON.stringify(p,null,2));
 console.log(JSON.stringify(results.map(r=>({sequence:r.sequence,name:r.stopName,count:r.count,rows:r.rows.map(s=>({veh:s.vehId,routeSeq:s.routeSeq,runSeq:s.runSeq,arrival:s.arrivalDate,departure:s.depatureDate}))}))));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
