'use strict';
// Live RAPTOR check on the real DB with a mocked GBIS station lookup.
const assert=require('node:assert');
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(__dirname+'/transit.sqlite',{readOnly:true});
const r=require('./routing.cjs').createRouting(db);
const now=Date.parse('2026-11-29T13:00:00+09:00');
// 온석2리앞 -> 15단지후문앞 (99-1 is observed only on stops 77-81, so this needs route extension).
const origin={lat:37.1675167,lon:126.8470667},destination={lat:37.3078833,lon:126.8117333};
const calls=[];
const lookup=async id=>{calls.push(id);return id==='233002221'?[{routeId:'233000348',staOrder:90,predSecs:[600,2400],plateNos:['A','B']}]:[];};
(async()=>{
  const res=await r.searchLive({origin,destination,departureAt:'2026-11-29T13:00',walkMinutes:15,maxTransfers:2},lookup,now);
  assert.equal(res.mode,'live_prediction');
  assert.ok(res.journeys.length>0,'route to 15단지후문앞 found');
  assert.ok(res.journeys.some(j=>j.transfers>0),'includes transfer journey');
  // H120B only, from the stop itself to 5 stops downstream: must board the predicted bus, not the pattern.
  const down=db.prepare("SELECT s.lat,s.lon FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id='233000348' AND stop_sequence=95").get();
  const direct=await r.searchLive({origin:{stopId:'233002221'},destination:{lat:down.lat,lon:down.lon},departureAt:'2026-11-29T13:00',walkMinutes:0,maxTransfers:0,routeId:'233000348'},lookup,now);
  const leg=direct.journeys[0]?.legs.find(l=>l.type==='bus');
  assert.equal(leg?.evidence,'live_arrival_prediction','boards the predicted H120B bus');
  assert.equal(leg.departureSeconds,13*3600+600,'departure = now + predicted seconds');
  assert.ok(Math.abs(leg.waitMinutes-10)<1e-9,'wait = prediction (origin stop, 0 walk)');
  assert.ok(calls.includes('233002221'));
  // Trajectory projection: a bus seen only at an upstream probe (20 stops back) must reach the stop later
  // with Kalman-scaled segments (GBIS says 3 stops take 600 s → factor > 1).
  const up=db.prepare("SELECT stop_id FROM route_stops WHERE route_id='233000348' AND stop_sequence=70").get().stop_id;
  const probe=async id=>id===up?[{routeId:'233000348',staOrder:70,predSecs:[600],plateNos:['P'],stopsAway:[3]}]:[];
  const proj=await r.searchLive({origin:{stopId:'233002221'},destination:{lat:down.lat,lon:down.lon},departureAt:'2026-11-29T13:00',walkMinutes:0,maxTransfers:0,routeId:'233000348'},probe,now);
  const pl=proj.journeys[0]?.legs.find(l=>l.type==='bus');
  assert.equal(pl?.evidence,'live_vehicle_projection','boards the projected upstream bus');
  assert.equal(pl.plateNo,'P');assert.ok(pl.factor>1,'Kalman factor raised by slow live prediction');
  assert.ok(pl.departureSeconds>13*3600+600,'arrives after reaching the probe');
  const later=await r.searchLive({origin,destination,departureAt:'2026-11-29T18:00',walkMinutes:15},lookup,now);
  assert.equal(later.mode,'regular_pattern','non-now requests use the observed regular-trip GTFS');
  assert.equal(later.provenance.kind,'observed_regular_trips');
  // 공휴일(2026-12-25, 금)은 일요일 운행으로 본다.
  const xmas=await r.searchLive({origin,destination,departureAt:'2026-12-25T10:00',walkMinutes:15},lookup,now);
  assert.equal(xmas.serviceDayType,'sunday');assert.equal(xmas.holiday,true);assert.equal(xmas.provenance.gtfs.serviceId,'SU');
  // 막차: endBus vehicle is flagged; drvEnd=Y removes the route (no pattern fallback).
  const lastLookup=async id=>id===up?[{routeId:'233000348',staOrder:70,predSecs:[600],plateNos:['L'],stopsAway:[3],endBus:[true]}]:[];
  const lb=await r.searchLive({origin:{stopId:'233002221'},destination:{lat:down.lat,lon:down.lon},departureAt:'2026-11-29T13:00',walkMinutes:0,maxTransfers:0,routeId:'233000348'},lastLookup,now);
  assert.equal(lb.journeys[0]?.legs.find(l=>l.type==='bus')?.lastBus,true,'last bus flagged');
  const endLookup=async id=>id==='233002221'?[{routeId:'233000348',staOrder:90,predSecs:[],plateNos:[],stopsAway:[],ended:true}]:[];
  const ended=await r.searchLive({origin:{stopId:'233002221'},destination:{lat:down.lat,lon:down.lon},departureAt:'2026-11-29T13:00',walkMinutes:0,maxTransfers:0,routeId:'233000348'},endLookup,now);
  assert.equal(ended.journeys.some(j=>j.legs.some(l=>l.type==='bus'&&l.routeId==='233000348')),false,'ended selected route not used; other-route alternatives remain allowed');
  assert.equal(ended.selectedRouteStatus,'unknown','selected route failure is kept distinct from alternatives');
  assert.deepEqual(ended.endedRoutes,['H120B']);
  // Passage derivation: predicted 40 s, gone at the next poll -> passed at poll + 40 s.
  const {derivePassages}=require('./calibrate-live.cjs');
  const rows=[{polled_at:0,station_id:'S',route_id:'R',sta_order:5,plate:'P',pred_sec:40},{polled_at:60000,station_id:'S',route_id:'R',sta_order:5,plate:null,pred_sec:null}];
  assert.deepEqual(derivePassages(rows).map(p=>p.t),[40000]);
  assert.deepEqual(derivePassages([rows[0]]),[],'no next poll, no passage');
  const userOD={origin:{lat:37.1918,lon:126.74245},destination:{lat:37.2016667,lon:126.6445833},departureAt:'2026-12-02T08:00',walkMinutes:15,maxTransfers:2,routeId:'233000378'};
  const allRoutes=await r.searchLive(userOD,async()=>[],now);
  assert.equal(allRoutes.status,'ok','user OD uses all-route alternatives when selected route does not connect');
  assert.equal(allRoutes.selectedRouteStatus,'unknown');
  assert(allRoutes.journeys.some(j=>j.alternative&&j.legs.some(l=>l.routeId!=='233000378'&&l.type==='bus')));
  const next=r.nextService({...userOD,routeId:null,departureAt:'2026-12-01T23:08'});
  assert(next?.departureAt.startsWith('2026-12-02T'));assert.equal(next.requestedDepartureAt,'2026-12-01T23:08');assert.equal(next.status,'estimate');assert(next.journeys[0].totalMinutes>0);
  console.log('verify-live-routing: ok',res.journeys.length,'journeys; selected-route fallback and next-service user OD regression passed');
})().catch(e=>{console.error(e);process.exit(1);});
