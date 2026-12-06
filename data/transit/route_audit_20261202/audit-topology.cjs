'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=n=>JSON.parse(fs.readFileSync(path.join(__dirname,n),'utf8'));
const write=(n,x)=>fs.writeFileSync(path.join(__dirname,n),typeof x==='string'?x:JSON.stringify(x,null,2),'utf8');
const distance=(a,b)=>{const r=Math.PI/180,x=Math.sin((b[1]-a[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2;return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));};
async function main(){
 const provenance=read('provenance.json');
 for(const endpoint of ['routeDetail','routeStations']){
  const n=endpoint+'_216000079.source.json';if(fs.existsSync(path.join(__dirname,n)))continue;
  const url='https://m.gbis.go.kr/api/'+endpoint+'?routeId=216000079',at=new Date().toISOString(),response=await fetch(url,{signal:AbortSignal.timeout(12000)}),text=await response.text();write(n,text);
  provenance.sources.push({url,requested_at:at,response_at:new Date().toISOString(),http_status:response.status,path:n,sha256:sha(text)});
 }
 const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
 const mappings=[];
 for(const routeId of ['241335037','241335001']){
  const current=read('routeStations_'+routeId+'.source.json').records.map(s=>({id:String(s.stationId),sequence:Number(s.stationSeq),name:s.stationName,turnSeq:Number(s.turnSeq)}));
  const saved=db.prepare('SELECT stop_id id,stop_sequence sequence FROM route_stops WHERE route_id=? ORDER BY stop_sequence').all(routeId);
  const savedIds=new Set(saved.map(s=>s.id)),withoutNewIds=current.filter(c=>savedIds.has(c.id));
  const globalOrderMatch=withoutNewIds.length===saved.length&&saved.every((s,i)=>s.id===withoutNewIds[i].id);
  const mapped=saved.map((s,i)=>{const candidates=current.filter(c=>c.id===s.id);return {oldSequence:s.sequence,stopId:s.id,candidates:candidates.map(c=>c.sequence),currentSequence:globalOrderMatch?withoutNewIds[i].sequence:candidates.length===1?candidates[0].sequence:null};});
  const exact=saved.length===mapped.length&&mapped.every(m=>m.currentSequence!==null)&&mapped.every((m,i)=>!i||m.currentSequence>mapped[i-1].currentSequence);
  mappings.push({routeId,savedCount:saved.length,currentCount:current.length,uniqueMonotonicIdAlignment:exact,globalOrderMatchAfterRemovingNewIds:globalOrderMatch,mappingMethod:'Remove new-only IDs and verify the complete repeated-ID order; map by retained ordinal occurrence, not name or first ID match.',mapping:mapped,addedStops:current.filter(s=>!saved.some(t=>t.id===s.id)),removedIds:saved.filter(s=>!current.some(t=>t.id===s.id))});
 }
 const rows=read('routeStations_216000007.source.json').records;
 const shapes=JSON.parse(fs.readFileSync(path.join(ROOT,'vulnerability_map/output/route_shapes.json'),'utf8')),model=require(path.join(ROOT,'vulnerability_map/journey-map.js'));
 const route=shapes.routes.find(r=>String(r.id)==='216000007');
 const registry=db.prepare('SELECT rs.stop_id id,rs.stop_sequence sequence,s.name,s.lat,s.lon FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id=? ORDER BY stop_sequence').all('216000007').map(s=>({...s,coordinate:[s.lon,s.lat]}));
 const match=model.alignRoute(route,registry),shapeRows=[];
 for(const [from,to] of [[3,122],[3,125],[7,122],[125,242]]){
  const a=registry.find(s=>s.sequence===from),b=registry.find(s=>s.sequence===to),leg={routeId:'216000007',fromSequence:from,toSequence:to,fromStopId:a.id,toStopId:b.id},clipped=model.clipLeg(leg,route,registry,match);
  const total=clipped.coordinates.slice(1).reduce((sum,p,i)=>sum+distance(clipped.coordinates[i],p),0),chain=registry.filter(s=>s.sequence>=from&&s.sequence<=to),chainMeters=chain.slice(1).reduce((sum,s,i)=>sum+distance(chain[i].coordinate,s.coordinate),0);
  shapeRows.push({fromSequence:from,toSequence:to,fromId:a.id,toId:b.id,fromName:a.name,toName:b.name,shapeStatus:clipped.shapeStatus,storedShapeMeters:total,stopChainMeters:chainMeters,directMeters:distance(a.coordinate,b.coordinate),snapMeters:clipped.snapMeters,turnaroundCrossed:from<123&&to>123});
 }
 const trips=fs.readFileSync(path.join(ROOT,'vulnerability_map/output/gtfs_manse/trips.txt'),'utf8').trim().split(/\r?\n/),columns=trips.shift().replace(/^\uFEFF/,'').split(','),routeColumn=columns.indexOf('route_id');
 const candidate737=read('routeStations_216000079.source.json').records;
 const report={generated_at:new Date().toISOString(),mappings,route123:{turnSequence:123,stations:rows.length,importantStations:rows.filter(s=>s.stationName.includes('남양')||s.stationName.includes('캠핑')||s.stationSeq%20===0||s.turnYn==='Y'),shapeSnapshot:shapes.snapshot_date,shapeSource:shapes.source,shapeRows,conclusion:'3→122 passes 119 forward station steps before turnaround 123. It is a long outward direction, not a journey crossing the turnaround. Opposite-side origin 242 cannot reach stop 125 by forward decreasing sequence; source topology does not support that shortcut.',timeValidation:'170.82-minute modeled segment not independently validated as current running time.'},candidate737:{detail:read('routeDetail_216000079.source.json').record,stops:candidate737.filter(s=>s.stationSeq<=4||s.stationSeq>=69),gtfsTrips:trips.filter(line=>line.split(',')[routeColumn]==='216000079').length,observationCoverage:db.prepare('SELECT service_date,count(*) records FROM observations WHERE route_id=? GROUP BY service_date').all('216000079'),conclusion:'Current official topology offers a short Jeongok harbour→365 Camping City segment, but no 737 trips exist in stored GTFS. A faster same-time connecting itinerary is not confirmed without terminal departure/connection evidence.'}};
 write('topology_audit.json',report);provenance.files=Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!=='provenance.json').map(n=>[n,sha(fs.readFileSync(path.join(__dirname,n)))]));write('provenance.json',provenance);db.close();
 console.log(JSON.stringify({mappings:mappings.map(m=>({routeId:m.routeId,aligned:m.uniqueMonotonicIdAlignment,added:m.addedStops,removed:m.removedIds})),shapes:shapeRows,candidate737:{gtfsTrips:report.candidate737.gtfsTrips,detail:report.candidate737.detail}}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
