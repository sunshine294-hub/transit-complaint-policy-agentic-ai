'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=n=>path.join(__dirname,n),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const dates=['2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27'];
const points=[{stop_id:'233001912',sequence:1},{stop_id:'217000543',sequence:3}];
const sourceFile='endpoint_training_sources.json';
const write=s=>fs.writeFileSync(file(sourceFile),JSON.stringify(s,null,2));
async function main(){
 const old=fs.existsSync(file(sourceFile))?JSON.parse(fs.readFileSync(file(sourceFile),'utf8')):null;
 const report={version:1,route_id:'216000079',training_dates:dates,holdout_dates:['2026-12-01'],sources:old?.sources||[],requests_planned:10};
 let halted=false;
 for(const date of dates)for(const point of points){
  const name=`training_pastArrival_737_${date.replaceAll('-','')}_${point.sequence}.source.json`;
  const retained=report.sources.find(s=>s.service_date===date&&s.provider_stop_sequence===point.sequence&&s.status==='received');
  if(retained&&fs.existsSync(file(name))&&hash(fs.readFileSync(file(name)))===retained.sha256)continue;
  if(halted)continue;
  const url=new URL('https://m.gbis.go.kr/api/pastArrival');for(const [k,v]of Object.entries({routeId:'216000079',stationId:point.stop_id,staOrder:String(point.sequence),sDay:date}))url.searchParams.set(k,v);
  const record={service_date:date,route_id:'216000079',stop_id:point.stop_id,provider_stop_sequence:point.sequence,url:String(url),attempts:[]};
  for(let attempt=0;attempt<2;attempt++){
   const started=new Date().toISOString();
   try{
    const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)}),buffer=Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(file(name),buffer);record.path=name;record.source_path='data/transit/route_audit_20261202/'+name;record.sha256=hash(buffer);record.http_status=response.status;
    record.attempts.push({attempt:attempt+1,started_at:started,completed_at:new Date().toISOString(),http_status:response.status});
    let body;try{body=JSON.parse(buffer.toString('utf8'));}catch{}
    record.application_code=body?.response?.msgHeader?.resultCode??null;record.provider_query_time=body?.response?.msgHeader?.queryTime??null;
    record.status=response.ok&&['0','00','4','04'].includes(String(record.application_code))?'received':'provider_error';
    if([401,403,429].includes(response.status))halted=true;
    break;
   }catch(error){record.status='request_failed';record.attempts.push({attempt:attempt+1,started_at:started,completed_at:new Date().toISOString(),error:error.message,cause:error.cause?.code??null});if(!attempt)await new Promise(resolve=>setTimeout(resolve,700));}
  }
  report.sources=report.sources.filter(s=>!(s.service_date===date&&s.provider_stop_sequence===point.sequence));report.sources.push(record);report.updated_at=new Date().toISOString();write(report);
  console.log(JSON.stringify({date,sequence:point.sequence,status:record.status,http:record.http_status,code:record.application_code,attempts:record.attempts.length}));
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 report.complete=report.sources.filter(s=>s.status==='received').length===10;report.halted_on_authorization_or_rate_limit=halted;write(report);
 console.log(JSON.stringify({complete:report.complete,received:report.sources.filter(s=>s.status==='received').length,planned:10}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
