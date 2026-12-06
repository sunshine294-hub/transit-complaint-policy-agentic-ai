'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=n=>path.join(__dirname,n),read=n=>JSON.parse(fs.readFileSync(file(n),'utf8')),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const DATE='2026-12-01',prefix='data/transit/route_audit_20261202/';
const seconds=text=>{if(text==null||text==='')return null;const m=/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(text);if(!m)throw Error('unsupported provider timestamp');return (Date.parse(m[1]+'T00:00:00Z')-Date.parse(DATE+'T00:00:00Z'))/1000+Number(m[2])*3600+Number(m[3])*60;};
function main(){
 const sources=[...read('connection_past_sources.json').sources,...read('737_past_arrival_audit.json').sources.filter(s=>s.path.endsWith('_1.source.json')||s.path.endsWith('_3.source.json'))],rows=[];
 for(const source of sources){
  const text=fs.readFileSync(file(source.path),'utf8');if(sha(text)!==source.sha256)throw Error('source hash mismatch');
  const body=JSON.parse(text);if(String(body.response?.msgHeader?.resultCode)!=='0')throw Error('source not successful');
  const raw=body.response.msgBody?.pastArrivalList,events=Array.isArray(raw)?raw:raw?[raw]:[];
  for(const [i,e]of events.entries())rows.push({route_id:String(e.routeId),stop_id:String(e.stationId),provider_stop_sequence:Number(e.staOrder),vehicle_id:String(e.vehId),route_sequence:String(e.routeSeq),arrival_seconds:seconds(e.arrivalDate),departure_seconds:seconds(e.depatureDate),source_path:prefix+source.path,source_sha256:source.sha256,source_row:i+1,provider_run_sequence:String(e.runSeq),provider_arrival_field:'arrivalDate',provider_departure_field:'depatureDate',provider_arrival_text:e.arrivalDate??null,provider_departure_text:e.depatureDate??null,provider_rarrival_text:e.RArrivalDate??null});
 }
 const data={version:1,date:DATE,scope:'partial_endpoint_observations',rows,sources:sources.map(s=>({...s,source_path:prefix+s.path})),interpretation:{timezone:'Asia/Seoul',arrival:'arrivalDate parsed to seconds since service date midnight; missing stays null',departure:'depatureDate provider spelling preserved; parsed to seconds since service date midnight; missing stays null',RArrivalDate:'preserved for evidence only, not substituted for arrivalDate',timestampResolution:'minute',vehicleGrouping:['route_id','vehicle_id','route_sequence'],stationIdentity:['route_id','stop_id','provider_stop_sequence'],futureUse:'Do not use this partial one-date supplement as a regular timetable or automatic template date.'}};
 fs.writeFileSync(file('supplemental_observations.json'),JSON.stringify(data,null,2));
 const provenance=read('provenance.json');provenance.files=Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!=='provenance.json').map(n=>[n,sha(fs.readFileSync(file(n)))]));fs.writeFileSync(file('provenance.json'),JSON.stringify(provenance,null,2));
 console.log(JSON.stringify({date:DATE,rows:rows.length,sources:sources.length,keys:[...new Set(rows.map(r=>[r.route_id,r.stop_id,r.provider_stop_sequence].join('|')))],nullArrival:rows.filter(r=>r.arrival_seconds===null).length,nullDeparture:rows.filter(r=>r.departure_seconds===null).length}));
}
main();
