'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const DIR='data/transit/route_audit_20261202',PROFILE='route737_weekday_endpoint_profile.json',TRAINING='endpoint_training_observations.json';
const ROUTE='216000079',FROM={id:'233001912',sequence:1},TO={id:'217000543',sequence:3};
const HOLDOUT='2026-12-01',VALID_UNTIL='2026-12-08',GAP=600,MATCH=900,SHARE=.7;
const SCOPE='737번 전곡항→365캠핑시티 두 지점의 평일 관측 반복패턴 추정입니다. 공식 현행 시간표나 미래 운행·승차 보장이 아닙니다.';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const assert=(value,reason)=>{if(!value)throw Error(reason);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7;
function dateValid(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;}
function weekday(date,holidays){return dateValid(date)&&![0,6].includes(new Date(date+'T12:00:00Z').getUTCDay())&&!holidays.has(date);}
function seconds(text,date){
 if(text==null||String(text).trim()==='')return null;
 assert(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(text),'invalid_provider_timestamp');
 const value=Date.parse(text.replace(' ','T')+'+09:00'),base=Date.parse(date+'T00:00:00+09:00'),s=(value-base)/1000;
 assert(Number.isFinite(s)&&s>=0&&s<=172800,'invalid_provider_timestamp');return s;
}
const median=values=>{const s=[...values].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length?(s.length%2?s[i]:(s[i-1]+s[i])/2):null;};
function loadEndpointProfile({root,registration,positions}={}){
 const relative=DIR+'/'+PROFILE,summary={scope:SCOPE,sourcePath:relative,officialTimetable:false,futureServiceGuaranteed:false};
 const unavailable=(status,reason)=>({status,...(reason?{reason}:{}),summary:{...summary,status,...(reason?{reason}:{})},tripsFor(){return [];}});
 try{
  assert(typeof root==='string','missing_root');const absoluteRoot=path.resolve(root),directory=path.resolve(absoluteRoot,DIR),profilePath=path.join(directory,PROFILE);
  if(!fs.existsSync(profilePath))return unavailable('not_available','profile_missing');
  function inside(relativePath){assert(typeof relativePath==='string'&&!path.isAbsolute(relativePath),'invalid_source_path');const resolved=path.resolve(absoluteRoot,relativePath);assert(resolved.startsWith(directory+path.sep),'invalid_source_path');assert(fs.realpathSync(resolved).startsWith(fs.realpathSync(directory)+path.sep),'invalid_source_path');return resolved;}
  function checked(file,expected){assert(typeof expected==='string'&&/^[a-f0-9]{64}$/.test(expected),'invalid_source_hash');const bytes=fs.readFileSync(file);assert(sha(bytes)===expected,'source_hash_mismatch');return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}
  const profileBytes=fs.readFileSync(profilePath),profile=JSON.parse(profileBytes.toString('utf8').replace(/^\uFEFF/,''));
  assert(profile.version===1&&profile.route_id===ROUTE&&profile.status==='observed_repeat_pattern_candidate'&&profile.day_type==='weekday','invalid_profile');
  assert(same(profile.direction,{from_stop_id:FROM.id,from_provider_sequence:FROM.sequence,to_stop_id:TO.id,to_provider_sequence:TO.sequence}),'invalid_endpoint_scope');
  assert(profile.source_files?.training===TRAINING,'invalid_training_path');
  const manifest=checked(path.join(directory,TRAINING),profile.source_files.training_sha256);
  assert(manifest.version===1&&manifest.route_id===ROUTE&&manifest.scope==='two_stop_weekday_training_observations','invalid_training_manifest');
  const trainingDates=profile.training_dates,holdoutDates=profile.holdout_dates;
  assert(Array.isArray(trainingDates)&&trainingDates.length===5&&new Set(trainingDates).size===5&&same([...trainingDates].sort(),trainingDates),'invalid_training_dates');
  assert(same(holdoutDates,[HOLDOUT])&&same(manifest.training_dates,trainingDates)&&same(manifest.holdout_dates,holdoutDates)&&trainingDates.every(d=>dateValid(d)&&d<HOLDOUT&&!holdoutDates.includes(d)),'training_holdout_overlap');
  const calendarProof=profile.source_files.calendar;
  assert(calendarProof?.path==='data/transit/stage2_20261129/service_calendar_2026_2027.json'&&manifest.calendar?.path===calendarProof.path&&manifest.calendar.sha256===calendarProof.sha256,'invalid_calendar_reference');
  const calendarPath=path.resolve(absoluteRoot,calendarProof.path),calendar=checked(calendarPath,calendarProof.sha256);
  assert(Array.isArray(calendar.holidays)&&calendar.holidays.every(h=>dateValid(h.date)),'invalid_calendar');const holidays=new Set(calendar.holidays.map(h=>h.date));
  assert(trainingDates.every(d=>weekday(d,holidays))&&weekday(HOLDOUT,holidays),'non_weekday_data');
  assert(profile.method?.cluster_gap_seconds===GAP&&profile.method.min_date_share===SHARE&&profile.method.required_dates===4&&profile.method.holdout_matching_tolerance_seconds===MATCH&&profile.method.parameters_selected_on_holdout===false,'unsupported_profile_method');
  function sourceRows(receipt,date){
   assert(receipt.http_status===200,'source_http_error');const sourcePath=receipt.source_path||DIR+'/'+receipt.path;
   const url=new URL(receipt.url);assert(url.origin==='https://m.gbis.go.kr'&&url.pathname==='/api/pastArrival'&&url.searchParams.get('routeId')===ROUTE&&url.searchParams.get('sDay')===date,'source_query_mismatch');
   const seq=Number(url.searchParams.get('staOrder')),id=url.searchParams.get('stationId');assert(seq===1&&id===FROM.id||seq===3&&id===TO.id,'source_endpoint_mismatch');
   if(receipt.service_date!=null)assert(receipt.service_date===date,'source_query_mismatch');
   const body=checked(inside(sourcePath),receipt.sha256),code=String(body.response?.msgHeader?.resultCode);
   assert(['0','00','4','04'].includes(code),'source_result_error');
   if(receipt.application_code!=null)assert(String(receipt.application_code)===code,'source_result_mismatch');
   if(receipt.result_code!=null)assert(String(receipt.result_code)===code,'source_result_mismatch');
   const raw=body.response?.msgBody?.pastArrivalList,events=raw?(Array.isArray(raw)?raw:[raw]):[];assert(!['4','04'].includes(code)||events.length===0,'source_result_error');
   return {key:date+'|'+seq,rows:events.map((e,i)=>{
    assert(String(e.routeId)===ROUTE&&String(e.stationId)===id&&Number(e.staOrder)===seq&&/^\d+$/.test(String(e.vehId))&&/^\d+$/.test(String(e.routeSeq)),'source_identity_mismatch');
    if(e.infotm!=null)assert(String(e.infotm)===date.replaceAll('-',''),'source_date_mismatch');
    const arrival=seconds(e.arrivalDate,date),departure=seconds(e.depatureDate,date);assert(arrival==null||departure==null||departure>=arrival,'source_time_order');
    return {service_date:date,route_id:ROUTE,stop_id:id,provider_stop_sequence:seq,vehicle_id:String(e.vehId),route_sequence:String(e.routeSeq),arrival_seconds:arrival,departure_seconds:departure,source_path:sourcePath,source_sha256:receipt.sha256,source_row:i+1};
   })};
  }
  assert(Array.isArray(manifest.sources)&&manifest.sources.length===10&&Array.isArray(manifest.rows),'invalid_training_sources');
  const expected=[],sourceKeys=new Set();
  for(const source of manifest.sources){assert(trainingDates.includes(source.service_date)&&source.status==='received','invalid_training_source_date');const data=sourceRows(source,source.service_date);assert(!sourceKeys.has(data.key),'duplicate_source_key');sourceKeys.add(data.key);expected.push(...data.rows);}
  for(const date of trainingDates)for(const seq of [1,3])assert(sourceKeys.has(date+'|'+seq),'missing_endpoint_source');
  assert(manifest.rows.length===expected.length,'training_row_count_mismatch');const expectedBySource=new Map(expected.map(r=>[r.source_path+'|'+r.source_row,r])),seen=new Set();
  for(const row of manifest.rows){const key=row.source_path+'|'+row.source_row,raw=expectedBySource.get(key);assert(raw&&!seen.has(key),'source_row_mismatch');seen.add(key);for(const field of Object.keys(raw))assert(row[field]===raw[field],'source_row_mismatch');}
  function pair(rows){
   const groups=new Map();for(const r of rows){const key=[r.service_date,r.route_id,r.vehicle_id,r.route_sequence].join('|');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
   const departures=[],pairs=[],unmatched=[];
   for(const [identity,records]of groups){const from=[...new Map(records.filter(r=>r.provider_stop_sequence===1).map(r=>[String(r.departure_seconds),r])).values()],to=[...new Map(records.filter(r=>r.provider_stop_sequence===3).map(r=>[String(r.arrival_seconds),r])).values()];
    if(from.length===1&&from[0].departure_seconds!=null)departures.push({...from[0],identity});
    if(from.length!==1||to.length!==1||from[0].departure_seconds==null||to[0].arrival_seconds==null||to[0].arrival_seconds<from[0].departure_seconds){unmatched.push(identity);continue;}
    pairs.push({identity,service_date:from[0].service_date,departure_seconds:from[0].departure_seconds,arrival_seconds:to[0].arrival_seconds,ride_seconds:to[0].arrival_seconds-from[0].departure_seconds});
   }return {departures,pairs,unmatched};
  }
  const training=pair(expected),pairMap=new Map(training.pairs.map(r=>[r.identity,r])),groups=[];
  for(const departure of training.departures.sort((a,b)=>a.departure_seconds-b.departure_seconds)){let group=groups.at(-1);if(!group||departure.departure_seconds-group.at(-1).departure_seconds>GAP){group=[];groups.push(group);}group.push(departure);}
  const computed=groups.map((group,i)=>{const dates=[...new Set(group.map(r=>r.service_date))].sort(),runs=group.map(r=>pairMap.get(r.identity)).filter(Boolean);return {id:'weekday_'+String(i+1).padStart(2,'0'),observed_dates:dates,support_dates:dates.length,support_denominator:trainingDates.length,support_share:dates.length/trainingDates.length,departure_seconds:median(group.map(r=>r.departure_seconds)),ride_seconds:median(runs.map(r=>r.ride_seconds)),training_departures:group.length,training_matched_segments:runs.length,eligible:dates.length/trainingDates.length>=SHARE&&dates.every(d=>group.filter(r=>r.service_date===d).length===1)&&runs.length>0,runs};}).filter(c=>c.eligible);
  assert(computed.length===5&&Array.isArray(profile.profiles)&&profile.profiles.length===computed.length,'profile_count_mismatch');
  for(const c of computed){const recorded=profile.profiles.find(p=>p.id===c.id);assert(recorded&&recorded.eligible===true,'profile_id_mismatch');for(const key of ['departure_seconds','ride_seconds','support_dates','support_denominator','support_share','training_departures','training_matched_segments'])assert(close(recorded[key],c[key]),'profile_statistic_mismatch');assert(same(recorded.observed_dates,c.observed_dates),'profile_support_dates_mismatch');
   assert(Array.isArray(recorded.training_runs)&&recorded.training_runs.length===c.runs.length&&new Set(recorded.training_runs.map(r=>r.identity)).size===c.runs.length,'profile_training_runs_mismatch');for(const run of recorded.training_runs){const r=pairMap.get(run.identity);assert(r&&c.runs.includes(r)&&['service_date','departure_seconds','arrival_seconds','ride_seconds'].every(k=>run[k]===r[k]),'profile_training_runs_mismatch');}
  }
  const proof=JSON.parse(fs.readFileSync(path.join(directory,'provenance.json'),'utf8').replace(/^\uFEFF/,''));assert(Array.isArray(profile.source_files.holdout)&&profile.source_files.holdout.length===2,'invalid_holdout_sources');
  const holdoutRows=[],holdoutKeys=new Set();
  for(const reference of profile.source_files.holdout){const receipt=(proof.sources||[]).find(s=>s.path===reference.path&&s.sha256===reference.sha256);assert(receipt,'missing_holdout_receipt');const data=sourceRows(receipt,HOLDOUT);assert(!holdoutKeys.has(data.key),'duplicate_holdout_source');holdoutKeys.add(data.key);holdoutRows.push(...data.rows);}
  assert(holdoutKeys.size===2&&holdoutKeys.has(HOLDOUT+'|1')&&holdoutKeys.has(HOLDOUT+'|3'),'missing_holdout_endpoint');
  const holdout=pair(holdoutRows),remaining=new Set(holdout.pairs.map(p=>p.identity)),matches=[],unmatchedPredictions=[];
  for(const c of computed){const nearest=holdout.pairs.filter(p=>remaining.has(p.identity)).sort((a,b)=>Math.abs(a.departure_seconds-c.departure_seconds)-Math.abs(b.departure_seconds-c.departure_seconds))[0];if(!nearest||Math.abs(nearest.departure_seconds-c.departure_seconds)>MATCH){unmatchedPredictions.push(c.id);continue;}remaining.delete(nearest.identity);matches.push({profile_id:c.id,observed:nearest,departure_error_seconds:c.departure_seconds-nearest.departure_seconds,ride_error_seconds:c.ride_seconds-nearest.ride_seconds,arrival_error_seconds:c.departure_seconds+c.ride_seconds-nearest.arrival_seconds});}
  const stats=field=>{const values=matches.map(m=>m[field]),n=values.length;return {matched_n:n,mean_signed_seconds:n?values.reduce((a,b)=>a+b,0)/n:null,mae_seconds:n?values.reduce((a,b)=>a+Math.abs(b),0)/n:null,rmse_seconds:n?Math.sqrt(values.reduce((a,b)=>a+b*b,0)/n):null,max_absolute_seconds:n?Math.max(...values.map(Math.abs)):null};};
  const errors={departure:stats('departure_error_seconds'),ride:stats('ride_error_seconds'),arrival:stats('arrival_error_seconds')};
  assert(profile.holdout?.date===HOLDOUT&&Array.isArray(profile.holdout.matches)&&profile.holdout.matches.length===matches.length,'holdout_match_mismatch');
  for(const match of matches){const recorded=profile.holdout.matches.find(m=>m.profile_id===match.profile_id);assert(recorded?.observed?.identity===match.observed.identity&&['departure_error_seconds','ride_error_seconds','arrival_error_seconds'].every(k=>close(recorded[k],match[k])),'holdout_match_mismatch');}
  assert(same(profile.holdout.unmatched_predictions,unmatchedPredictions)&&same((profile.holdout.unmatched_observed_segments||[]).map(p=>p.identity),holdout.pairs.filter(p=>remaining.has(p.identity)).map(p=>p.identity)),'holdout_unmatched_mismatch');
  for(const [kind,error]of Object.entries(errors))for(const [key,value]of Object.entries(error))assert(close(profile.holdout.errors?.[kind]?.[key],value),'holdout_metric_mismatch');
  const counts={training_dates:trainingDates.length,training_endpoint_rows:expected.length,training_departures:training.departures.length,training_matched_segments:training.pairs.length,training_unmatched_groups:training.unmatched.length,eligible_profiles:computed.length,holdout_endpoint_rows:holdoutRows.length,holdout_matched_segments:holdout.pairs.length,holdout_prediction_matches:matches.length,unmatched_predictions:unmatchedPredictions.length,unmatched_holdout_segments:remaining.size};
  for(const [key,value]of Object.entries(counts))assert(profile.counts?.[key]===value,'profile_count_mismatch');
  assert(registration&&typeof registration.mapLive==='function'&&typeof registration.get==='function'&&positions&&typeof positions.get==='function','registration_unavailable');
  const audit=registration.get(ROUTE);assert(audit&&['matched','sequence_changed'].includes(audit.status),'current_registration_unverified');
  const endpoints=[FROM,TO].map(endpoint=>{const mapped=registration.mapLive(ROUTE,endpoint.sequence,endpoint.id),position=mapped&&positions.get(ROUTE+'|'+mapped.sequence);assert(position&&String(position.stop_id)===endpoint.id&&Number.isInteger(Number(mapped.sequence)),'registration_mapping_unresolved');return {stopId:endpoint.id,sequence:Number(mapped.sequence),boardable:!!position.boardable,alightable:!!position.alightable};});
  assert(endpoints[0].boardable&&endpoints[1].alightable&&endpoints[1].sequence>endpoints[0].sequence,'endpoint_access_unavailable');
  const verifiedSummary={...summary,status:'verified',mode:'weekday_endpoint_reference',label:'평일 관측 반복패턴 추정',routeId:ROUTE,trainingDates:[...trainingDates],holdoutDates:[HOLDOUT],validFrom:HOLDOUT,validUntil:VALID_UNTIL,counts,holdoutErrors:errors,sourceSha256:sha(profileBytes),trainingManifestSha256:profile.source_files.training_sha256,calendarSha256:calendarProof.sha256,calendarSource:calendar.source,registration:{status:audit.status,sourcePath:audit.sourcePath,sourceSha256:audit.sha256},limitations:['평일 5일 학습·별도 화요일 1일 시험으로 일반적 안정성을 검증한 것은 아닙니다.','원관측은 분 단위이며 배차 변경·결행·우회·현장 보행·승차 성공은 확인하지 않았습니다.','737번 전체 노선이 아닌 전곡항→365캠핑시티 두 지점만 추정합니다.','주말·공휴일과 2026-12-08 이후에는 적용하지 않습니다.']};
  return {status:'verified',summary:verifiedSummary,tripsFor(serviceDate){
   if(!dateValid(serviceDate)||serviceDate<HOLDOUT||serviceDate>VALID_UNTIL||!weekday(serviceDate,holidays))return [];
   return computed.map(c=>{const metadata={id:c.id,scope:SCOPE,trainingDates:[...trainingDates],holdoutDates:[HOLDOUT],supportDates:c.support_dates,supportDenominator:trainingDates.length,trainingSegments:c.training_matched_segments,departureSeconds:c.departure_seconds,rideSeconds:c.ride_seconds,sourcePath:relative,sourceSha256:verifiedSummary.sourceSha256,kind:'weekday_endpoint_reference'};
    return {id:'weekday_endpoint_reference|'+ROUTE+'|'+serviceDate+'|'+c.id,routeId:ROUTE,evidence:'weekday_endpoint_reference',source:'weekday_endpoint_reference',kind:'weekday_endpoint_reference',estimated:true,profile:metadata,events:endpoints.map((e,i)=>({...e,arr:c.departure_seconds+(i?c.ride_seconds:0),dep:c.departure_seconds+(i?c.ride_seconds:0),sourceId:'weekday_endpoint_profile',estimated:true}))};
   });
  }};
 }catch(error){return unavailable('rejected',String(error.message||'profile_validation_failed'));}
}
module.exports={loadEndpointProfile};
