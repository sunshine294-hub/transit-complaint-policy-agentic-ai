'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const LEGACY='data/followup/service/new_public_20261125/gbis_h404_2026-11-08_to_2026-11-24';
const RECENT='data/transit/schedule_alternatives_20261128/gbis_h404_2026-11-25_to_2026-11-26';
const FILES=[LEGACY+'.csv',LEGACY+'_coverage.csv',RECENT+'.csv',RECENT+'_coverage.csv',RECENT+'.source.jsonl'];
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function identity(r){return [r.service_date||r.requested_service_date,r.routeId,r.stationId,r.staOrder,r.vehId,r.routeSeq,r.runSeq,r.arrivalDate||'',r.depatureDate||''];}
function token(value){return value?'vehicle_'+sha('H404-public-research-v1|'+String(value)).slice(0,16):'';}
function loadSupplementalData(root=ROOT){
 const {csv}=require('./build-db.cjs');
 const files=FILES.map(relative=>{const contents=fs.readFileSync(path.join(root,relative));return {path:relative,sha256:sha(contents),contents:contents.toString('utf8')};});
 const inputs=[{observations:csv(files[0].contents),coverage:csv(files[1].contents),source:files[0].path,coverageSource:files[1].path},{observations:csv(files[2].contents),coverage:csv(files[3].contents),source:files[2].path,coverageSource:files[3].path}];
 const positions=new Map();
 for(const input of inputs){
  const counts=new Map();
  for(const r of input.observations){
   const date=r.service_date,sequence=Number(r.staOrder);
   if(!/^2026-11-\d{2}$/.test(date)||r.routeId!=='233000378'||r.infotm!==date.replaceAll('-','')||!Number.isInteger(sequence)||sequence<1||sequence>124)throw Error('supplemental_event_metadata_mismatch');
   const key=[date,r.routeId,r.stationId,r.staOrder].join('|');counts.set(key,(counts.get(key)||0)+1);
   const old=positions.get(sequence);if(old&&old!==r.stationId)throw Error('supplemental_stop_sequence_conflict');positions.set(sequence,r.stationId);
  }
  const seen=new Set();
  for(const r of input.coverage){const key=[r.service_date,r.route_id,r.station_id,r.stop_sequence].join('|');if(seen.has(key)||r.route_id!=='233000378'||r.status!=='events_returned'||Number(r.event_count)!==(counts.get(key)||0))throw Error('supplemental_coverage_mismatch');seen.add(key);}
  if(seen.size!==counts.size)throw Error('supplemental_coverage_incomplete');
 }
 // Validate all newly acquired records against the preserved response, including
 // its stable pseudonym. Internal raw vehicle identifiers are never returned.
 const rawCounts=new Map();let queries=0;
 for(const line of files[4].contents.split(/\r?\n/).filter(Boolean)){
  const q=JSON.parse(line);queries++;
  const response=q.payload?.response,code=String(response?.msgHeader?.resultCode);let events=response?.msgBody?.pastArrivalList||[];if(!Array.isArray(events))events=[events];
  if(q.error||q.http_status!==200||code!=='0'||!events.length)throw Error('supplemental_raw_query_invalid');
  for(const e of events){if(String(e.routeId)!==String(q.routeId)||String(e.stationId)!==String(q.stationId)||String(e.staOrder)!==String(q.staOrder)||String(e.infotm)!==q.sDay.replaceAll('-',''))throw Error('supplemental_raw_metadata_mismatch');
   const key=JSON.stringify(identity({service_date:q.sDay,routeId:String(e.routeId),stationId:String(e.stationId),staOrder:String(e.staOrder),vehId:token(e.vehId),routeSeq:String(e.routeSeq??''),runSeq:String(e.runSeq??''),arrivalDate:e.arrivalDate||'',depatureDate:e.depatureDate||''}));rawCounts.set(key,(rawCounts.get(key)||0)+1);
  }
 }
 for(const r of inputs[1].observations){const key=JSON.stringify(identity(r));if(!rawCounts.get(key))throw Error('supplemental_raw_csv_mismatch');rawCounts.set(key,rawCounts.get(key)-1);}
 if([...rawCounts.values()].some(n=>n!==0)||queries!==248||inputs[1].observations.length!==5336)throw Error('supplemental_raw_csv_count_mismatch');
 const hashes=files.map(({path,sha256})=>({path,sha256}));
 return {inputs,hashes,fingerprint:sha(JSON.stringify(hashes)),positions,inputRows:inputs.reduce((n,x)=>n+x.observations.length,0)};
}
function importSupplementalData(db,{root=ROOT,force=false}={}){
 const positions=db.prepare("SELECT stop_sequence,stop_id FROM route_stops WHERE route_id='233000378'").all();
 // Do not inject the production network into isolated fixtures or unrelated DBs.
 if(positions.length!==124)return {skipped:true,reason:'complete_h404_network_required',addedObservations:0};
 const loaded=loadSupplementalData(root);
 const previous=db.prepare("SELECT value FROM metadata WHERE key='supplemental_observations_fingerprint'").get()?.value;
 if(!force&&previous===loaded.fingerprint)return {skipped:true,reason:'unchanged_sources',addedObservations:0,fingerprint:loaded.fingerprint};
 for(const p of positions)if(loaded.positions.get(p.stop_sequence)!==p.stop_id)throw Error('supplemental_network_mismatch');
 const {serviceSeconds}=require('./build-db.cjs');
 const now=new Date().toISOString(),before=db.prepare('SELECT count(*) n FROM observations').get().n;
 const beforeCoverage=db.prepare('SELECT count(*) n FROM observation_coverage').get().n;
 db.exec('SAVEPOINT import_supplemental_observations');
 try{
  const source=db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?,?)');
  for(const file of loaded.hashes)source.run(file.path,file.path,file.sha256,file.path.endsWith('_coverage.csv')?'query_status':'observed','2026-11-08..2026-11-26',now);
  const insert=db.prepare('INSERT OR IGNORE INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const coverage=db.prepare('INSERT OR IGNORE INTO observation_coverage VALUES(?,?,?,?,?,?,?,?)');
  for(const input of loaded.inputs){
   for(const r of input.observations){const [date,route,stop,sequence,vehicle,routeSeq,runSeq,arrival,departure]=identity(r);insert.run(sha(JSON.stringify(identity(r))),date,route,stop,Number(sequence),vehicle||null,routeSeq||null,runSeq||null,arrival||null,departure||null,serviceSeconds(date,arrival),serviceSeconds(date,departure),input.source);}
   for(const r of input.coverage)coverage.run(r.service_date,r.route_id,r.station_id,Number(r.stop_sequence),r.status,Number(r.event_count),r.fetched_at_kst||r.query_time_kst||null,input.coverageSource);
  }
  const addedObservations=db.prepare('SELECT count(*) n FROM observations').get().n-before;
  const addedCoverage=db.prepare('SELECT count(*) n FROM observation_coverage').get().n-beforeCoverage;
  const meta=db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)'),version=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value||'';
  if(previous!==loaded.fingerprint)meta.run('version',sha(JSON.stringify({previousVersion:version,supplementalObservations:loaded.fingerprint})));
  meta.run('supplemental_observations_fingerprint',loaded.fingerprint);meta.run('supplemental_observations_imported_at',now);
  const result={skipped:false,inputRows:loaded.inputRows,addedObservations,duplicateObservations:loaded.inputRows-addedObservations,addedCoverage,fingerprint:loaded.fingerprint,serviceDates:db.prepare("SELECT DISTINCT service_date FROM observations WHERE route_id='233000378' ORDER BY service_date").all().map(r=>r.service_date)};
  meta.run('supplemental_observations_summary',JSON.stringify(result));db.exec('RELEASE import_supplemental_observations');return result;
 }catch(error){db.exec('ROLLBACK TO import_supplemental_observations;RELEASE import_supplemental_observations');throw error;}
}
module.exports={FILES,loadSupplementalData,importSupplementalData};
