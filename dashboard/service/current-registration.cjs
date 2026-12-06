'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function align(stored,current){
 const first=[],last=[];let j=0;
 for(let i=0;i<stored.length;i++){while(j<current.length&&String(current[j].stationId)!==String(stored[i].stop_id))j++;if(j===current.length)return null;first[i]=j++;}
 j=current.length-1;for(let i=stored.length-1;i>=0;i--){while(j>=0&&String(current[j].stationId)!==String(stored[i].stop_id))j--;if(j<0)return null;last[i]=j--;}
 const forward=new Map(),reverse=new Map();for(let i=0;i<stored.length;i++)if(first[i]===last[i]){forward.set(Number(stored[i].stop_sequence),Number(current[first[i]].stationSeq));reverse.set(Number(current[first[i]].stationSeq),Number(stored[i].stop_sequence));}
 return {forward,reverse,complete:forward.size===stored.length};
}
function createCurrentRegistration({root,rows,dir=path.join(root,'data/transit/route_audit_20261202')}={}){
 const stored=new Map();for(const row of rows){if(!stored.has(String(row.route_id)))stored.set(String(row.route_id),[]);stored.get(String(row.route_id)).push(row);}for(const list of stored.values())list.sort((a,b)=>a.stop_sequence-b.stop_sequence);
 let cached=new Map(),checkedAt=0,stamp='';
 function refresh(){if(Date.now()-checkedAt<30000)return;checkedAt=Date.now();if(!fs.existsSync(dir))return;const files=fs.readdirSync(dir).filter(f=>/^routeStations_\d+\.source\.json$/.test(f)),proofFile=path.join(dir,'provenance.json');let proof={};try{proof=JSON.parse(fs.readFileSync(proofFile,'utf8'));}catch{}const signature=files.map(f=>f+':'+fs.statSync(path.join(dir,f)).mtimeMs).join('|')+':'+(fs.existsSync(proofFile)?fs.statSync(proofFile).mtimeMs:0);if(signature===stamp)return;
  const next=new Map();for(const file of files){try{const bytes=fs.readFileSync(path.join(dir,file)),sha256=crypto.createHash('sha256').update(bytes).digest('hex'),receipt=(proof.sources||[]).find(s=>s.path===file);if(!receipt||receipt.http_status!==200||receipt.sha256!==sha256)continue;const body=JSON.parse(bytes),current=body.records;if(!Array.isArray(current)||!current.length||current.some(r=>!Number.isInteger(Number(r.stationSeq))||!r.stationId))continue;const id=file.match(/_(\d+)\./)[1],old=stored.get(id)||[],ordered=[...current].sort((a,b)=>a.stationSeq-b.stationSeq);if(new Set(ordered.map(r=>Number(r.stationSeq))).size!==ordered.length)continue;
   const mapping=old.length?align(old,ordered):null,unchanged=old.length===ordered.length&&old.every((r,i)=>String(r.stop_id)===String(ordered[i].stationId)&&Number(r.stop_sequence)===Number(ordered[i].stationSeq));
   next.set(id,{id,current:ordered,old,mapping,status:unchanged?'matched':mapping?.complete?'sequence_changed':'topology_unresolved',sourcePath:path.relative(root,path.join(dir,file)).replaceAll('\\','/'),sourceUrl:receipt.url,verifiedAt:receipt.response_at,sha256});
  }catch{}}
  cached=next;stamp=signature;
 }
 function get(id){refresh();return cached.get(String(id));}
 function currentSequence(routeId,sequence,stationId){const audit=get(routeId);if(!audit?.mapping)return null;const result=audit.mapping.forward.get(Number(sequence)),row=audit.current.find(r=>Number(r.stationSeq)===result);return row&&String(row.stationId)===String(stationId)?result:null;}
 function mapLive(routeId,sequence,stationId){
  const audit=get(routeId),list=stored.get(String(routeId))||[];
  if(audit){const row=audit.current.find(r=>Number(r.stationSeq)===Number(sequence));if(!row||String(row.stationId)!==String(stationId))return null;const mapped=audit.mapping?.reverse.get(Number(sequence)),old=list.find(r=>Number(r.stop_sequence)===mapped);if(old&&String(old.stop_id)===String(stationId))return {sequence:mapped,currentSequence:Number(sequence),status:audit.status,remapped:mapped!==Number(sequence)};return null;}
  const exact=list.find(r=>Number(r.stop_sequence)===Number(sequence)&&String(r.stop_id)===String(stationId));return exact?{sequence:Number(sequence),currentSequence:Number(sequence),status:'stored_key_match',remapped:false}:null;
 }
 function describe(leg){const audit=get(leg.routeId);if(!audit)return {status:'not_checked',travelTimeVerified:false};const from=currentSequence(leg.routeId,leg.fromSequence,leg.fromStopId),to=currentSequence(leg.routeId,leg.toSequence,leg.toStopId);return {status:from!=null&&to!=null?audit.status:'topology_unresolved',currentFromSequence:from,currentToSequence:to,verifiedAt:audit.verifiedAt,sourceUrl:audit.sourceUrl,sourcePath:audit.sourcePath,sourceSha256:audit.sha256,travelTimeVerified:false};}
 return {get,mapLive,currentSequence,describe,summary(){refresh();return [...cached.values()].map(a=>({routeId:a.id,status:a.status,storedStops:a.old.length,currentStops:a.current.length,verifiedAt:a.verifiedAt,sourcePath:a.sourcePath,sha256:a.sha256}));}};
}
module.exports={align,createCurrentRegistration};
