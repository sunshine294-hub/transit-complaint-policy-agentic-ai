'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync,backup}=require('node:sqlite');
const {DB_PATH,initialize}=require('./build-db.cjs');
const {loadSupplementalData,importSupplementalData}=require('./supplemental-data.cjs');
async function main(){
 const loaded=loadSupplementalData();assert.equal(loaded.inputRows,50896);assert.equal(loaded.positions.size,124);
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'manse-supplemental-')),target=path.join(directory,'test.sqlite');
 const original=new DatabaseSync(DB_PATH,{readOnly:true});await backup(original,target);original.close();
 const db=new DatabaseSync(target);let report;
 try{
  const preserved=['routes','stops','route_stops','scheduled_departures','demand_aggregates','live_snapshots','scenario_runs','reviews','agent_cases','agent_runs','agent_executions'].filter(table=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
  const before=Object.fromEntries(preserved.map(t=>[t,db.prepare('SELECT count(*) n FROM '+t).get().n]));
  const oldCount=db.prepare('SELECT count(*) n FROM observations').get().n;
  const oldSourceCounts=db.prepare('SELECT source_id,count(*) n FROM observations GROUP BY source_id').all();
  const result=importSupplementalData(db);const afterCount=db.prepare('SELECT count(*) n FROM observations').get().n;
  assert.equal(afterCount-oldCount,result.addedObservations);assert(afterCount>=oldCount);
  if(oldCount===300531){assert.equal(result.addedObservations,44605);assert.equal(afterCount,345136);assert.equal(result.duplicateObservations,6291);assert.equal(result.addedCoverage,2188);}
  for(const t of preserved)assert.equal(db.prepare('SELECT count(*) n FROM '+t).get().n,before[t],t);
  for(const source of oldSourceCounts)assert.equal(db.prepare('SELECT count(*) n FROM observations WHERE source_id=?').get(source.source_id).n,source.n,'existing source overwritten');
  const version=db.prepare("SELECT value FROM metadata WHERE key='version'").get().value;
  const repeated=importSupplementalData(db);assert.equal(repeated.reason,'unchanged_sources');assert.equal(repeated.addedObservations,0);assert.equal(db.prepare("SELECT value FROM metadata WHERE key='version'").get().value,version);
  const dates=db.prepare("SELECT DISTINCT service_date FROM observations WHERE route_id='233000378' ORDER BY service_date").all().map(r=>r.service_date);
  assert(dates.length>=19);assert.equal(dates[0],'2026-11-08');assert(dates.includes('2026-11-26'),'보완 관측일 유지');
  assert(db.prepare("SELECT count(*) n FROM observations WHERE route_id='233000378'").get().n>=50896);
  for(const [date,n] of [['2026-11-25',2606],['2026-11-26',2730]])assert(db.prepare("SELECT count(*) n FROM observations WHERE route_id='233000378' AND service_date=?").get(date).n>=n);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  initialize(db);assert.equal(db.prepare('SELECT count(*) n FROM observations').get().n,afterCount);assert.equal(db.prepare("SELECT value FROM metadata WHERE key='version'").get().value,version);
  const {createRouting}=require('./routing.cjs'),routing=createRouting(db);assert(routing.options().dates.length>=19);
  const journey=routing.search({origin:{stopId:'233000297'},destination:{stopId:'201000592'},departureAt:'2026-11-26T08:00',routeId:'233000378',walkMinutes:0,transferWalkMinutes:0,maxTransfers:0});
  assert.equal(journey.mode,'historical_observation_replay');assert.equal(journey.status,'ok');
  report={passed:true,beforeObservations:oldCount,afterObservations:afterCount,...result,networkAndUserRecordsPreserved:before,dates,routingStatus:journey.status,newDateJourney:journey.journeys[0]};
 }finally{db.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));fs.rmSync(directory,{recursive:true,force:true});}
 console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
