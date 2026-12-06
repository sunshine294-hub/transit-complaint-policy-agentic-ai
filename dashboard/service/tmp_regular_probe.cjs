
const {DatabaseSync}=require('node:sqlite');const {createRouting}=require('./routing.cjs');
const db=new DatabaseSync(__dirname+'/transit.sqlite',{readOnly:true});const r=createRouting(db);
const stops=r.options().stops;const a=stops.find(s=>s.name.includes('바이오단지'))||stops[0];const b=stops.find(s=>s.name.includes('북양교차로'))||stops[5];
(async()=>{for(const dt of ['2026-12-01T08:00','2026-12-05T10:00','2026-12-25T10:00']){
 const t0=Date.now();const res=await r.searchLive({departureAt:dt,origin:{stopId:a.stop_id},destination:{stopId:b.stop_id}},async()=>null,Date.parse('2026-11-29T04:00:00Z'));
 const j=res.journeys[0];console.log(dt,res.mode,res.serviceDayType,res.holiday,res.templateDate,res.provenance.kind,res.provenance.gtfs&&res.provenance.gtfs.trips,j?{total:j.totalMinutes.toFixed(1),wait:j.waitMinutes.toFixed(1),legs:j.legs.filter(l=>l.type==='bus').map(l=>l.routeName||l.routeId)}:res.status,(Date.now()-t0)+'ms');}})();
