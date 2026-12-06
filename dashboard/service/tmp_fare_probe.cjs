
const {DatabaseSync}=require('node:sqlite');const {createRouting}=require('./routing.cjs');
const db=new DatabaseSync(__dirname+'/transit.sqlite',{readOnly:true});const r=createRouting(db);
const stops=r.options().stops;const a=stops.find(s=>s.name.includes('바이오단지'));const b=stops.find(s=>s.name.includes('수원역환승센터'));
(async()=>{for(const [dt,extra] of [['2026-12-01T08:00',{}],['2026-12-01T08:00',{fareAge:'youth'}],['2026-12-05T10:00',{walkSpeedMps:0.8}]]){
 const res=await r.searchLive({departureAt:dt,origin:{stopId:a.stop_id},destination:{stopId:b.stop_id},...extra},async()=>null,Date.parse('2026-11-29T04:00:00Z'));
 for(const j of res.journeys.slice(0,2))console.log(dt,JSON.stringify(extra),j.totalMinutes.toFixed(1),j.legs.filter(l=>l.type==='bus').map(l=>l.routeName).join('>'),JSON.stringify(j.fare&&{s:j.fare.status,min:j.fare.minKrw,max:j.fare.maxKrw,chains:j.fare.chains}));}})();
