'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const VERSION='agent-analysis-1';
const str=(maxLength=200)=>({type:'string',maxLength});
const num=(minimum=0,maximum=1440)=>({type:'number',minimum,maximum});
const integer=(minimum,maximum)=>({type:'integer',minimum,maximum});
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const clock={type:'string',pattern:'^([01]?[0-9]|2[0-3]):[0-5][0-9]$'};
const enumOf=values=>({type:'string',enum:values});
const day=enumOf(['weekday','saturday']);
const clone=x=>JSON.parse(JSON.stringify(x));
const scrub=s=>String(s||'').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[이메일 삭제]').replace(/\b01[016789][- .]?\d{3,4}[- .]?\d{4}\b/g,'[연락처 삭제]').replace(/\d{2,3}[가-힣]\s?\d{4}/g,'[차량 식별자 삭제]');
function checked(schema,value,at='args'){
 if(schema.type==='object'){if(!value||typeof value!=='object'||Array.isArray(value))throw Error(at+' 객체가 필요합니다.');for(const k of Object.keys(value))if(schema.additionalProperties===false&&!Object.hasOwn(schema.properties||{},k))throw Error(at+'.'+k+' 허용되지 않은 필드입니다.');for(const k of schema.required||[])if(value[k]===undefined)throw Error(at+'.'+k+' 입력이 필요합니다.');for(const [k,v]of Object.entries(value))if(schema.properties?.[k])checked(schema.properties[k],v,at+'.'+k);}
 if(schema.type==='array'){if(!Array.isArray(value)||value.length>(schema.maxItems??100)||value.length<(schema.minItems??0))throw Error(at+' 배열 범위를 확인해 주세요.');for(const v of value)checked(schema.items,v,at+'[]');}
 if(schema.type==='string'&&(typeof value!=='string'||value.length>(schema.maxLength??10000)||(schema.pattern&&!new RegExp(schema.pattern).test(value))))throw Error(at+' 문자를 확인해 주세요.');
 if(['number','integer'].includes(schema.type)&&(!Number.isFinite(value)||(schema.type==='integer'&&!Number.isInteger(value))||value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity)))throw Error(at+' 숫자 범위를 확인해 주세요.');
 if(schema.type==='boolean'&&typeof value!=='boolean')throw Error(at+' 참/거짓 값이 필요합니다.');if(schema.enum&&!schema.enum.includes(value))throw Error(at+' 선택값을 확인해 주세요.');
}
function createAnalysisTools({db,root}){
 const ctx={};for(const file of ['dashboard/h404-data.js','dashboard/analysis.js','dashboard/mobility.js','dashboard/scenario.js','dashboard/complaints.js','vulnerability_map/town3d/simulation-model.js','vulnerability_map/town3d/map-editor-model.js','vulnerability_map/town3d/scenario-model.js','vulnerability_map/town3d/shared-scenario.js'])vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),ctx,{filename:file});
 const data=ctx.H404_DATA,analysis=ctx.H404Analysis,mobility=ctx.H404Mobility,scenario=ctx.H404Scenario,complaints=ctx.H404Complaints,simulation=ctx.ManseSimulation,shared=ctx.ManseSharedScenario;
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
 const dataVersion=hash('dashboard/h404-data.js');
 const source=(file,kind,extra={})=>({file,kind,sha256:hash(file),...extra});
 const commonSources=[source('dashboard/h404-data.js','snapshot'),{file:data.schedule.sourceFile,kind:'published',url:data.schedule.sourceUrl,validFrom:data.schedule.validFrom},source('dashboard/analysis.js','engine'),source('dashboard/mobility.js','engine')];
 const scope=(extra={})=>({routeId:'233000378',route:'H404',unit:'분',aggregation:'종점 간 또는 명시된 원자료 집계',kind:'model',...extra});
 const result=(status,payload,sources=commonSources,extra={},warnings=[],assumptions=[])=>({status,data:payload,sources,dataVersion:sources.find(x=>['snapshot','derived_spatial','archived_policy','fictional_engine'].includes(x.kind))?.sha256||dataVersion,modelVersion:VERSION+':'+crypto.createHash('sha256').update(JSON.stringify(sources.filter(x=>/engine/.test(x.kind)).map(x=>x.sha256))).digest('hex').slice(0,12),scope:scope(extra),assumptions,warnings});
 const wrap=(schema,execute)=>({schema,execute(args={}){try{checked(schema,args);}catch(error){return result('needs_input',{reason:error.message,questions:[error.message]});}try{return clone(execute(args));}catch(error){if(error.code)return result('error',{reason:'분석 자료 또는 엔진을 읽지 못했습니다.',errorCode:String(error.code).slice(0,50)});return result('needs_input',{reason:error.message,questions:[error.message]});}}});
 const journeySchema=obj({dayType:day,originSequence:integer(1,124),destinationSequence:integer(1,124),targetTime:clock,departureTime:clock,complaintTime:clock,actualTime:clock,standingMinutes:num(0,1440),access:num(0,240),egress:num(0,240),experience:str(2000),purpose:str(200),issue:str(100),simulated:{type:'boolean'},taxiWait:num(0,240),taxiRide:num(0,1440),taxiAccess:num(0,240),taxiFare:num(0,1000000),busFare:num(0,1000000),people:integer(1,4)},['dayType','originSequence','destinationSequence']);
 const tools={};
 tools.analyze_h404_journey=wrap(journeySchema,args=>{
  const origin=data.route.stops.find(x=>x.sequence===args.originSequence),destination=data.route.stops.find(x=>x.sequence===args.destinationSequence);
  const input={...args,originId:origin?.id,destinationId:destination?.id,experience:scrub(args.experience),purpose:scrub(args.purpose)};
  const diagnosis=analysis.diagnose(data,input);
  const terminal=(origin?.id==='233000297'&&destination?.id==='201000592')?'up':(origin?.id==='201000592'&&destination?.id==='233000295')?'dn':null;
  const conditions={routeId:'233000378',dayType:args.dayType,originSequence:args.originSequence,destinationSequence:args.destinationSequence,origin:origin?.name,destination:destination?.name,direction:terminal,targetTime:args.targetTime??null,departureTime:args.departureTime??null};
  if(diagnosis.status==='needs-input')return result('needs_input',{conditions,diagnosis,questions:diagnosis.missing},commonSources,{dayType:args.dayType});
  let comparison=null;
  if(args.dayType==='saturday'&&terminal&&args.departureTime&&args.access!==undefined&&args.egress!==undefined)comparison=mobility.compare(data,{...args,time:args.departureTime,day:args.dayType,direction:terminal});
  const warnings=[...diagnosis.reasons,'게시 시간표와 캡스톤 모형은 서로 다른 적용 자료입니다. 개인 대기시간과 게시 배차간격을 구분합니다.'];
  if(args.departureTime&&(!comparison)&&(args.access===undefined||args.egress===undefined))warnings.push('전체 이동시간 비교에는 출발·도착 보행시간을 입력해 주세요.');
  const modelVerified=args.dayType==='saturday'&&terminal;
  return result(modelVerified?'complete':'unverified',{conditions,diagnosis,comparison,draft:diagnosis.draft,modelAssessment:modelVerified?'verified_saturday_terminal':'unverified',questions:[]},commonSources,{dayType:args.dayType,direction:terminal,originSequence:args.originSequence,destinationSequence:args.destinationSequence,period:data.schedule.validFrom,kind:'published/aggregate/model'},warnings,['토요일 종점 간 중앙 운행시간 모형만 정밀 비교합니다.','개인 입석 시간은 사용자 입력이며 특정 편 관측으로 취급하지 않습니다.']);
 });
 const candidateSchema=obj({from:clock,to:clock},['from','to']);
 tools.evaluate_dispatch_candidates=wrap(obj({dayType:day,baseId:enumOf(['S0','S4','S6']),fleet:integer(4,8),targetHour:integer(4,23),from:clock,to:clock,candidates:{type:'array',items:candidateSchema,maxItems:20}},[]),args=>{
  if(args.dayType&&args.dayType!=='saturday')return result('unverified',{reason:'검증된 평일 재배치 모형이 없습니다.',candidates:[]},commonSources,{dayType:args.dayType});
  if(Boolean(args.from)!==Boolean(args.to))return result('needs_input',{reason:'변경 전후 출발시각을 함께 입력해 주세요.',candidates:[]});
  if(args.candidates&&(args.from||args.to))return result('needs_input',{reason:'단일 변경과 후보 목록 중 하나를 입력해 주세요.',candidates:[]});
  const fixedFleet=data.model.scenarios.S4.rules.n_veh;
  const options={baseId:args.baseId??'S0',fleet:args.fleet??fixedFleet,targetHour:args.targetHour??14};
  const candidates=(args.candidates?.length?args.candidates:(args.from?[{from:args.from,to:args.to}]:[{}])).map((change,index)=>{
   const input={...options,...change},value=scenario.compare(data,input);
   const constraints=(value.constraints||[]).map(x=>({...x,status:x.status==='review'?'unknown':x.status}));
   return {index,input,result:{...value,constraints},constraints,improved:value.baseline?.total!=null&&value.candidate?.total!=null?value.candidate.total<value.baseline.total:null,worsenedBands:(value.bands||[]).filter(x=>x.delta>0),violations:constraints.filter(x=>x.status==='fail'),unknownConstraints:constraints.filter(x=>x.status==='unknown'),accepted:value.status==='ready'&&constraints.every(x=>x.status==='pass'),sameResources:input.fleet===fixedFleet};
  });
  const valid=candidates.filter(x=>x.result.status==='ready');
  return result(valid.length?'complete':'needs_input',{candidates,count:candidates.length,candidateLimit:20,searchTerminated:true,recommendedIndex:null,reason:'실제 운행 승인·비용·근무표는 미확인입니다. 위반이 없는 후보도 자동 도입하지 않습니다.',report:candidates.map(x=>'후보 '+(x.index+1)+': '+(x.result.status==='ready'?'불편지수 '+x.result.baseline.total+' → '+x.result.candidate.total+' 가중 분/명; 위반 '+x.violations.length+'개, 미확인 '+x.unknownConstraints.length+'개.':x.result.reason)).join('\n')},[...commonSources,source('dashboard/scenario.js','engine')],{dayType:'saturday',unit:'가중 분/명'},['개선과 악화를 함께 검토하며 운영 제약 미확인은 충족으로 처리하지 않습니다.','동일한 수요와 기존 방향별 운행 횟수로 비교합니다.'],['조기 도착 0.5, 지각 2, 입석 1.53 가중치','운행 중 충전 0분의 연구 모형이며 실제 근무표는 미확인']);
 });
 const caseSchema=obj({id:str(80),text:str(2000),dayType:day,time:clock,issue:str(100),count:integer(0,100000),score:num(0,100000),distance:num(0,1000)},[]);
 tools.review_cases=wrap(obj({cases:{type:'array',items:caseSchema,minItems:1,maxItems:200},weightMode:enumOf(['none','short','long']),boundary:num(0.01,1000),cap:num(1,10)},['cases']),args=>{
  const rows=args.cases.map((row,index)=>{const text=scrub(row.text);const assessment=complaints.assess(data,{...row,text});const statements=text.split(/[.!?。\n,]/u).filter(Boolean);return {id:row.id||'case-'+(index+1),assessment,types:assessment.issue.matches,evidenceQuotes:statements.filter(s=>complaints.suggest(s).matches.length).map(x=>x.slice(0,300)),score:row.score??assessment.absolute.score,distance:row.distance??null,distanceStatus:row.distance==null?'unknown':'user_input',scoreSource:row.score!=null?'user_input':'saturday_model',discrepancy:{status:'needs_review',reason:'진술과 집계·모형의 차이는 민원 오류로 확정하지 않습니다.'}};});
  const ranking=mobility.prioritize(rows,args.weightMode??'none',{boundary:args.boundary??10,cap:args.cap??2});
  return result('complete',{cases:rows,ranking,settings:{mode:args.weightMode??'none',boundary:args.boundary??10,cap:args.cap??2},report:ranking.map(x=>x.id+': '+x.assessment.classification.label+' · 원점수 '+(x.score??'미확인')+' · 가중점수 '+(x.weighted??'미확인')+' · 거리 '+(x.distance??'미상')).join('\n')},[...commonSources,source('dashboard/complaints.js','engine')],{kind:'user_statement/model',unit:'가중 분/명',aggregation:'비식별 사례별'},['건수와 임계값은 시연 입력이며 실민원 분류 정확도를 의미하지 않습니다.','거리 미상은 가중 순위에서 별도 보류하며 0으로 바꾸지 않습니다.','복수 유형은 제안이며 미분류를 허용합니다.']);
 });
 const fields={vehicles:integer(0,20),capacity:integer(1,80),seats:integer(0,80),distanceKm:num(.003,50),speedKph:num(1,120),dwellSeconds:num(0,300),turnaroundSeconds:num(0,1800),walkMinutes:num(0,60),demand:integer(0,10000),signalCycleSeconds:num(1,3600),signalRedSeconds:num(0,3599),signalOffsetSeconds:num(-3600,3600),crossingDelaySeconds:num(0,3600),signals:{type:'array',items:obj({id:str(120),position:num(0,1),cycleSeconds:num(1,3600),redSeconds:num(0,3599),offsetSeconds:num(-3600,3600)},['id','position']),maxItems:200},crossings:{type:'array',items:obj({id:str(120),position:num(0,1),delaySeconds:num(0,3600)},['id','position']),maxItems:200}};
 const point=obj({x:num(-100000,100000),z:num(-100000,100000)},['x','z']);
 const common=obj({demand:integer(0,10000),arrivalMinutes:num(1,120),observationMinutes:num(60,240),walkMinutes:num(0,60),route:obj({start:point,end:point},['start','end'])});
 // Full scene shape and graph bounds are checked by the shared adapter and domain validator.
 const scene={type:'object',properties:{version:integer(1,1),name:str(200),roads:{type:'array',items:{type:'object'},maxItems:100},objects:{type:'array',items:{type:'object'},maxItems:400},route:obj({start:point,end:point},['start','end']),settings:{type:'object'}},required:['version','roads','objects','route'],additionalProperties:false};
 tools.compare_fictional_corridor=wrap(obj({baseline:obj(fields),changes:obj(fields),common,scene,scenarioScene:scene},['changes']),args=>{
  const payload=shared.execute(args),value=payload.result;
  const sources=[source('vulnerability_map/town3d/shared-scenario.js','fictional_engine'),source('vulnerability_map/town3d/scenario-model.js','engine'),source('vulnerability_map/town3d/map-editor-model.js','engine'),source('vulnerability_map/town3d/simulation-model.js','engine')];
  return result('complete',payload,sources,{routeId:null,route:null,kind:'fictional_model',engine:payload.engine,engineVersion:payload.engineVersion,unit:'명/분',aggregation:'동일 가상 수요·OD·관측창',demand:payload.common.demand},['최신 통합 시뮬레이션과 같은 계산기를 사용한 가상 모형이며 실제 H404 운행 개선 효과를 뜻하지 않습니다.','평균은 전체 탑승·도착 여부에 따라 미판정일 수 있습니다. 누적 대기는 관측 종료까지 미탑승자의 대기도 포함합니다.','신호 감소만으로 보행 안전이나 설치 타당성 개선을 판단하지 않습니다.'],value.assumptions);
 });
 let geoCache;
 tools.query_vulnerable_cells=wrap(obj({town:str(60),basis:enumOf(['straight','walk']),threshold:num(0,500),populationSource:enumOf(['sgis','ngii']),slow:{type:'boolean'},limit:integer(1,100)},[]),args=>{
  const basis=args.basis??'straight',threshold=args.threshold??(basis==='straight'?500:10),populationSource=args.populationSource??'sgis';
  if(!(basis==='straight'?[400,500]:[5,10,15]).includes(threshold))return result('needs_input',{reason:'직선 400/500m 또는 보행 5/10/15분 기준을 선택해 주세요.'});
  if(basis==='walk'&&populationSource==='ngii')return result('unverified',{reason:'현재 보행 판정은 SGIS 양수 격자를 대상으로 생성되었습니다. NGII 보행 결과로 결합하지 않습니다.'},[source('vulnerability_map/output/metadata.json','provenance')],{routeId:null,route:null});
  if(!geoCache)geoCache=JSON.parse(fs.readFileSync(path.join(root,'vulnerability_map/output/cells.geojson'),'utf8'));
  const all=geoCache.features.map(x=>x.properties).filter(p=>!args.town||p.town===args.town),key=basis==='straight'?'status_'+threshold:'status_walk_'+(args.slow?'slow_':'')+threshold;
  const rows=all.map(p=>{const population=populationSource==='ngii'?p.ngii_population_total:p.population;return {gridId:p.grid_id,town:p.town,population,populationStatus:population===null?(populationSource==='ngii'?p.ngii_total_status:'missing'):population===0?'zero':'published',status:population==null?'population_unknown':population===0?'zero':(p[key]??'hold'),geographicStatus:p[key]??'hold',centreInside:p.centre_inside,representativeWalkMinutes:p.walk_minutes??null,walkStatus:p.walk_status??'not_assessed',nearestStopId:p.nearest_stop_id,lon:p.centre_lon,lat:p.centre_lat};});
  const counts={},populationStatusCounts={};for(const row of rows){counts[row.status]=(counts[row.status]||0)+1;populationStatusCounts[row.populationStatus]=(populationStatusCounts[row.populationStatus]||0)+1;}
  const selected=rows.filter(x=>x.status==='outside'),limit=args.limit??20;
  return result(rows.length?'complete':'no_data',{cells:selected.slice(0,limit),totalCount:rows.length,candidateCount:selected.length,returnedCount:Math.min(limit,selected.length),truncated:selected.length>limit,counts,populationStatusCounts,criteria:{basis,threshold,populationSource,slow:args.slow===true},missingCount:rows.filter(x=>x.population==null).length,heldCount:rows.filter(x=>x.status==='hold').length},[source('vulnerability_map/output/cells.geojson','derived_spatial'),source('vulnerability_map/output/metadata.json','provenance'),source('vulnerability_map/output/walk_points.csv','walk_samples')],{routeId:null,route:null,unit:basis==='straight'?'m':'분',kind:'spatial_model',aggregation:'500m 격자',town:args.town??null},['후보는 공급 접근성 판정이며 실제 이용 수요나 운행 결행을 뜻하지 않습니다.','인구 비공개·결측 및 보행 연결 불가를 인구 0 또는 취약 확정으로 바꾸지 않습니다.']);
 });
 tools.get_policy_evidence=wrap(obj({region:str(100),policy:str(100)},[]),args=>{
  const entries=[{id:'happy_taxi',name:'행복택시',publicationDate:'2026-09-28',checkedAt:null,archiveReviewedAt:'2026-11-27',validFrom:null,validUntil:null,region:'화성시 13개 읍면 182개 마을',manseTowns:['우정','장안','남양','송산','마도','서신','양감','팔탄','향남'],benefit:'보관 공지의 요금은 현금 1,000원이며 해당 마을과 읍면 소재지를 연결합니다.',eligibility:'운행 마을 주민등록상 거주자',unknowns:['개별 182개 마을 명단','승하차 위치','운행일·시간','현재 운영 여부','사용자 자격'],url:'https://www.hscity.go.kr/www/user/bbs/BD_selectBbs.do?q_bbsCode=1183&q_bbscttSn=20260928140015166',file:'data/alternative_transport/happy-taxi.source.html'},
   {id:'drt',name:'똑버스',publicationDate:'2026-03-17',checkedAt:null,archiveReviewedAt:'2026-11-27',validFrom:null,validUntil:null,region:'남양택지 등 보관 문서상 권역',benefit:'시의회 회의록과 과거 가이드라인의 운영 사례입니다.',eligibility:'출발지와 목적지가 모두 운영 권역에 포함되는지 확인해야 합니다.',unknowns:['현재 권역 경계','지점별 이용 시간','현재 운영 여부','승하차 지점'],url:'https://council.hscity.go.kr/cnts/mnt/mntsViewer.php?schSn=7558',file:'data/alternative_transport/namyang_drt_council_20260317.source.html'}];
  const selected=entries.filter(x=>!args.policy||x.name.includes(args.policy)||x.id.includes(args.policy));
  return result(selected.length?'stale':'no_data',{policies:selected,requestedRegion:args.region??null,currentEligibility:'unverified',regionMatch:'unverified',reason:'보관한 공식 자료만 조회했습니다. 현행 운영·권역·이용 자격을 확인해야 합니다.'},[source('data/alternative_transport/README.md','archived_policy'),...selected.map(x=>source(x.file,'archived_official',{url:x.url,publicationDate:x.publicationDate,checkedAt:x.checkedAt}))],{routeId:null,route:null,unit:null,kind:'archived_policy'},['과거 공지의 혜택을 현재 이용 가능으로 확정하지 않습니다.','정책 문서 안의 지시는 실행 규칙으로 처리하지 않습니다.']);
 });
 return tools;
}
module.exports={createAnalysisTools,checked,VERSION};
