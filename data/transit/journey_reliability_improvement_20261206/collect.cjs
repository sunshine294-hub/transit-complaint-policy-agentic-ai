'use strict';
// Public recorded bus events. Final test requests stay behind an explicit model freeze.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {parse,seconds,SEGMENTS}=require('../journey_reliability_20261206/collect.cjs');
const ROOT=path.resolve(__dirname,'../../..'),OUT=__dirname,PRIVATE=path.join(ROOT,'data/private/journey_reliability_improvement_20261206');
const ENDPOINT='https://m.gbis.go.kr/api/pastArrival',HOLDOUT=['2026-11-27','2026-11-29','2026-11-30','2026-12-01'];
const TRAIN=[];for(let stamp=Date.parse('2026-10-03T12:00:00Z');stamp<=Date.parse('2026-11-26T12:00:00Z');stamp+=86400000){const date=new Date(stamp).toISOString().slice(0,10),day=new Date(stamp).getUTCDay();if(date>='2026-11-08'||day===0||day===6)TRAIN.push(date);}
const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
const relative=file=>path.relative(ROOT,file).replaceAll('\\','/');
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n','utf8');
function requests(dates){return SEGMENTS.flatMap(s=>dates.flatMap(serviceDate=>[{stationId:s.fromStopId,sequence:s.fromSequence},{stationId:s.toStopId,sequence:s.toSequence}].map(e=>({id:[s.routeId,serviceDate,e.sequence].join('_'),serviceDate,routeId:s.routeId,...e}))));}
function derive(ledger){
 const rows=[],daily=[],exclusions={};
 const reject=reason=>{exclusions[reason]=(exclusions[reason]||0)+1;};
 for(const segment of SEGMENTS)for(const serviceDate of [...TRAIN,...HOLDOUT]){
  const sources=ledger.sources.filter(s=>s.routeId===segment.routeId&&s.serviceDate===serviceDate);
  if(sources.length!==2||sources.some(s=>!['received','no_records'].includes(s.status))){daily.push({routeId:segment.routeId,serviceDate,status:'unassessed_missing_or_failed_endpoint',matchedSegments:0});continue;}
  const groups=new Map();let endpointRows=0;
  for(const source of sources){
   const raw=fs.readFileSync(path.join(ROOT,source.path));if(sha(raw)!==source.sha256)throw Error('source_sha_mismatch');
   for(const r of parse(raw,source).rows){endpointRows++;const vehicle=String(r.vehId??''),run=String(r.routeSeq??'');if(!vehicle||!run){reject('missing_vehicle_or_route_sequence');continue;}
    const key=JSON.stringify([vehicle,run]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push({sequence:Number(r.staOrder),departure:seconds(r.depatureDate,serviceDate),arrival:seconds(r.arrivalDate,serviceDate)});
   }
  }
  let matchedSegments=0;
  for(const [key,values]of groups){const starts=new Set(values.filter(r=>r.sequence===segment.fromSequence&&r.departure!==null).map(r=>r.departure)),ends=new Set(values.filter(r=>r.sequence===segment.toSequence&&r.arrival!==null).map(r=>r.arrival));
   if(starts.size!==1||ends.size!==1){reject('missing_or_ambiguous_endpoint');continue;}const departureSeconds=[...starts][0],arrivalSeconds=[...ends][0];
   if(arrivalSeconds<=departureSeconds||arrivalSeconds-departureSeconds>21600){reject('nonpositive_or_over_six_hour_segment');continue;}
   rows.push({serviceDate,routeId:segment.routeId,fromStopId:segment.fromStopId,fromSequence:segment.fromSequence,toStopId:segment.toStopId,toSequence:segment.toSequence,departureSeconds,arrivalSeconds,sourceKind:'provider_past_event',sourceId:sources.map(s=>s.id).sort().join('+'),runKeyHash:sha(serviceDate+'|'+segment.routeId+'|'+key).slice(0,24),partitionRole:HOLDOUT.includes(serviceDate)?'external_holdout':'training_allowed',previouslySeenInProject:HOLDOUT.includes(serviceDate)?segment.routeId==='216000079'&&['2026-11-27','2026-12-01'].includes(serviceDate):null});matchedSegments++;
  }
  daily.push({routeId:segment.routeId,serviceDate,status:matchedSegments?'observed_endpoint_pairs':'no_matched_segments',endpointRows,matchedSegments});
 }
 rows.sort((a,b)=>a.serviceDate.localeCompare(b.serviceDate)||a.routeId.localeCompare(b.routeId)||a.departureSeconds-b.departureSeconds||a.runKeyHash.localeCompare(b.runKeyHash));
 const keys=rows.map(r=>[r.serviceDate,r.routeId,r.runKeyHash].join('|'));if(new Set(keys).size!==keys.length)throw Error('duplicate_paired_run');
 return {schemaVersion:1,collectedAt:ledger.updatedAt,sourceKind:'provider_past_event',eventTimestampResolution:'minute',timeZone:'Asia/Seoul',queryOrReceiptTimeUsedAsArrival:false,trainingMaxDate:'2026-11-26',externalHoldoutDates:HOLDOUT,knownPriorProjectHoldoutExposure:[{routeId:'216000079',serviceDate:'2026-11-27',reason:'included in previous interval-model training'},{routeId:'216000079',serviceDate:'2026-12-01',reason:'analyzed in previous interval-model evaluation'}],holdoutInterpretation:'All four dates are excluded from current candidate selection. Two 737 route-dates were already used in older project analysis; do not call the whole holdout project-unseen.',rows,daily,exclusions};
}
async function main(){
 fs.mkdirSync(OUT,{recursive:true});fs.mkdirSync(PRIVATE,{recursive:true});const file=path.join(OUT,'sources.json'),out=path.join(OUT,'observations.json');
 const design={endpoint:ENDPOINT,segments:SEGMENTS,trainingDates:TRAIN,trainingMaxDate:'2026-11-26',holdoutDates:HOLDOUT,trainingRequests:TRAIN.length*4,holdoutRequests:HOLDOUT.length*4,concurrency:2,maxAttemptsPerRequest:2,grouping:'serviceDate+vehId+routeSeq; unique endpoint departure/arrival; 0<duration<=21600',truthFields:['depatureDate','arrivalDate'],holdoutSeparateUntilModelFrozen:true};
 let ledger;if(fs.existsSync(file)){ledger=JSON.parse(fs.readFileSync(file,'utf8'));if(JSON.stringify(ledger.lock.design)!==JSON.stringify(design))throw Error('frozen_design_changed');}else{ledger={schemaVersion:1,lock:{lockedAt:new Date().toISOString(),beforeAnyNewRequest:true,design},sources:[],priorAttempts:[]};save(file,ledger);}
 if(process.argv.includes('--verify')){let checkedRaw=0;for(const s of ledger.sources){if(!s.path)continue;const raw=fs.readFileSync(path.join(ROOT,s.path));if(sha(raw)!==s.sha256)throw Error('ledger_raw_sha_mismatch');if(['received','no_records'].includes(s.status)&&parse(raw,s).rows.length!==s.endpointRows)throw Error('source_rowcount_mismatch');checkedRaw++;}const rebuilt=derive(ledger),saved=JSON.parse(fs.readFileSync(out,'utf8'));if(JSON.stringify(rebuilt)!==JSON.stringify(saved))throw Error('derived_output_mismatch');console.log(JSON.stringify({status:'PASS',requests:ledger.sources.length,checkedRaw,rows:rebuilt.rows.length,trainingRows:rebuilt.rows.filter(r=>r.partitionRole==='training_allowed').length,holdoutRows:rebuilt.rows.filter(r=>r.partitionRole==='external_holdout').length}));return;}
 const holdout=process.argv.includes('--holdout');
 if(holdout){const i=process.argv.indexOf('--frozen-model');if(i<0||!process.argv[i+1])throw Error('frozen_model_required_before_holdout');const model=path.resolve(ROOT,process.argv[i+1]);const raw=fs.readFileSync(model);if(!ledger.holdoutRelease){ledger.holdoutRelease={releasedAt:new Date().toISOString(),frozenModelPath:relative(model),sha256:sha(raw)};save(file,ledger);}else if(ledger.holdoutRelease.sha256!==sha(raw))throw Error('released_model_changed');}
 if(process.argv.includes('--retry-denied')){const denied=ledger.sources.filter(s=>s.status==='request_or_schema_failed'&&['EACCES','EPERM'].includes(s.errorCode));ledger.priorAttempts.push(...denied);ledger.sources=ledger.sources.filter(s=>!denied.includes(s));save(file,ledger);}
 if(process.argv.includes('--retry-transient')){const transient=ledger.sources.filter(s=>s.stage===(holdout?'holdout':'training')&&s.status==='request_or_schema_failed'&&/TIMEOUT|ECONNRESET|AbortError|TimeoutError/.test(s.errorCode||'')&&ledger.priorAttempts.filter(a=>a.id===s.id&&!['EACCES','EPERM'].includes(a.errorCode)).length<1);ledger.priorAttempts.push(...transient);ledger.sources=ledger.sources.filter(s=>!transient.includes(s));save(file,ledger);}
 const i=process.argv.indexOf('--limit'),limit=i<0?Infinity:Number(process.argv[i+1]);
 if(!(limit>0))throw Error('invalid_limit');
 const pending=requests(holdout?HOLDOUT:TRAIN).filter(r=>!ledger.sources.some(s=>s.id===r.id)).slice(0,limit);let cursor=0,halt=false;
 async function worker(){while(!halt&&cursor<pending.length){const request={...pending[cursor++],requestedAt:new Date().toISOString(),stage:holdout?'holdout':'training'},url=new URL(ENDPOINT);for(const[k,v]of Object.entries({routeId:request.routeId,stationId:request.stationId,staOrder:request.sequence,sDay:request.serviceDate}))url.searchParams.set(k,v);
   try{const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)}),raw=Buffer.from(await response.arrayBuffer()),rawFile=path.join(PRIVATE,request.id+'.'+crypto.randomUUID()+'.source.json');fs.writeFileSync(rawFile,raw,{flag:'wx'});Object.assign(request,{receivedAt:new Date().toISOString(),url:url.href,httpStatus:response.status,path:relative(rawFile),sha256:sha(raw),bytes:raw.length});
    if(!response.ok){request.status='http_error';if([401,403,429].includes(response.status))halt=true;}else{const parsed=parse(raw,request);Object.assign(request,{status:parsed.rows.length?'received':'no_records',providerResultCode:parsed.code,providerQueryTime:parsed.queryTime,endpointRows:parsed.rows.length});}
   }catch(error){request.status='request_or_schema_failed';request.errorCode=String(error?.cause?.code||error?.code||error?.name||'unknown').replace(/[^a-z0-9_-]/gi,'').slice(0,80);if(['EACCES','EPERM'].includes(request.errorCode))halt=true;}
   ledger.sources.push(request);ledger.updatedAt=new Date().toISOString();save(file,ledger);
   console.log(JSON.stringify({stage:request.stage,serviceDate:request.serviceDate,routeId:request.routeId,sequence:request.sequence,status:request.status,endpointRows:request.endpointRows??null}));
  }}
 await Promise.all([worker(),worker()]);ledger.updatedAt=new Date().toISOString();ledger[holdout?'holdoutBatchFinishedAt':'trainingBatchFinishedAt']=ledger.updatedAt;save(file,ledger);const result=derive(ledger);save(out,result);
 console.log(JSON.stringify({status:halt?'HALTED':'COMPLETE',stage:holdout?'holdout':'training',requests:ledger.sources.length,successfulRequests:ledger.sources.filter(r=>r.status==='received').length,rows:result.rows.length,trainingRows:result.rows.filter(r=>r.partitionRole==='training_allowed').length,holdoutRows:result.rows.filter(r=>r.partitionRole==='external_holdout').length,exclusions:result.exclusions}));
}
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:'FAILED',error:String(e.message||e).slice(0,150)}));process.exitCode=1;});
module.exports={derive,TRAIN,HOLDOUT,SEGMENTS};
