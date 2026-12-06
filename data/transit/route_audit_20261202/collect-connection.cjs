'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=n=>path.join(__dirname,n),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 const tasks=[['241335037','233002598','38','Geumdang village hall toward Sagang'],['241335037','233000267','42','Sagang orthopedics turn'],['233000140','233000858','90','Sagang toward Jeongok'],['233000140','233001886','104','Jeongok arrival']];
 const sources=[],results=[];
 for(const [routeId,stationId,staOrder,label]of tasks){
  const url=new URL('https://m.gbis.go.kr/api/pastArrival');for(const [k,v]of Object.entries({routeId,stationId,staOrder,sDay:'2026-12-01'}))url.searchParams.set(k,v);
  let response;const at=new Date().toISOString();for(let attempt=0;attempt<2;attempt++){try{response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});break;}catch(error){if(attempt)throw error;await new Promise(resolve=>setTimeout(resolve,700));}}
  const text=await response.text(),name=`pastArrival_${routeId}_20261201_${staOrder}.source.json`;fs.writeFileSync(file(name),text);const body=JSON.parse(text),raw=body.response?.msgBody?.pastArrivalList,rows=raw?(Array.isArray(raw)?raw:[raw]):[];
  sources.push({url:String(url),requested_at:at,response_at:new Date().toISOString(),http_status:response.status,path:name,sha256:sha(text),result_code:body.response?.msgHeader?.resultCode});results.push({routeId,stationId,staOrder,label,rows});await new Promise(resolve=>setTimeout(resolve,500));
 }
 fs.writeFileSync(file('connection_past_sources.json'),JSON.stringify({date:'2026-12-01',sources,results},null,2));
 const p=JSON.parse(fs.readFileSync(file('provenance.json'),'utf8'));p.sources.push(...sources);p.files=Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!=='provenance.json').map(n=>[n,sha(fs.readFileSync(file(n)))]));fs.writeFileSync(file('provenance.json'),JSON.stringify(p,null,2));
 console.log(JSON.stringify(results.map(r=>({...r,rows:r.rows.map(s=>({vehicle:s.vehId,routeSeq:s.routeSeq,seq:s.staOrder,station:s.stationId,arrival:s.arrivalDate,departure:s.depatureDate}))}))));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
