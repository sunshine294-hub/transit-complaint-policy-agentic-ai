'use strict';
const {randomUUID,createHash}=require('node:crypto');
const RUN_ID=/^route_run_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const canonical=value=>JSON.stringify(value,(key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
const clone=value=>JSON.parse(JSON.stringify(value));
function createRouteSimulationService({db,root,engine,version,clock=()=>new Date().toISOString(),uuid=randomUUID}={}){
 if(!engine){const module=require('./actual-route-simulation.cjs'),references=require('./route-license-reference.cjs').createRouteLicenseReference({db,root});engine=module.createActualRouteSimulation({db,root,licenseReference:id=>references.get(id)});version=version||module.VERSION;}
 version=String(version||engine.VERSION||'actual-route-1');
 db.exec('CREATE TABLE IF NOT EXISTS route_simulation_runs(run_id TEXT PRIMARY KEY,created_at TEXT NOT NULL,engine_version TEXT NOT NULL,input_json TEXT NOT NULL,result_json TEXT NOT NULL,dataset_version TEXT,digest TEXT NOT NULL)');
 const digest=(input,result,v)=>createHash('sha256').update(canonical({type:'actual-route',engineVersion:v,input,result})).digest('hex');
 function getRun(runId){
  if(!RUN_ID.test(String(runId)))return null;
  const row=db.prepare('SELECT * FROM route_simulation_runs WHERE run_id=?').get(runId);if(!row)return null;
  const input=JSON.parse(row.input_json),result=JSON.parse(row.result_json),intact=digest(input,result,row.engine_version)===row.digest;
  let recalculated=false,reason=intact?null:'stored_record_mismatch';
  if(intact&&row.engine_version!==version)reason='engine_version_changed';
  if(intact&&!reason){try{recalculated=canonical(engine.compare(input))===canonical(result);if(!recalculated)reason='source_or_result_changed';}catch{reason='recalculation_failed';}}
  return {runId:row.run_id,type:'actual-route',engine:'actual-route',engineVersion:row.engine_version,createdAt:row.created_at,datasetVersion:row.dataset_version,input,result,digest:row.digest,verified:intact&&recalculated&&!reason,verification:{integrity:intact?'matched':'mismatch',recalculated,reason}};
 }
 function compare(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Object.assign(Error('실제 노선 비교 조건을 확인해 주세요.'),{status:400});
  const input=engine.normalize?engine.normalize(raw):clone(raw),result=engine.compare(input);
  if(!result||typeof result!=='object')throw Object.assign(Error('실제 노선 계산 결과를 확인하지 못했습니다.'),{status:500});
  const actualInput=result.input||input;
  if(canonical(actualInput)!==canonical(input))throw Object.assign(Error('비교 입력과 계산 입력이 일치하지 않습니다.'),{status:500});
  const runId='route_run_'+uuid(),createdAt=clock();if(!RUN_ID.test(runId))throw Error('invalid_route_run_id');
  let datasetVersion=null;try{datasetVersion=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value||null;}catch{}
  db.prepare('INSERT INTO route_simulation_runs VALUES(?,?,?,?,?,?,?)').run(runId,createdAt,version,JSON.stringify(input),JSON.stringify(result),datasetVersion,digest(input,result,version));
  const record=getRun(runId);if(!record.verified)throw Object.assign(Error('동일 입력으로 계산 결과를 재현하지 못했습니다.'),{status:500});return record;
 }
 async function handle(req,res,url,send){
  const pathname=url.pathname;if(!pathname.startsWith('/api/route-simulation/'))return false;
  try{
   if(pathname==='/api/route-simulation/options'){
    if(req.method!=='GET'){send(res,405,{error:'get_required'});return true;}
    const query=Object.fromEntries(url.searchParams);if(Object.keys(query).some(key=>!['routeId','date','direction'].includes(key)))throw Object.assign(Error('노선 선택 조건을 확인해 주세요.'),{status:400});
    send(res,200,engine.options(query));return true;
   }
   if(pathname==='/api/route-simulation/compare'){
    if(req.method!=='POST'){send(res,405,{error:'post_required'});return true;}
    if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return true;}
    let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>16384)throw Object.assign(Error('비교 조건이 너무 큽니다.'),{status:413});chunks.push(chunk);}
    send(res,200,compare(JSON.parse(Buffer.concat(chunks).toString('utf8'))));return true;
   }
   const match=pathname.match(/^\/api\/route-simulation\/runs\/([^/]+)$/);
   if(match){if(req.method!=='GET'){send(res,405,{error:'get_required'});return true;}const record=getRun(match[1]);if(!record)send(res,404,{error:'route_run_not_found'});else send(res,200,record);return true;}
   send(res,404,{error:'route_simulation_endpoint_not_found'});return true;
  }catch(error){const status=error.status||400;send(res,status,{error:'invalid_route_simulation_input',message:status>=500?'실제 노선 계산 결과를 확인하지 못했습니다.':error.message||'노선과 관측 조건을 확인해 주세요.'});return true;}
 }
 return {options:query=>engine.options(query),compare,getRun,handle,VERSION:version};
}
module.exports={createRouteSimulationService,canonical,RUN_ID};
