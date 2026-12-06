'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const write=(name,value)=>fs.writeFileSync(path.join(__dirname,name),typeof value==='string'?value:JSON.stringify(value,null,2),'utf8');
const routeIds=['241335037','233000140','216000007','241335001'];
async function main(){
 const reprocess=process.argv.includes('--reprocess');
 const sources=reprocess?JSON.parse(fs.readFileSync(path.join(__dirname,'provenance.json'),'utf8')).sources:[];
 if(!reprocess){
 for(const id of routeIds)for(const endpoint of ['routeDetail','routeStations']){
  const url=`https://m.gbis.go.kr/api/${endpoint}?routeId=${id}`,at=new Date().toISOString(),res=await fetch(url,{signal:AbortSignal.timeout(12000)}),text=await res.text(),name=endpoint+'_'+id+'.source.json';
  write(name,text);let body;try{body=JSON.parse(text);}catch{}
  sources.push({url,requested_at:at,response_at:new Date().toISOString(),http_status:res.status,path:name,sha256:hash(text),result_code:body?.response?.msgHeader?.resultCode});
 }
 for(const id of ['233002596','233002598']){
  const url=`https://m.gbis.go.kr/api/stationArrivals?stationId=${id}`,at=new Date().toISOString(),res=await fetch(url,{signal:AbortSignal.timeout(12000)}),text=await res.text(),name='stationArrivals_'+id+'.source.json';
  write(name,text);sources.push({url,requested_at:at,response_at:new Date().toISOString(),http_status:res.status,path:name,sha256:hash(text)});
 }
 }
 const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
 const {createRouting}=require(path.join(ROOT,'dashboard/service/routing.cjs')),routing=createRouting(db);
 const input={origin:{lat:37.191799997855036,lon:126.74245000058066},destination:{lat:37.20166670449816,lon:126.6445832996276},departureAt:'2026-12-02T08:00',walkMinutes:15,maxTransfers:2};
 const result=await routing.searchLive(input,async()=>null,Date.parse('2026-12-01T00:00:00Z'));write('stored_model_result.json',{input,result});
 const current=[];
 for(const routeId of routeIds){
  const detail=JSON.parse(fs.readFileSync(path.join(__dirname,'routeDetail_'+routeId+'.source.json'),'utf8'));
  const source=JSON.parse(fs.readFileSync(path.join(__dirname,'routeStations_'+routeId+'.source.json'),'utf8'));
  const stationBody=source.response?.msgBody||{},details=detail.record||detail.response?.msgBody||{};
  const stationArray=source.records||Object.values(stationBody).find(Array.isArray)||[];
  const saved=db.prepare('SELECT route_id,stop_id,stop_sequence,direction,boardable FROM route_stops WHERE route_id=? ORDER BY stop_sequence').all(routeId);
  const normalized=stationArray.map(s=>({sequence:Number(s.stationSeq),id:String(s.stationId),name:s.stationName,turnSeq:s.turnSeq,turnYn:s.turnYn,x:s.x,y:s.y}));
  const savedPairs=new Set(saved.map(s=>s.stop_sequence+'|'+s.stop_id)),livePairs=new Set(normalized.map(s=>s.sequence+'|'+s.id));
  current.push({routeId,detail:details,station_count:normalized.length,saved_count:saved.length,added:normalized.filter(s=>!savedPairs.has(s.sequence+'|'+s.id)),removed:saved.filter(s=>!livePairs.has(s.stop_sequence+'|'+s.stop_id)),stations:normalized});
 }
 const stopMap=new Map(db.prepare('SELECT stop_id,name,lat,lon FROM stops').all().map(s=>[s.stop_id,s]));
 const journeys=result.journeys.map(j=>({...j,legs:j.legs.map(l=>({...l,fromStop:stopMap.get(l.fromStopId),toStop:stopMap.get(l.toStopId),currentOrderMatch:l.type==='bus'?(()=>{const route=current.find(r=>r.routeId===l.routeId);return !!route?.stations.some(s=>s.sequence===l.fromSequence&&s.id===l.fromStopId)&&!!route?.stations.some(s=>s.sequence===l.toSequence&&s.id===l.toStopId);})():null}))}));
 write('current_route_comparison.json',{generated_at:new Date().toISOString(),input,modelMode:result.mode,modelSourceHash:hash(fs.readFileSync(path.join(ROOT,'dashboard/service/routing.cjs'))),current,journeys,scope:'Current official route topology checked against stored registration. Modeled journey times are not validated as current departures or actual travel.'});
 write('provenance.json',{generated_at:new Date().toISOString(),sources,files:Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!== 'provenance.json').map(n=>[n,hash(fs.readFileSync(path.join(__dirname,n)))]))});db.close();
 console.log(JSON.stringify({sources:sources.length,current:current.map(r=>({routeId:r.routeId,stations:r.station_count,saved:r.saved_count,added:r.added.length,removed:r.removed.length})),journeys:journeys.map(j=>({minutes:j.totalMinutes,legs:j.legs.filter(l=>l.type==='bus').map(l=>({route:l.routeName,from:l.fromStop?.name,to:l.toStop?.name,sequence:[l.fromSequence,l.toSequence],currentOrderMatch:l.currentOrderMatch,minutes:l.minutes}))}))}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
