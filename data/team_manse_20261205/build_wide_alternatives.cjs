'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {parseCsv}=require('./build_capacity.cjs');
const ROOT=path.resolve(__dirname,'../..'),A=path.join(ROOT,'teams/MANSE_Alternative_Wide_Agent'),D=path.join(ROOT,'teams/MANSE_Alternative_Wide_Data');
const json=name=>JSON.parse(fs.readFileSync(path.join(A,name+'.json'),'utf8'));
const csv=name=>parseCsv(fs.readFileSync(path.join(D,name+'.csv'),'utf8'));
function build(){
 const status=json('status'),candidates=json('candidates'),destinationStatus=json('destination_status');
 const paths=csv('01_all_direct_paths'),conditions=csv('02_stop_hour_display'),top3=csv('03_top3_candidates'),comparison=csv('04_298_comparison');
 assert.equal(paths.length,318528);assert.equal(conditions.length,50400);assert.equal(comparison.length,298);
 assert.equal(Object.keys(status).length,conditions.length);
 const index=new Map(),counts={},destinationCounts={},destinationNames={};
 for(const r of paths){
  const key=[r.source_origin_key,r.day_type,r.hour].join('|'),dest=r.source_destination_key.split('|')[3],dk=key+'|'+dest;
  index.set(key+'|'+r.path_id,r);counts[r.final_basis]=(counts[r.final_basis]||0)+1;
  const g=destinationCounts[dk]||=[0,0,0,0];g[0]++;if(r.assessed==='True')g[1]++;if(r.candidate_usable==='True')g[2]++;if(r.c_path_valid==='True')g[3]++;
  destinationNames[dest]=r.destination_name;
 }
 assert.equal(index.size,paths.length,'Duplicate path-condition keys');
 assert.equal(Object.keys(destinationStatus).length,Object.keys(destinationCounts).length);
 for(const [k,v] of Object.entries(destinationStatus))assert.deepEqual(v.slice(0,3),destinationCounts[k].slice(0,3),k);
 let candidatePaths=0;
 const byKey=new Map(conditions.map(r=>[[r.stop_key,r.day_type,r.hour].join('|'),r]));
 for(const [key,s] of Object.entries(status)){
  const r=byKey.get(key);assert.ok(r,'Unknown status key '+key);
  for(const field of ['structural_paths','assessed_paths','candidate_paths','unknown_paths'])assert.equal(s[field],Number(r[field]),key+' '+field);
  assert.equal(s.ui_status,r.ui_status);assert.equal(s.internal_reason,r.internal_reason);
  const rows=candidates[key]||[];assert.equal(rows.length,s.candidate_paths);
  for(const c of rows){
   const p=index.get(key+'|'+c.path_id);assert.ok(p);assert.equal(p.candidate_usable,'True');assert.notEqual(c.alternative_route,'8471');assert.ok(c.final_spare_90_ph>0);assert.equal(c.actual_route_verified,false);
   for(const field of ['source_destination_key','destination_name','alternative_route','alternative_direction','final_basis'])assert.equal(c[field],p[field]);
   for(const field of ['final_spare_80_ph','final_spare_90_ph','final_spare_100_ph','c_stress_spare_90_ph']){if(p[field]==='')assert.equal(c[field],null);else assert.ok(Math.abs(c[field]-Number(p[field]))<1e-9,key+' '+field);}
   assert.equal(c.destination_stop_id,p.source_destination_key.split('|')[3]);if(c.final_basis.startsWith('C'))assert.ok(c.c_stress_spare_90_ph>0);
   candidatePaths++;
  }
 }
 assert.ok(Object.keys(candidates).every(k=>status[k]));
 assert.equal(candidatePaths,paths.filter(p=>p.candidate_usable==='True').length);
 assert.equal(counts['A 기존 산출'],15331);assert.equal(counts['B 완화 추정'],15549);
 assert.ok(comparison.every(r=>r.actual_achievement_pct===''));
 const meta={source:'MANSE_Alternative_Wide_Agent (1).zip / MANSE_Alternative_Wide_Data (1).zip',paths:paths.length,conditions:conditions.length,comparison:comparison.length,top3Rows:top3.length,candidatePaths,basisCounts:counts,independentPaths:true,actualRouteVerified:false,policyJointAllocation:false,destinationStatusValidation:'first 3 counts verified against CSV; fourth source value preserved without inferred definition',sourceSha256:{}};
 for(const file of fs.readdirSync(A).filter(n=>n.endsWith('.json')))meta.sourceSha256[file]=crypto.createHash('sha256').update(fs.readFileSync(path.join(A,file))).digest('hex');
 const displaySource={stops:{}};
 for(const r of conditions){const stop=displaySource.stops[r.stop_key]||={days:{}},series=stop.days[r.day_type]||={hours:[],risk_scores:[],supply_burden_pct:[],basis:[],usable:[]},i=Number(r.hour);series.hours[i]=i;series.risk_scores[i]=Number(r.display_risk_score);series.supply_burden_pct[i]=Number(r.display_supply_burden_pct);series.basis[i]=r.display_basis;series.usable[i]=r.display_usable==='True';}
 const display=require('./build_continuous_display.cjs').build(displaySource);display.source='MANSE_Alternative_Wide_Data/02_stop_hour_display.csv';
 fs.writeFileSync(path.join(ROOT,'vulnerability_map/output/continuous_hourly_display.js'),'// 최신 Wide 표시용 추정·보간값. 정책 원자료 아님.\nwindow.MANSE_CONTINUOUS_DISPLAY = '+JSON.stringify(display)+';\n');
 return {status,candidates,destinationStatus,destinationNames,meta};
}
if(require.main===module){
 const data=build(),out=path.join(ROOT,'vulnerability_map/output/wide_alternatives');fs.mkdirSync(out,{recursive:true});const sizes={};
 const routes=[...new Set(Object.keys(data.status).map(k=>k.split('|')[0]))];
 for(const route of routes){
  const shard={status:{},candidates:{},destinationStatus:{},destinationNames:data.destinationNames,meta:data.meta};
  for(const field of ['status','candidates','destinationStatus'])for(const [k,v] of Object.entries(data[field]))if(k.startsWith(route+'|'))shard[field][k]=v;
  const body='// 독립 경로별 참고 추정. 합산 및 정책 공동배정 금지.\nwindow.MANSE_WIDE_ALTERNATIVES_ROUTES ||= {};\nwindow.MANSE_WIDE_ALTERNATIVES_ROUTES['+JSON.stringify(route)+'] = '+JSON.stringify(shard)+';\n';
  fs.writeFileSync(path.join(out,route+'.js'),body);sizes[route]=Buffer.byteLength(body);
 }
 console.log(JSON.stringify({meta:data.meta,shardBytes:sizes}));
}
module.exports={build};
