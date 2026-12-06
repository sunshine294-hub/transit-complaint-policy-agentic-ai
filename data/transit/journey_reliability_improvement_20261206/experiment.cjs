'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {pairEvents,replay,specification}=require('../../../dashboard/service/journey-reliability.cjs');
const {CANDIDATES,estimate,dayType}=require('./candidate-model.cjs');
const ROOT=path.resolve(__dirname,'../../..'),OUT=__dirname,CUTOFF='2026-11-26';
const ENDPOINTS=[{routeId:'233000378',label:'H404',fromStopId:'233000614',fromSequence:28,toStopId:'201000592',toSequence:61},{routeId:'216000079',label:'737',fromStopId:'233001912',fromSequence:1,toStopId:'217000543',toSequence:3}];
const DESIGN={version:1,trainingMaxDate:CUTOFF,unseenTestDates:['2026-11-27','2026-11-29','2026-11-30','2026-12-01'],excludedPreviouslyInspectedDates:['2026-11-28','2026-12-02','2026-12-03','2026-12-04','2026-12-05'],endpoints:ENDPOINTS,clockGrid:{fromMinutes:360,toMinutes:1320,stepMinutes:30},budgetsMinutes:[60,90,120],maxWaitMinutes:[15,30,60,null],candidateList:CANDIDATES,primaryMetric:'equal-date-macro Brier on identical eligible samples',minimumPriorSameDayTypeDates:3,coverage:'all candidates use same exact-query eligibility, missing truth unknown, no easy-case subset selection',secondaryMetrics:['logLoss','route macro Brier','dayType macro Brier','positive and negative class Brier','date-cluster bootstrap paired differences','coverage'],baselines:['beta_1','constant_0.5','base_rate_route_criteria','base_rate_route_clock','base_rate_global_criteria'],selectionRule:'lowest date macro Brier; at least 10 percent relative improvement over beta_1, below constant 0.5, and no route macro degradation over 0.02 to recommend',freshTestUse:'Root freezes candidate first, collector only then obtains separate time-held-out dates; some 737 route-dates were previously inspected in other project work, flagged in final reports; no tuning against heldout dates',scope:'operation_time_only',queryIndependence:'Within-day grid queries are correlated, dates are uncertainty units',kernelOffsetsMinutes:[-60,-30,30,60]};
const LOCK=path.join(OUT,'selection-lock.json');
function lock(){fs.mkdirSync(OUT,{recursive:true});if(fs.existsSync(LOCK)){const old=JSON.parse(fs.readFileSync(LOCK,'utf8'));const amendmentFile=path.join(OUT,'protocol-amendment.json');const effective=fs.existsSync(amendmentFile)?JSON.parse(fs.readFileSync(amendmentFile,'utf8')).effectiveDesign:old.design;if(JSON.stringify(effective)!==JSON.stringify(DESIGN))throw Error('experiment_design_changed');return old;}const value={lockedAt:new Date().toISOString(),beforeReadingDevelopmentScores:true,design:DESIGN};fs.writeFileSync(LOCK,JSON.stringify(value,null,2));return value;}
function input(endpoint,date,clock,budget,wait){const departureAt=date+'T'+String(Math.floor(clock/60)).padStart(2,'0')+':'+String(clock%60).padStart(2,'0');return {departureAt,criteria:{arriveBy:new Date(Date.parse(departureAt+'+09:00')+budget*60000).toISOString(),maxWaitMinutes:wait},journey:{legs:[{type:'bus',...endpoint}]}};}
function metrics(rows){
 const byDate=new Map(),byRoute=new Map(),byDayType=new Map();let brier=0,log=0,positiveN=0,negativeN=0,positiveBrier=0,negativeBrier=0;
 for(const r of rows){const p=Math.max(1e-6,Math.min(1-1e-6,r.p)),b=(r.p-r.y)**2,l=-(r.y*Math.log(p)+(1-r.y)*Math.log(1-p));brier+=b;log+=l;
  if(r.y){positiveN++;positiveBrier+=b;}else{negativeN++;negativeBrier+=b;}
  for(const [map,key]of [[byDate,r.date],[byRoute,r.route],[byDayType,dayType(r.date)]]){if(!map.has(key))map.set(key,{n:0,brier:0,logLoss:0});const g=map.get(key);g.n++;g.brier+=b;g.logLoss+=l;}
 }
 const aggregate=map=>Object.fromEntries([...map].map(([k,v])=>[k,{n:v.n,brier:v.brier/v.n,logLoss:v.logLoss/v.n}]));
 const dates=aggregate(byDate),routes=aggregate(byRoute),types=aggregate(byDayType);
 const bins=[];for(let i=0;i<10;i++){const a=rows.filter(r=>Math.min(9,Math.floor(r.p*10))===i);if(a.length)bins.push({lower:i/10,upper:(i+1)/10,queryN:a.length,dateN:new Set(a.map(r=>r.date)).size,meanProbability:a.reduce((n,r)=>n+r.p,0)/a.length,observedRate:a.reduce((n,r)=>n+r.y,0)/a.length});}
 return {queryN:rows.length,dateN:byDate.size,dateMacroBrier:byDate.size?[...byDate.values()].reduce((n,v)=>n+v.brier/v.n,0)/byDate.size:null,microBrier:rows.length?brier/rows.length:null,microLogLoss:rows.length?log/rows.length:null,positiveN,negativeN,positiveBrier:positiveN?positiveBrier/positiveN:null,negativeBrier:negativeN?negativeBrier/negativeN:null,balancedBrier:positiveN&&negativeN?(positiveBrier/positiveN+negativeBrier/negativeN)/2:null,calibration:bins,dates,routes,dayTypes:types};
}
function bootstrapDifference(candidate,baseline){const dates=Object.keys(candidate.dates).filter(d=>baseline.dates[d]);const differences=dates.map(d=>candidate.dates[d].brier-baseline.dates[d].brier);if(dates.length<4)return {dateN:dates.length,interval:null};let seed=241206;const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};const samples=[];for(let i=0;i<2000;i++){let s=0;for(let j=0;j<dates.length;j++)s+=differences[Math.floor(rand()*dates.length)];samples.push(s/dates.length);}samples.sort((a,b)=>a-b);return {dateN:dates.length,mean: differences.reduce((a,b)=>a+b,0)/dates.length,interval:[samples[50],samples[1949]],method:'paired date cluster bootstrap, 2000 fixed-seed draws; development selection uncertainty not independent final confirmation'};}
function loadDataset(){
 const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
 try{const byRoute=new Map(),inventory=new Set(db.prepare('SELECT DISTINCT service_date FROM observations WHERE service_date<=?').all(CUTOFF).map(r=>r.service_date));const fingerprints=[];
  const expanded=fs.existsSync(path.join(OUT,'training_observations.json'))?'data/transit/journey_reliability_improvement_20261206/training_observations.json':'data/transit/journey_reliability_improvement_20261206/observations.json';
  const extra=[];for(const rel of ['data/transit/journey_reliability_20261206/independent_observations.json',expanded]){const file=path.join(ROOT,rel);if(!fs.existsSync(file))continue;const raw=fs.readFileSync(file,'utf8'),j=JSON.parse(raw);fingerprints.push({path:rel,sha256:crypto.createHash('sha256').update(raw).digest('hex')});for(const r of j.rows||[])if(r.serviceDate<=CUTOFF){extra.push(r);inventory.add(r.serviceDate);}for(const d of j.daily||[])if(typeof d.serviceDate==='string'&&d.serviceDate<=CUTOFF)inventory.add(d.serviceDate);}
  for(const e of ENDPOINTS){const raw=db.prepare('SELECT service_date,route_id,stop_id,stop_sequence,vehicle_id,route_sequence,arrival_seconds,departure_seconds,source_id FROM observations WHERE route_id=? AND service_date<=? AND stop_sequence IN (?,?)').all(e.routeId,CUTOFF,e.fromSequence,e.toSequence),paired=pairEvents(raw,e).pairs;const added=extra.filter(r=>r.routeId===e.routeId&&r.fromStopId===e.fromStopId&&r.toStopId===e.toStopId&&r.fromSequence===e.fromSequence&&r.toSequence===e.toSequence);const unique=new Map();for(const p of [...paired,...added])unique.set([p.serviceDate,p.departureSeconds,p.arrivalSeconds].join('|'),p);byRoute.set(e.routeId,[...unique.values()]);}
  return {byRoute,dates:[...inventory].sort(),fingerprints};
 }finally{db.close();}
}
function run(){lock();const data=loadDataset(),predictions=Object.fromEntries([...CANDIDATES.map(c=>c.id),'constant_0.5'].map(id=>[id,[]])),truth=[],coverage={truthKnown:0,truthUnknown:0,priorInsufficient:0};
 for(const e of ENDPOINTS){const pairs=data.byRoute.get(e.routeId),map=new Map([[0,pairs]]);
  for(let clock=360;clock<=1320;clock+=30)for(const budget of DESIGN.budgetsMinutes)for(const wait of DESIGN.maxWaitMinutes){
   const rows=data.dates.map(date=>replay(specification(input(e,date,clock,budget,wait)),date,map));
   const nearby=DESIGN.kernelOffsetsMinutes.flatMap(offset=>data.dates.map(date=>({...replay(specification(input(e,date,clock+offset,budget,wait)),date,map),offsetMinutes:offset})));
   for(const row of rows){if(row.verdict==='unknown'){coverage.truthUnknown++;continue;}coverage.truthKnown++;
    const record={date:row.serviceDate,route:e.label,clock,budget,wait,y:row.verdict==='success'?1:0};
    truth.push(record);
    const args={rows,queryDate:row.serviceDate,nearbyRows:nearby},base=estimate(args,'beta_1');if(base.probability===null){coverage.priorInsufficient++;continue;}
    for(const c of CANDIDATES){const p=estimate(args,c.id).probability;if(p===null)throw Error('candidate_coverage_mismatch');predictions[c.id].push({...record,p});}
    predictions['constant_0.5'].push({...record,p:.5});
   }
  }
 }
 const keys={base_rate_route_criteria:r=>JSON.stringify([r.route,r.budget,r.wait,dayType(r.date)]),base_rate_route_clock:r=>JSON.stringify([r.route,r.clock,dayType(r.date)]),base_rate_global_criteria:r=>JSON.stringify([r.budget,r.wait,dayType(r.date)])};
 for(const [name,key]of Object.entries(keys)){
  const groups=new Map();for(const r of truth){const k=key(r);if(!groups.has(k))groups.set(k,new Map());const byDate=groups.get(k);if(!byDate.has(r.date))byDate.set(r.date,{n:0,y:0});const g=byDate.get(r.date);g.n++;g.y+=r.y;}
  predictions[name]=predictions.beta_1.map(r=>{const prior=[...(groups.get(key(r))||new Map())].filter(([date])=>date<r.date);return {...r,p:(prior.reduce((n,[,g])=>n+g.y/g.n,0)+1)/(prior.length+2)};});
 }
 const reports=Object.fromEntries(Object.entries(predictions).map(([id,rows])=>[id,metrics(rows)]));
 const baseline=reports.beta_1;for(const r of Object.values(reports))r.pairedDifferenceFromBeta1=bootstrapDifference(r,baseline);
 const rank=CANDIDATES.map(c=>({id:c.id,...reports[c.id]})).sort((a,b)=>(a.dateMacroBrier??Infinity)-(b.dateMacroBrier??Infinity));
 const best=rank[0],relativeImprovement=baseline.dateMacroBrier?(baseline.dateMacroBrier-best.dateMacroBrier)/baseline.dateMacroBrier:null;
 const routeSafety=Object.keys(baseline.routes).every(route=>best.routes[route]&&best.routes[route].brier<=baseline.routes[route].brier+.02);
 const result={generatedAt:new Date().toISOString(),designLock:'selection-lock.json',scope:DESIGN.scope,dataSources:data.fingerprints,availableDevelopmentDates:data.dates,coverage,baseline:reports.beta_1,constantHalf:reports['constant_0.5'],baseRates:Object.fromEntries(Object.keys(keys).map(k=>[k,reports[k]])),ranking:rank,selection:{candidate:best.id,relativeImprovement,routeSafety,recommended:relativeImprovement!==null&&relativeImprovement>=.10&&routeSafety&&best.dateMacroBrier<reports['constant_0.5'].dateMacroBrier,candidateConfig:CANDIDATES.find(c=>c.id===best.id),status:'development_selected_not_yet_time_holdout_evaluated'},interpretation:'Expanded forward date validation on development dates only. Grid queries within a day are dependent. Date bootstrap is descriptive after model selection. Time-heldout test labels were not read.'};
 fs.writeFileSync(path.join(OUT,'development-report.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({status:'PASS',coverage,dateN:best.dateN,selection:result.selection,beta1:baseline.dateMacroBrier,best:best.dateMacroBrier,constantHalf:reports['constant_0.5'].dateMacroBrier,ranking:rank.map(r=>({id:r.id,brier:r.dateMacroBrier}))}));return result;
}
if(require.main===module){if(process.argv.includes('--amend-pre-score-lock')){if(fs.existsSync(path.join(OUT,'development-report.json')))throw Error('scores_already_generated');const old=JSON.parse(fs.readFileSync(LOCK,'utf8'));const value={...old,amendments:[...(old.amendments||[]),{at:new Date().toISOString(),reason:'Root instructed stricter 10 percent adoption gate and additional prior-only baselines before any scores were read',previousDesign:old.design}],design:DESIGN};fs.writeFileSync(LOCK,JSON.stringify(value,null,2));console.log('protocol amendment recorded before development scoring');}else if(process.argv.includes('--lock-only'))console.log(JSON.stringify(lock()));else run();}
module.exports={DESIGN,ENDPOINTS,input,metrics,bootstrapDifference,loadDataset,run};
