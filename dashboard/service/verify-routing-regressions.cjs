'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {initialize}=require('./build-db.cjs');
const {createRouting}=require('./routing.cjs');
const DATE='2026-11-24',BASE=28800;
const reports=[];
const input={origin:{stopId:'A'},destination:{stopId:'D'},departureAt:DATE+'T08:00',walkMinutes:0,transferWalkMinutes:0,maxTransfers:1};
function fixture(routes,runs,access=[]){
 const db=new DatabaseSync(':memory:');initialize(db);let n=0;
 for(const [id,lon]of [['A',126],['B',126.5],['D',127]])db.prepare('INSERT INTO stops(stop_id,name,lon,lat) VALUES(?,?,?,?)').run(id,id,lon,37);
 for(const [id,stops]of routes){db.prepare('INSERT INTO routes(route_id,name,admin,source_id) VALUES(?,?,?,?)').run(id,id,'test','fixture');stops.forEach((s,i)=>db.prepare('INSERT INTO route_stops(route_id,stop_sequence,stop_id,direction,boardable,source_id) VALUES(?,?,?,?,?,?)').run(id,i+1,s,'up',1,'fixture'));}
 for(const [route,vehicle,events]of runs)events.forEach(([stop,m,dep=m],i)=>db.prepare('INSERT INTO observations(event_id,service_date,route_id,stop_id,stop_sequence,vehicle_id,route_sequence,run_sequence,arrival_time,departure_time,arrival_seconds,departure_seconds,source_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('e'+n++,DATE,route,stop,i+1,vehicle,'1',String(i+1),null,null,BASE+m*60,BASE+dep*60,'fixture'));
 for(const rule of access){
  assert(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='route_stop_access'").get(),'route_stop_access schema required');
  const {route='R',sequence=2,stop='B',boardable=0,alightable=0}=rule;
  db.prepare('UPDATE route_stops SET boardable=? WHERE route_id=? AND stop_sequence=? AND stop_id=?').run(boardable,route,sequence,stop);
  db.prepare('INSERT INTO route_stop_access(route_id,stop_sequence,stop_id,boardable,alightable,reason,source_id,source_name) VALUES(?,?,?,?,?,?,?,?)').run(route,sequence,stop,boardable,alightable,'confirmed_fixture','fixture','fixture');
 }
 return {db,router:createRouting(db)};
}
function check(name,fn){try{fn();reports.push({name,passed:true});}catch(error){reports.push({name,passed:false,error:error.stack});}}
function withFixture(routes,runs,access,fn){const f=fixture(routes,runs,access);try{fn(f.router,f.db);}finally{f.db.close();}}
check('alternative_destination_in_reachable_and_15minute_isochrone',()=>withFixture([['R',['A','B']],['S',['A','D']]],[['R','r',[['A',0],['B',10]]],['S','s',[['A',1],['D',11]]]],[],router=>{
 const selected=router.search({...input,routeId:'R'}),all=router.search(input);
 assert.equal(selected.status,'ok');assert.equal(selected.selectedRouteStatus,'unknown');
 assert(selected.journeys.some(j=>j.alternative&&j.arrivalSeconds===BASE+660));
 assert(selected.reachableStops.some(s=>s.stop_id==='D'&&s.arrivalSeconds===BASE+660));
 assert(selected.isochroneStops.some(s=>s.stop_id==='D'&&s.totalMinutes===11));
 assert.equal(selected.reachableStops.find(s=>s.stop_id==='D').arrivalSeconds,all.reachableStops.find(s=>s.stop_id==='D').arrivalSeconds);
 assert.equal(selected.comparison.days[0].status,'unknown');assert.equal(selected.comparison.days[0].totalMinutes,null);
 assert.equal(all.comparison.days[0].status,'ok');assert.equal(all.comparison.days[0].totalMinutes,11);
 assert.equal(selected.reachabilityScope,'all_routes');assert.equal(all.reachabilityScope,'all_routes');
 assert.equal(selected.comparisonRouteId,'R');assert.equal(all.comparisonRouteId,null);
 assert.equal(selected.assumptions.routeId,'R');assert.equal(all.assumptions.routeId,null);
}));
check('equal_arrival_and_transfer_costs_keep_one_primary_representative',()=>withFixture([['R',['A','D']],['S',['A','D']]],[['R','r',[['A',0],['D',10]]],['S','s',[['A',2],['D',10]]]],[],router=>{
 const r=router.search(input),primary=r.journeys.filter(j=>!j.alternative);
 assert.equal(primary.length,1);assert.equal(primary[0].arrivalSeconds,BASE+600);assert.equal(primary[0].transfers,0);
 assert(r.journeys.every(j=>j.arrivalSeconds===BASE+600&&j.transfers===0));
}));
check('same_arrival_with_more_transfers_is_not_primary_pareto',()=>withFixture([['R',['A','D']],['S',['A','B']],['T',['B','D']]],[['R','r',[['A',0],['D',15]]],['S','s',[['A',0],['B',5]]],['T','t',[['B',8],['D',15]]]],[],router=>{
 const primary=router.search(input).journeys.filter(j=>!j.alternative);assert.equal(primary.length,1);assert.equal(primary[0].transfers,0);assert.equal(primary[0].totalMinutes,15);
}));
const oneRoute=[['R',['A','B','D']]],oneRun=[['R','r',[['A',0],['B',5],['D',10]]]];
check('confirmed_pass_through_blocks_boarding_and_alighting_but_keeps_through_trip',()=>withFixture(oneRoute,oneRun,[{}],router=>{
 const through=router.search(input);assert.equal(through.status,'ok');assert.equal(through.journeys[0].totalMinutes,10);
 const noBoard=router.search({...input,origin:{stopId:'B'}}),noAlight=router.search({...input,destination:{stopId:'B'}});
 assert.equal(noBoard.status,'unknown');assert.equal(noBoard.journeys.length,0);assert.equal(noAlight.status,'unknown');assert.equal(noAlight.journeys.length,0);
 assert(!noBoard.nearbyStops.some(s=>s.stop_id==='B'));
 assert(!through.journeys.some(j=>j.legs.some(l=>l.type==='bus'&&(l.fromStopId==='B'||l.toStopId==='B'))));
}));
check('pickup_and_dropoff_permissions_are_independent',()=>{
 withFixture(oneRoute,oneRun,[{boardable:0,alightable:1}],router=>{assert.equal(router.search({...input,destination:{stopId:'B'}}).status,'ok');assert.equal(router.search({...input,origin:{stopId:'B'}}).status,'unknown');});
 withFixture(oneRoute,oneRun,[{boardable:1,alightable:0}],router=>{assert.equal(router.search({...input,destination:{stopId:'B'}}).status,'unknown');assert.equal(router.search({...input,origin:{stopId:'B'}}).status,'ok');});
});
check('legacy_database_without_access_table_still_routes',()=>withFixture(oneRoute,oneRun,[],(_router,db)=>{
 db.exec('DROP TABLE IF EXISTS route_stop_access');const r=createRouting(db).search(input);assert.equal(r.status,'ok');assert.equal(r.journeys[0].totalMinutes,10);
}));
check('pass_through_restriction_is_route_specific_not_global_stop_ban',()=>withFixture([...oneRoute,['S',['B','D']]],[...oneRun,['S','s',[['B',6],['D',15]]]],[{}],router=>{
 const r=router.search({...input,origin:{stopId:'B'},routeId:'R',maxTransfers:0});
 assert.equal(r.selectedRouteStatus,'unknown');assert.equal(r.status,'ok');assert(r.nearbyStops.some(s=>s.stop_id==='B'));
 assert(r.journeys.every(j=>j.legs.filter(l=>l.type==='bus').every(l=>l.routeId==='S')));
 const forbiddenAlight=router.search({...input,destination:{stopId:'B'},maxTransfers:0});assert.equal(forbiddenAlight.status,'unknown');
}));
const summary={passed:reports.every(r=>r.passed),cases:reports.length,failed:reports.filter(r=>!r.passed).length,reports};console.log(JSON.stringify(summary,null,2));if(!summary.passed)process.exitCode=1;
