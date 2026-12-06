'use strict';
// Read-only route audit. Only the explicitly selected report path is written.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const model=require('./build-accessibility.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'vulnerability_map/output');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const hash=p=>crypto.createHash('sha256').update(fs.statSync(p).isDirectory()?JSON.stringify(fs.readdirSync(p).sort()):fs.readFileSync(p)).digest('hex');
const sourceKey=p=>path.relative(ROOT,p).replaceAll('\\','/');
function snapshotSources(paths){return Object.fromEntries([...new Set(paths)].map(p=>[p,fs.existsSync(p)?hash(p):null]));}
function changedSources(snapshot){return Object.entries(snapshot).filter(([p,h])=>(fs.existsSync(p)?hash(p):null)!==h).map(([p])=>sourceKey(p));}
function assertStableSources(snapshot){const changed=changedSources(snapshot);if(changed.length)throw new Error('Inputs changed during audit: '+changed.join(', ')+'; rerun after writers stop');}
function writeStableReport(target,report,snapshot){
  if(path.resolve(target) in snapshot)throw new Error('Audit output must not replace an input');
  const temporary=target+'.tmp';assertStableSources(snapshot);
  fs.writeFileSync(temporary,JSON.stringify(report,null,2)+'\n');
  try{assertStableSources(snapshot);fs.renameSync(temporary,target);}catch(error){fs.rmSync(temporary,{force:true});throw error;}
}
function aggregateAuditRuns(runs,categories=model.CATEGORIES){
  if(!runs.length)throw new Error('At least one departure is required');
  const countSize=model.BUDGETS.length*categories.length,width=countSize+categories.length;
  for(const values of runs){
    if(!Array.isArray(values)||values.length!==width)throw new Error('Audit category/layout mismatch');
    values.forEach((v,i)=>{if(v!==null&&(!Number.isFinite(v)||v<0||(i<countSize&&!Number.isInteger(v))))throw new Error('Invalid or non-finite audit value at '+i);});
  }
  return Array.from({length:width},(_,i)=>{
    const known=runs.map(v=>v[i]).filter(v=>v!==null).sort((a,b)=>a-b);
    if(known.length*2<=runs.length)return null;
    const value=known[Math.floor((known.length-1)/2)];return i<countSize?value:Math.round(value*10)/10;
  });
}
function countDeltas(a,b,categories=model.CATEGORIES){
  const size=model.BUDGETS.length*categories.length;
  if(a.length<size||b.length<size)throw new Error('Audit count layout mismatch');
  return a.slice(0,size).map((v,i)=>Number.isFinite(v)&&Number.isFinite(b[i])?v-b[i]:null);
}
function distance(a,b){const r=Math.PI/180,x=(a.lon-b.lon)*Math.cos((a.lat+b.lat)*r/2)*111195,y=(a.lat-b.lat)*111195;return Math.hypot(x,y);}
function selectOrigins(points,baseline,n=6){
  if(n<6||n>12||!Number.isInteger(n))throw new Error('sample-count must be between 6 and 12');
  const sorted=points.filter(p=>p.population>0).sort((a,b)=>a.id.localeCompare(b.id));
  const centre={lat:sorted.reduce((a,p)=>a+p.lat,0)/sorted.length,lon:sorted.reduce((a,p)=>a+p.lon,0)/sorted.length};
  const categories=baseline.categories||model.CATEGORIES,major=categories.findIndex(c=>c.id==='hospital_major');
  if(major<0)throw new Error('Missing hospital_major category for cohort selection');
  const index=categories.length+major;
  const score=p=>Number.isFinite(baseline.cells[p.id]?.wd14?.[index])?baseline.cells[p.id].wd14[index]:Infinity;
  const slowDrop=p=>{const a=baseline.cells[p.id]?.wd14?.[index],b=baseline.cells[p.id]?.wd14s?.[index];return Number.isFinite(a)&&Number.isFinite(b)?a-b:-Infinity;};
  const selected=[],used=new Set();
  const add=(reason,compare)=>{const p=[...sorted].sort((a,b)=>compare(a,b)||a.id.localeCompare(b.id)).find(p=>!used.has(p.id));if(p){used.add(p.id);selected.push({...p,selectionReason:reason});}};
  add('highest_population',(a,b)=>b.population-a.population);
  add('low_major_hospital_access_then_population',(a,b)=>score(a)-score(b)||b.population-a.population);
  add('near_geographic_mean_of_populated_centres',(a,b)=>distance(a,centre)-distance(b,centre));
  add('far_from_geographic_mean',(a,b)=>distance(b,centre)-distance(a,centre));
  add('lowest_positive_population',(a,b)=>a.population-b.population);
  add('largest_slow_walk_access_drop',(a,b)=>slowDrop(b)-slowDrop(a)||b.population-a.population);
  while(selected.length<n&&selected.length<sorted.length)add('population_rank_fill',(a,b)=>b.population-a.population);
  return selected;
}
function preservedOrigins(before,currentOrigins,count){
  if(!before)return null;
  if(!Array.isArray(before.results)||before.results.length!==count)throw new Error('sample-count must match the preserved pre-fix cohort');
  const currentById=new Map(currentOrigins.map(p=>[p.id,p])),seen=new Set();
  return before.results.map(entry=>{const id=entry?.origin?.id,p=currentById.get(id);
    if(seen.has(id))throw new Error('Duplicate preserved cohort grid: '+id);seen.add(id);
    if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||!(p.population>0))throw new Error('Preserved cohort grid is unavailable: '+id);
    return {...p,selectionReason:entry.origin.selectionReason,preservedCohort:true};
  });
}
function summarizeRuns(runs,categories=model.CATEGORIES){
  if(new Set(runs.map(r=>r.offset)).size!==runs.length||model.OFFSETS_MIN.some(offset=>!runs.some(r=>r.offset===offset)))throw new Error('Missing or duplicate coarse departure offsets');
  const coarse=aggregateAuditRuns(runs.filter(r=>model.OFFSETS_MIN.includes(r.offset)).map(r=>r.values),categories);
  const dense=aggregateAuditRuns(runs.map(r=>r.values),categories);
  const dimensions=model.BUDGETS.flatMap((budget,bi)=>categories.map((c,ci)=>{
    const index=bi*categories.length+ci,values=runs.map(r=>r.values[index]).filter(v=>v!==null);
    return {budgetMin:budget,category:c.id,coarseMedian:coarse[index],denseMedian:dense[index],
            denseMinusCoarse:Number.isFinite(dense[index])&&Number.isFinite(coarse[index])?dense[index]-coarse[index]:null,min:values.length?Math.min(...values):null,max:values.length?Math.max(...values):null,
            knownDepartures:values.length,unknownDepartures:runs.length-values.length,reachableDepartureShare:values.length?values.filter(v=>v>0).length/values.length:null};
  }));
  return {coarseMedian:coarse,denseMedian:dense,dimensions,changedDimensions:dimensions.filter(d=>Number.isFinite(d.denseMinusCoarse)&&d.denseMinusCoarse!==0).length,unknownDimensions:dimensions.filter(d=>d.denseMinusCoarse===null).length};
}
function auditFacilities(all,{evaluatedFacilities=[],hoursSources=[]}={}){
  const evaluated=new Map(evaluatedFacilities.map(f=>[f.id,f]));
  const relevant=all.map(f=>({...f,...(evaluated.has(f.id)?{hours:evaluated.get(f.id).hours,hoursRecord:evaluated.get(f.id).hoursRecord}:{} )})).filter(f=>model.CATEGORIES.some(c=>c.test(f))&&Number.isFinite(f.lat)&&Number.isFinite(f.lon));
  const ids=new Map(),names=new Map();
  for(const f of relevant){
    if(!ids.has(f.id))ids.set(f.id,[]);ids.get(f.id).push(f);
    const name=String(f.name||'').replace(/[\s()[\].,\-]/g,'');
    const key=f.category+'|'+name;if(name){if(!names.has(key))names.set(key,[]);names.get(key).push(f);}
  }
  const nearbySameNameCandidates=[];
  for(const group of names.values())for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
    const a=group[i],b=group[j],m=distance(a,b);
    if(m<=100)nearbySameNameCandidates.push({ids:[a.id,b.id],name:a.name,category:a.category,distanceM:Math.round(m*10)/10});
  }
  const operating=f=>['openingHours','opening_hours','operatingHours'].some(k=>Boolean(f[k]))||Boolean(f.sourceTags?.opening_hours);
  const validDays=hours=>hours&&typeof hours==='object'?Object.values(hours).filter(span=>Array.isArray(span)&&span.length===2&&span.every(Number.isFinite)&&span[0]>=0&&span[1]>span[0]&&span[1]<=1440).length:0;
  const entrance=f=>Number.isFinite(f.entranceLat)&&Number.isFinite(f.entranceLon)&&f.entranceVerified===true;
  return {relevantFacilities:relevant.length,byCategory:Object.fromEntries(model.CATEGORIES.map(c=>[c.id,relevant.filter(c.test).length])),
          recordsWithOperatingHours:relevant.filter(operating).length,recordsWithVerifiedEntranceCoordinates:relevant.filter(entrance).length,
          recordsWithLinkedOperatingHours:relevant.filter(f=>validDays(f.hours)>0).length,
          recordsWithLinkedHoursRecord:relevant.filter(f=>f.hoursRecord&&typeof f.hoursRecord==='object').length,
          hoursCoverageByCategory:Object.fromEntries(model.CATEGORIES.filter(c=>!c.openOnly).map(c=>{const facilities=relevant.filter(c.test);return [c.id,{total:facilities.length,linkedWithKnownOpenDay:facilities.filter(f=>validDays(f.hours)>0).length,withoutKnownOpenDay:facilities.filter(f=>!validDays(f.hours)).length}];})),
          hoursSourceRecords:hoursSources.map(({source,document})=>{const entries=Object.entries(document?.facilities||{});return {source,totalRecords:entries.length,linkedEvaluatedRecords:entries.filter(([id])=>evaluated.has(id)).length,linkedWithKnownOpenDay:entries.filter(([id,entry])=>evaluated.has(id)&&validDays(entry.days||entry.hours)>0).length};}),
          duplicateIds:[...ids].filter(([,v])=>v.length>1).map(([id,v])=>({id,count:v.length})),
          nearbySameNameCandidates,scope:'Same-name facilities within 100m are review candidates, not proven duplicates. Raw opening-hours metadata and schedules actually linked into the evaluator are counted separately. A schedule with no known open day is not assumed closed. Source links do not verify current entrance, temporary closure or reception cutoff. No deduplication or opening-hours imputation is applied.'};
}
function populationSupport(p,index,{outDir=OUT}={}){
  const compact=index?.grids?.[p.id];
  if(!compact)return {status:'unavailable',reason:'No archived walking sample record for this grid'};
  let record=compact,source='vulnerability_map/output/walk_details.json';
  const detail=compact.detail_url||compact.detailUrl||compact.detail_file;
  if(detail){
    const target=path.resolve(outDir,'..',detail);
    if(target.startsWith(outDir+path.sep)&&fs.existsSync(target)){record=read(target);source=path.relative(ROOT,target).replaceAll('\\','/');}
  }
  const samples=(record.samples||[]).filter(s=>s.kind==='100m'&&Number.isFinite(s.lat)&&Number.isFinite(s.lon));
  if(!samples.length)return {status:'unavailable',reason:'Archived grid record does not expose a 100m population support point',source};
  const sample=[...samples].sort((a,b)=>distance(b,p)-distance(a,p)||String(a.id).localeCompare(String(b.id)))[0];
  return {status:'available',source,point:{id:sample.id,lat:sample.lat,lon:sample.lon},distanceFromCentreM:Math.round(distance(sample,p)),
          meaning:'Centre of an archived SGIS100m population-support cell, not an observed home, address, building entrance or weighted resident distribution'};
}
function options(argv){
  const pick=(k,fallback)=>{const i=argv.indexOf(k);return i<0?fallback:argv[i+1];};
  const count=Number(pick('--sample-count',6)),step=Number(pick('--step-minutes',5)),window=Number(pick('--window-minutes',20));
  if(!Number.isInteger(count)||count<6||count>12)throw new Error('sample-count must be 6..12');
  if(![5,10].includes(step))throw new Error('step-minutes must be 5 or 10');
  if(!Number.isInteger(window)||window<20||window>240||window%step!==0)throw new Error('window-minutes must be 20..240 and divisible by step-minutes');
  const out=pick('--output',null);if(argv.includes('--output')&&(!out||out.startsWith('--')))throw new Error('output requires a report path');
  if(window!==20&&(!out||path.resolve(out).toLowerCase()===path.join(OUT,'accessibility_sensitivity.json').toLowerCase()))throw new Error('Extended window requires --output with a separate report path');
  return {count,step,window,output:out?path.resolve(out):path.join(OUT,'accessibility_sensitivity.json')};
}
function main(argv=process.argv.slice(2)){
  const cfg=options(argv),started=Date.now();
  console.error('accessibility sensitivity: loading archived inputs');
  const baselinePath=path.join(OUT,'accessibility.json'),facilityPath=path.join(OUT,'facilities.json'),cellPath=path.join(OUT,'cells.geojson'),samplePath=path.join(OUT,'walk_details.json');
  const beforePath=path.join(OUT,'accessibility_sensitivity_before_fixes.json');
  const hoursPaths=model.HOURS_INPUT_PATHS||[path.join(ROOT,'data/destinations/nemc_hours_20261202/facility_hours.json'),path.join(ROOT,'data/destinations/public_hours_20261202/facility_hours.json')];
  const routeAuditDir=path.join(ROOT,'data/transit/route_audit_20261202');
  const sources=[baselinePath,facilityPath,cellPath,samplePath,beforePath,...hoursPaths,routeAuditDir,path.join(ROOT,'data/transit/stage2_20261129/service_calendar_2026_2027.json'),path.join(__dirname,'calibration.json'),path.join(OUT,'route_shapes.json'),path.join(ROOT,'data/transit/fare_rules_20261128/published_fare_rules.json'),path.join(ROOT,'data/transit/fare_rules_20261128/route_base_fare_crosswalk.csv'),path.join(OUT,'gtfs_manse.zip'),path.join(OUT,'walk_graph.js'),path.join(OUT,'walk_attributes.json'),__filename,...['build-accessibility','facility-hours','routing','walk-network','current-registration','supplemental-observations','weekday-endpoint-profile','route-distance','fare'].map(name=>path.join(__dirname,name+'.cjs'))];
  // Snapshot before reading inputs or creating the evaluator, including absent
  // optional inputs so a writer cannot silently add one halfway through.
  const sourceSnapshot=snapshotSources(sources);
  if(fs.existsSync(routeAuditDir))for(const name of fs.readdirSync(routeAuditDir).filter(name=>name.endsWith('.json')))Object.assign(sourceSnapshot,snapshotSources([path.join(routeAuditDir,name)]));
  const baseline=read(baselinePath),all=read(facilityPath).facilities,fac=model.facilities();
  if(JSON.stringify(baseline.categories?.map(c=>c.id))!==JSON.stringify(model.CATEGORIES.map(c=>c.id)))throw new Error('Saved accessibility categories differ from current model; rebuild accessibility before audit');
  const hoursSources=hoursPaths.filter(p=>fs.existsSync(p)).map(p=>({source:sourceKey(p),document:read(p)}));
  const before=fs.existsSync(beforePath)?read(beforePath):null,currentOrigins=model.origins();
  const points=preservedOrigins(before,currentOrigins,cfg.count)||selectOrigins(currentOrigins,baseline,cfg.count);
  const archivedSamples=fs.existsSync(samplePath)?read(samplePath):null;
  for(const p of points){
    const compact=archivedSamples?.grids?.[p.id],detail=compact?.detail_url||compact?.detailUrl||compact?.detail_file;
    if(detail){const target=path.resolve(OUT,'..',detail);if(target.startsWith(OUT+path.sep)&&!(target in sourceSnapshot))Object.assign(sourceSnapshot,snapshotSources([target]));}
  }
  if(cfg.output in sourceSnapshot)throw new Error('Audit output must not replace an input');
  assertStableSources(sourceSnapshot);
  const scenarios=model.SCENARIOS.filter(s=>['wd14','su14'].includes(s.id));
  const {DatabaseSync}=require('node:sqlite'),{createRouting}=require('./routing.cjs');
  const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
  const databaseVersion=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value??null;
  console.error('accessibility sensitivity: loading directed walking network and routing context');
  const r=createRouting(db);
  console.error('accessibility sensitivity: precomputing facility-to-stop reverse egress costs');
  const evaluate=model.createPointEvaluator(r,fac,scenarios);
  console.error('accessibility sensitivity: facility egress ready; evaluating departures');
  const offsets=Array.from({length:2*cfg.window/cfg.step+1},(_,i)=>-cfg.window+i*cfg.step);
  const inputSha256=Object.fromEntries(Object.entries(sourceSnapshot).map(([p,h])=>[sourceKey(p),h]));
  let routeCalculations=0;const results=[];
  try{
    for(const p of points){
      const entry={origin:p,scenarios:{}};
      for(const sc of scenarios){
        const runs=offsets.map(offset=>{routeCalculations++;return {offset,values:evaluate(p,sc,offset)};});
        const comparison=summarizeRuns(runs),saved=baseline.cells[p.id]?.[sc.id]??null;
        entry.scenarios[sc.id]={runs,...comparison,savedBaseline:saved,currentThreePointMatchesSaved:JSON.stringify(saved)===JSON.stringify(comparison.coarseMedian)};
      }
      const support=populationSupport(p,archivedSamples);
      if(support.status==='available'){
        const sc=scenarios.find(s=>s.id==='wd14'),runs=model.OFFSETS_MIN.map(offset=>{routeCalculations++;return {offset,values:evaluate(support.point,sc,offset)};});
        const supportMedian=aggregateAuditRuns(runs.map(x=>x.values)),centre=entry.scenarios.wd14.coarseMedian;
        support.comparison={scenario:sc.id,offsetsMin:model.OFFSETS_MIN,median:supportMedian,centreMedian:centre,
                            countDeltas:countDeltas(supportMedian,centre),runs};
      }
      entry.populationSupport=support;results.push(entry);
      console.error('accessibility sensitivity',results.length,'/',points.length,'route calculations',routeCalculations);
    }
    const summaries=results.flatMap(x=>Object.values(x.scenarios));
    const dimensions=summaries.flatMap(s=>s.dimensions);
    const changes=dimensions.filter(d=>Number.isFinite(d.denseMinusCoarse)&&d.denseMinusCoarse!==0);
    const changedInputs=changedSources(sourceSnapshot);
    const finalDatabaseVersion=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value??null;
    if(finalDatabaseVersion!==databaseVersion)changedInputs.push('dashboard/service/transit.sqlite dataset version');
    const report={schemaVersion:1,generatedAt:new Date().toISOString(),measurementState:'current_post_fixes',databaseVersion,
                  cohort:{preservedPreFixGridIds:!!before,source:before?path.relative(ROOT,beforePath).replaceAll('\\','/'):null,gridIds:points.map(p=>p.id)},
                  auditWindow:{halfWidthMin:cfg.window,totalWidthMin:cfg.window*2,stepMin:cfg.step,kind:cfg.window===20?'default_40min':'extended_departure_window'},
                  method:'Deterministic purposive sample, exact same router/facility/budget calculation as the full accessibility builder. Current three departures compared with dense departures in a '+(cfg.window*2)+'-minute window; archived100m support points only when present.',
                  sampleDesign:'Original high/low population, low hospital access, centre/outer location and slow-walk sensitivity cohort; when a pre-fix report is preserved, reuse exactly those grid IDs with current origin metadata instead of reranking. Not a random or representative sample.',
                  scenarios:scenarios.map(({id,label,departureAt,speed})=>({id,label,departureAt,speed})),coarseOffsetsMin:model.OFFSETS_MIN,denseOffsetsMin:offsets,
                  layout:baseline.metadata.layout,categories:model.CATEGORIES.map(c=>({id:c.id,label:c.label})),
                  summary:{origins:points.length,originScenarios:summaries.length,routeCalculations,changedCountDimensions:changes.length,totalCountDimensions:dimensions.length,
                           maxAbsoluteCountDelta:changes.length?Math.max(...changes.map(x=>Math.abs(x.denseMinusCoarse))):0,
                           phaseDependentDimensions:dimensions.filter(d=>d.max>d.min).length,
                           unknownCountDimensions:dimensions.filter(d=>d.denseMinusCoarse===null).length,
                           currentThreePointMismatchWithSaved:summaries.filter(s=>!s.currentThreePointMatchesSaved).length,
                           originsWithArchived100mSupport:results.filter(x=>x.populationSupport.status==='available').length,
                           supportOriginsWithCountDifference:results.filter(x=>x.populationSupport.comparison?.countDeltas.some(v=>Number.isFinite(v)&&v!==0)).length},
                  facilityAudit:auditFacilities(all,{evaluatedFacilities:fac,hoursSources}),inputSha256,inputsChangedDuringAudit:changedInputs,
                  limits:['Sample findings cannot establish a district-wide error rate or corrected population accessibility share.',
                          '100m support-cell centres are not actual homes or weighted within-grid population distributions.',
                          'Facility coordinates are representative points; entrance access and current operating hours require separate evidence.',
                          'Routes use modeled regular trips and assumed walking/crossing costs, not observed individual journeys.',
                          'Dense samples remain confined to the configured '+(cfg.window*2)+'-minute window and do not cover all departures or days; a long headway may exceed this window.',
                          'Direct walking is capped at30min, access/egress at15min each and transfers at2, matching the full model; these are constrained model results.'],
                  elapsedSeconds:Math.round((Date.now()-started)/1000),results};
    if(changedInputs.length)throw new Error('Inputs changed during audit: '+changedInputs.join(', ')+'; rerun after writers stop');
    const target=cfg.output;writeStableReport(target,report,sourceSnapshot);
    console.log(JSON.stringify({output:path.relative(ROOT,target),summary:report.summary,facilityAudit:report.facilityAudit,elapsedSeconds:report.elapsedSeconds},null,2));
  }finally{db.close();}
}
module.exports={distance,selectOrigins,preservedOrigins,summarizeRuns,aggregateAuditRuns,countDeltas,auditFacilities,populationSupport,options,snapshotSources,changedSources,assertStableSources,writeStableReport};
if(require.main===module)main();
