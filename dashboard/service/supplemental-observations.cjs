'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function seconds(text,date){if(text==null||String(text).trim()==='')return null;const value=Date.parse(String(text).replace(' ','T')+'+09:00'),base=Date.parse(date+'T00:00:00+09:00');return Number.isFinite(value)?(value-base)/1000:null;}
function loadSupplemental({root,registration,positions,file=path.join(root,'data/transit/route_audit_20261202/supplemental_observations.json')}={}){
 if(!fs.existsSync(file))return {rows:[],dates:[],status:'not_available'};
 try{
  const bytes=fs.readFileSync(file),input=JSON.parse(bytes),date=input.date;if(input.scope!=='partial_endpoint_observations'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(input.rows))throw Error('invalid_manifest');
  const sources=new Map();for(const receipt of input.sources||[]){const source=path.resolve(root,receipt.source_path),allowed=path.dirname(file)+path.sep;if(!source.startsWith(allowed)||receipt.http_status!==200)throw Error('invalid_source_path');const b=fs.readFileSync(source);if(crypto.createHash('sha256').update(b).digest('hex')!==receipt.sha256)throw Error('source_hash_mismatch');const body=JSON.parse(b),code=String(body.response?.msgHeader?.resultCode);if(!['0','00'].includes(code))throw Error('source_result_error');const values=body.response?.msgBody?.pastArrivalList;const records=Array.isArray(values)?values:values?[values]:[];sources.set(receipt.source_path,{receipt,records});}
  const rows=[];for(const row of input.rows){const source=sources.get(row.source_path),raw=source?.records?.[row.source_row-1];if(!raw||source.receipt.sha256!==row.source_sha256||String(raw.routeId)!==row.route_id||String(raw.stationId)!==row.stop_id||Number(raw.staOrder)!==row.provider_stop_sequence||String(raw.vehId)!==row.vehicle_id||String(raw.routeSeq)!==row.route_sequence)throw Error('source_row_mismatch');
   const arrival=seconds(raw.arrivalDate,date),departure=seconds(raw.depatureDate,date);if(arrival!==row.arrival_seconds||departure!==row.departure_seconds||!Number.isFinite(arrival)||arrival<0||arrival>172800||departure!=null&&(departure<arrival||departure>172800))throw Error('source_time_mismatch');
   const mapped=registration.mapLive(row.route_id,row.provider_stop_sequence,row.stop_id),position=mapped&&positions.get(row.route_id+'|'+mapped.sequence);if(!position||String(position.stop_id)!==row.stop_id)throw Error('registration_mapping_unresolved');
   rows.push({route_id:row.route_id,stop_id:row.stop_id,stop_sequence:mapped.sequence,vehicle_id:row.vehicle_id,route_sequence:row.route_sequence,arrival_seconds:arrival,departure_seconds:departure,source_id:row.source_path,provider_stop_sequence:row.provider_stop_sequence});
  }
  return {rows,dates:[{date,eventCount:rows.length,routeCount:new Set(rows.map(r=>r.route_id)).size,partial:true,supplementalOnly:true,sourceKind:'audited_endpoint_observations'}],status:'verified',date,sourcePath:path.relative(root,file).replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),sourceCount:sources.size};
 }catch(error){return {rows:[],dates:[],status:'rejected',reason:String(error.message),sourcePath:path.relative(root,file).replaceAll('\\','/')};}
}
module.exports={loadSupplemental,seconds};
