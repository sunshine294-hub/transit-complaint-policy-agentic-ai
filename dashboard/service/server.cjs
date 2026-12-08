'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const healthModule=require('./runtime-health.cjs'),BOOT_CODE_HASH=healthModule.fingerprint(path.resolve(__dirname,'../..'));
const {DatabaseSync}=require('node:sqlite');
const {build,initialize,importDemand,ROOT,DB_PATH}=require('./build-db.cjs');
const {loadVworldConfig}=require('./vworld-config.cjs');
const {filterDetours}=require('./detour-filter.cjs');
const ENDPOINT='https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalItemv2';
// Keyless GBIS mobile lookup; used when the portal key is missing or rejected (401/403).
const PUBLIC_ENDPOINT='https://m.gbis.go.kr/api/stationArrivals';
// Measured 2026-11-28 (data/transit/live_field_provision_20261128): type 11 returns real seat counts;
// type 13 always returns 0 and type 30 returns -1, so those are "not provided", never "full".
// Type 50 (화성똑버스, demand-responsive DRT): no arrival prediction in 3 surveys (2026-11-28 22h, 11-29 21h,
// 11-30 11h; 58-60 listings each, incl. 똑버스05 at 10-min headway), so seats/crowding are not provided.
// Type 51 (airport 8822/8835): 2026-12-02 repeated survey (survey-airport.cjs) caught 8822 predictions 4-6 stops away
// with remainSeatCnt -1 and crowded 0, the same 'not provided' codes as type 30.
const SEAT_PROVISION={11:'provided',13:'not_provided',30:'not_provided',50:'not_provided',51:'not_provided'};
const CROWDING_PROVISION={11:'provided',13:'provided',30:'not_provided',50:'not_provided',51:'not_provided'};
const TTL_MS=60000, MIN_INTERVAL_MS=30000, DAILY_LIMIT=500;
function publicOrigin(){const raw=String(process.env.MANSE_PUBLIC_ORIGIN||'').trim();if(!raw)return null;try{const u=new URL(raw);return /^https?:$/.test(u.protocol)?{host:u.host,origin:u.origin}:null;}catch{return null;}}
function loadKey(){let key=process.env.DATA_GO_KR_SERVICE_KEY||'';if(!key){try{const text=fs.readFileSync(path.join(ROOT,'.env'),'utf8');const m=text.match(/^\s*DATA_GO_KR_SERVICE_KEY\s*=\s*(.*?)\s*$/m);if(m)key=m[1].replace(/^['"]|['"]$/g,'');}catch{}}try{return decodeURIComponent(key);}catch{return key;}}

// 정책 출처 감시(vulnerability_map/build_policy_watch.cjs). 화면의 「정책 재확인」 버튼(POST)과 서버 자동 점검(6시간마다)이 같은 실행을 공유한다.
const policyWatch=(()=>{let mod=null,running=null;const load=()=>mod||(mod=require(require('node:path').join(__dirname,'..','..','vulnerability_map','build_policy_watch.cjs')));
 let llm=null;const getLlm=()=>llm||(llm=load().defaultLlm());
 let runningDeep=false;
 return {run(trigger){const deep=trigger==='button';if(running){return deep&&!runningDeep?running.catch(()=>{}).then(()=>this.run(trigger)):running;}runningDeep=deep;running=load().run({trigger,llm:getLlm(),deep}).finally(()=>{running=null;runningDeep=false;});return running;},decide(id,action){if(running)throw Object.assign(Error('watch_running'),{status:409});return load().decide({id,action});},confirm(id){if(running)throw Object.assign(Error('watch_running'),{status:409});return load().confirm({id});},read(){try{return JSON.parse(require('node:fs').readFileSync(load().WATCH,'utf8'));}catch{return null;}},get running(){return !!running;}};})();
function createService(options={}) {
 const deskStore=require('./desk-store.cjs').createDeskStore({file:options.deskStorePath||path.join(ROOT,'data','private','desk_store.json')});
 const dbPath=options.dbPath||DB_PATH;
 if(!fs.existsSync(dbPath))build(dbPath);
 const db=new DatabaseSync(dbPath);initialize(db);if(!db.prepare('SELECT count(*) n FROM demand_aggregates').get().n&&options.dbPath===undefined){const ctx={};require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT,'dashboard/h404-data.js'),'utf8'),ctx);db.exec('BEGIN');try{importDemand(db,ctx.H404_DATA);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}}
 const key=options.key===undefined?loadKey():options.key;
 const fetcher=options.fetcher||fetch;
 const inFlight=new Map();
 // Seat-probability profile (광역 type 11) built by data/transit/seat_depletion_20261201/build-seat-profile.cjs; reloaded when the file changes.
 const seatModel=require('./seat-probability.cjs'),SEAT_PROFILE=options.seatProfilePath||path.join(ROOT,'data/transit/seat_depletion_20261201/seat_profile.json');let seatProfile=null,seatProfileMtime=0;
 function currentSeatProfile(){try{const m=fs.statSync(SEAT_PROFILE).mtimeMs;if(m!==seatProfileMtime){seatProfile=seatModel.loadProfile(SEAT_PROFILE);seatProfileMtime=m;}}catch{seatProfile=null;seatProfileMtime=0;}return seatProfile;}
 // 일반형(13)은 숫자 잔여석이 없어 혼잡도 기반 프로파일(build-crowding-profile.cjs)로 좌석 여유 확률을 추정한다.
 const CROWD_PROFILE=options.crowdingProfilePath||path.join(ROOT,'data/transit/seat_depletion_20261201/crowding_profile.json');let crowdProfile=null,crowdProfileMtime=0;
 const BOARD_TABLE=options.boardingLambdaPath||path.join(ROOT,'data/transit/seat_depletion_20261201/boarding_lambda.json');let boardTable=null,boardTableMtime=0;
 function currentBoardTable(){try{const m=fs.statSync(BOARD_TABLE).mtimeMs;if(m!==boardTableMtime){boardTable=seatModel.loadProfile(BOARD_TABLE);boardTableMtime=m;}}catch{boardTable=null;boardTableMtime=0;}return boardTable;}
 let routeTypes=null;function routeTypeOf(id){if(!routeTypes){routeTypes=new Map();for(const f of ['routes.json','routes_local.json']){try{for(const r of JSON.parse(fs.readFileSync(path.join(ROOT,'data/transit/seat_depletion_20261201',f),'utf8')).routes)routeTypes.set(String(r.route_id),r.type);}catch{}}}return routeTypes.get(String(id))??null;}
 function currentCrowdProfile(){try{const m=fs.statSync(CROWD_PROFILE).mtimeMs;if(m!==crowdProfileMtime){crowdProfile=seatModel.loadProfile(CROWD_PROFILE);crowdProfileMtime=m;}}catch{crowdProfile=null;crowdProfileMtime=0;}return crowdProfile;}
 function withSeatProbability(body,route,seq){
  if(!body||!Array.isArray(body.items))return body;const profile=currentSeatProfile();
  const crowd=currentCrowdProfile(),boards=currentBoardTable();
  // 일반형(13)·마을(30): 입석이 허용돼 탑승 자체는 가능하다. 혼잡도 1(여유)=앉을 수 있음으로 보고, 탑승 인원은 포아송으로 예측한다.
  const local=item=>(item.route_type===13||item.route_type===30)?{boardable:true,seat_available:item.first_crowding==null?null:item.first_crowding===1,first_boarding_forecast:seatModel.boardingForecast(boards,{routeId:String(route),targetSeq:Number(seq),stopsAway:item.first_stops_away})}:{};
  return {...body,seat_profile:profile?{observed_from:profile.observedFrom,observed_to:profile.observedTo}:null,crowding_profile:crowd?{observed_from:crowd.observedFrom,observed_to:crowd.observedTo}:null,items:body.items.map(item=>item.seat_provision==='provided'?{...item,first_seat_probability:seatModel.seatProbability(profile,{routeId:String(route),targetSeq:Number(seq),stopsAway:item.first_stops_away,seats:item.first_remaining_seats})}:item.crowding_provision==='provided'?{...item,...local(item),first_seat_probability:seatModel.crowdingSeatProbability(crowd,{routeId:String(route),targetSeq:Number(seq),stopsAway:item.first_stops_away,crowding:item.first_crowding})}:{...item,...local(item)})};
 }
 const actualBoarding=require('./actual-boarding.cjs').createActualBoarding(options.actualBoardingDir||path.join(ROOT,'data/transit/gg_metro_ridership_20261203'));
 function boardingPath(route,{fromSeq,toSeq,fromStop,toStop,hour=null,dayType='all'}){
  const table=currentBoardTable(),stops=table?.routes?.[route];
  const note='정류장 일평균 승차(2025 교통카드) ÷ 그 정류장 일평균 버스 출발 대수 = 버스 1대당 평균 승차 인원 λ. 하루 평균이라 출퇴근 시간대 차이는 반영하지 않으며, 실제 대기 인원 관측이 아닙니다.';
  if(!stops)return {status:'no_table',route_id:route,items:[],note};
  // 순번이 바뀐 등록표는 ID로 맞추되, 순환 노선의 중복 정류장은 두 끝점을 함께 골라야 한다.
  // 끝점이 없거나 동률로 모호하면 전체 노선으로 확장하지 않고 자료를 보류한다.
  const hasSeq=seq=>Number.isInteger(seq)&&seq>0;
  const candidates=(id,seq)=>{
   if(hasSeq(seq)&&stops[seq]&&(!id||String(stops[seq].stop_id)===String(id)))return [seq];
   return id?Object.entries(stops).filter(([,s])=>String(s.stop_id)===String(id)).map(([k])=>Number(k)).filter(hasSeq):[];
  };
  const pairs=[];
  for(const a of candidates(fromStop,fromSeq))for(const b of candidates(toStop,toSeq))if(b>a)pairs.push({a,b,score:(hasSeq(fromSeq)?Math.abs(a-fromSeq):0)+(hasSeq(toSeq)?Math.abs(b-toSeq):0)});
  pairs.sort((a,b)=>a.score-b.score);
  if(!pairs.length||pairs.length>1&&pairs[0].score===pairs[1].score)return {status:'unmatched',route_id:route,items:[],note};
  const {a,b}=pairs[0];
  const routeName=db.prepare('SELECT name FROM routes WHERE route_id=?').get(route)?.name;
  const items=[];for(let s=a;s<b&&items.length<80;s++){const st=stops[s];if(!st)continue;const lam=st.lambda;
   items.push({sequence:s,stop_id:String(st.stop_id),name:st.name,lambda:lam==null?null:lam,range90:lam==null?null:[seatModel.poissonQuantile(.05,lam),seatModel.poissonQuantile(.95,lam)],prob_at_least_one:lam==null?null:Math.round((1-Math.exp(-lam))*100)/100,reason:lam==null?(st.reason||'unmatched'):null,actual_boarding:routeName?actualBoarding(routeName,st.stop_id,{hour,dayType}):null,actual_day_boarding:routeName?actualBoarding(routeName,st.stop_id,{dayType}):null});}
  return {status:'ready',route_id:route,route_type:routeTypeOf(route),from_sequence:a,to_sequence:b,items,basis:'poisson_stcis2025_daily_average',note};
 }
 const crowdingModel=require('./crowding-segments.cjs');let crowdCache=null,crowdCacheAt=0;const manseStops=crowdingModel.manseStopSet(ROOT);
 function crowdingSegments(dt,band,group='all'){
  if(!crowdCache||Date.now()-crowdCacheAt>5*60000){crowdCache=crowdingModel.buildSegments({db,root:ROOT,manseStops});crowdCacheAt=Date.now();}
  const key=group+'|'+dt+'|'+band,{segments,...meta}=crowdCache,counts={};
  const items=segments.map(s=>{const c=crowdingModel.classify(s.stats[key],meta.minN);if(c.n>0)counts[c.level]=(counts[c.level]||0)+1;return {id:s.id,from:s.from,to:s.to,routes:s.routes[group]||[],counts:s.stats[key]||[0,0,0,0],...c};}).filter(s=>s.n>0);
  return {...meta,dayType:dt,band,group,levelCounts:counts,items};
 }
 const routing=require('./routing.cjs').createRouting(db);
 let actualRouteSimulation=null;
 function routeSimulation(){return actualRouteSimulation||(actualRouteSimulation=require('./route-simulation-service.cjs').createRouteSimulationService({db,root:ROOT}));}
 const improvement=require('./improvement-scenarios.cjs').createImprovementScenarios({root:ROOT,routing});
 const documentExport=require('./document-export.cjs').createDocumentExport({root:ROOT,improvement});
 const runtimeHealth=healthModule.createRuntimeHealth({root:ROOT,db,routing,documentExport,initialCodeHash:BOOT_CODE_HASH});
 const taxiRouting=require('./taxi-routing.cjs').createTaxiRouting({fetcher:options.taxiFetcher||fetch});
 // One GBIS station call returns every route's next two buses; shared by all journey searches for 30 s.
 // Every fetch is also logged to prediction_log so calibrate-live.cjs can fit the projection model.
 const gbis=require('./gbis-live.cjs');gbis.ensureLog(db);
 const fetchStation=gbis.createFetcher(fetcher),stationCache=new Map(),stationInFlight=new Map();
 async function lookupStation(station){
  const hit=stationCache.get(station);if(hit&&Date.now()-hit.at<30000)return hit.items;
  if(!stationInFlight.has(station))stationInFlight.set(station,fetchStation(station).then(items=>{const at=Date.now();stationCache.set(station,{at,items});try{gbis.logPredictions(db,station,items,at);}catch{}return items;}).finally(()=>stationInFlight.delete(station)));
  return stationInFlight.get(station);
 }
 setImmediate(()=>{try{routing.warm();}catch{}});
 // 경로 조회는 요일 비교를 위해 모든 관측일을 재생한다. 첫 조회가 ~12초 걸리므로 관측일을 하나씩 미리 불러 둔다(사이사이 요청 처리).
 if(options.dbPath===undefined)setTimeout(()=>{try{const ds=routing.options().dates||[];const pick=t=>[...ds.filter(d=>d.dayType===t)].sort((a,b)=>b.routeCount-a.routeCount||b.date.localeCompare(a.date))[0]?.date;const list=[...new Set([...['weekday','saturday','sunday'].map(pick),...ds.map(d=>d.date)].filter(Boolean))];const next=()=>{const d=list.shift();if(!d)return;try{routing.calibrationModel.load(d);}catch{}setTimeout(next,300);};next();}catch{}},1500);
 // Geocoding stays inside the transit network's extent (stops bbox + ~3km).
 // Airport routes stretch the raw stop extent to Incheon, so use the 2nd-98th percentile of stop coordinates.
 const ll=db.prepare('SELECT lon,lat FROM stops WHERE lat IS NOT NULL').all(),pct=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
 const lons=ll.map(r=>r.lon),lats=ll.map(r=>r.lat),bbox=[pct(lons,0.02)-0.03,pct(lats,0.02)-0.03,pct(lons,0.98)+0.03,pct(lats,0.98)+0.03].map(v=>v.toFixed(4)).join(','),geoCache=new Map();
 async function geocode(q){
  const vw=options.vworld||loadVworldConfig({root:ROOT});if(!vw.configured)return {status:'unavailable',error_code:'missing_vworld_key',items:[]};
  if(geoCache.has(q))return geoCache.get(q);
  const items=[],seen=new Set();let successfulRequests=0,failedRequests=0;
  // POI names predate the 2026 district split, so "만세구X" is also searched as "화성시X".
  const queries=/^만세구\s*\S/.test(q)?[q,q.replace(/^만세구\s*/,'화성시')]:[q];
  for(const query of queries){
  const order=/\d/.test(q)?[['address','road'],['address','parcel'],['place',null]]:[['place',null],['address','road'],['address','parcel']];
  for(const [type,category] of order){
   const u=new URL('https://api.vworld.kr/req/search');for(const [k,v] of Object.entries({service:'search',request:'search',version:'2.0',crs:'EPSG:4326',bbox,size:'5',page:'1',query,type,format:'json',errorformat:'json',key:vw.apiKey,domain:'http://127.0.0.1:8765'}))u.searchParams.set(k,v);if(category)u.searchParams.set('category',category);
   try{const r=await fetcher(u,{headers:{Referer:'http://127.0.0.1:8765/'},signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('geocode_upstream_http');const b=await r.json();if(!['OK','NOT_FOUND'].includes(b.response?.status))throw new Error('geocode_upstream_response');successfulRequests++;for(const it of b.response?.result?.items||[]){const lon=Number(it.point?.x),lat=Number(it.point?.y);if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;const addr=it.address||{},label=String(type==='place'?it.title:addr.road||addr.parcel||'').slice(0,80),id=type+'|'+label+'|'+(type==='place'?addr.road||addr.parcel:'');if(!label||seen.has(id))continue;seen.add(id);items.push({kind:type==='place'?'place':'address',label,sub:String(type==='place'?(addr.road||addr.parcel||it.category||''):(category==='road'?addr.parcel:'')||'').slice(0,80),lat,lon});}}catch{failedRequests++;}
  }
  }
  if(!successfulRequests)return {status:'unavailable',error_code:'geocode_upstream_unavailable',items:[]};
  const norm=s=>s.replace(/\s+/g,'');items.sort((a,b)=>(norm(b.label)===norm(q))-(norm(a.label)===norm(q)));
  const result={status:'ok',source:'VWorld 검색 API 2.0',bbox,items:items.slice(0,8)};if(!failedRequests)geoCache.set(q,result);return result;
 }
 const journeyEvidence=require('./journey-evidence.cjs').createJourneyEvidence({root:ROOT});
 let journeyReliability=null;
 const reliability=()=>journeyReliability||(journeyReliability=require('./journey-reliability-upgrade.cjs').createJourneyReliability({db,root:ROOT,now:options.journeyValidationNow||(()=>Date.now())}));
 const journeyValidation=require('./journey-validation.cjs').createJourneyValidation({file:options.journeyValidationPath||path.join(ROOT,'data/private/journey-validation.json'),now:options.journeyValidationNow||(()=>Date.now()),automaticPredict:input=>reliability().predict(input)});
 require('./buddy-llm.cjs').loadEnv(ROOT);
 const buddy=options.buddy||require('./buddy-llm.cjs').createBuddyLLM({root:ROOT,fetcher:options.agentFetcher||fetch});
 const complaints=require('./complaint-service.cjs').createComplaintService({db,root:ROOT,buddy,deskStore});if(options.dbPath===undefined&&!options.noComplaintRefresh)complaints.startAutoRefresh();
 const agent=require('./agent/index.cjs').createAgent({db,root:ROOT,mode:options.agentMode||process.env.MANSE_AGENT_MODE||'local_demo',fetcher:options.agentFetcher||fetch,config:options.agentConfig||{}});
 const listStops=(route)=>db.prepare('SELECT rs.*,s.name,s.lon,s.lat FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id=? ORDER BY stop_sequence').all(route).map(row=>({...row,current_stop_sequence:routing.currentRegistration.currentSequence(route,row.stop_sequence,row.stop_id),sequence_reference:'stored_registration'}));
 function latest(station,route,seq){return db.prepare('SELECT * FROM live_snapshots WHERE station_id=? AND route_id=? AND stop_sequence=? ORDER BY id DESC LIMIT 1').get(station,route,seq);}
 function publicLive(row){if(!row)return {status:'not_collected',items:[],source:ENDPOINT,ttl_seconds:TTL_MS/1000}; const {items_json,...rest}=row;return {...rest,last_success_collected_at:db.prepare("SELECT collected_at FROM live_snapshots WHERE station_id=? AND route_id=? AND stop_sequence=? AND status IN ('ready','no_prediction') ORDER BY id DESC LIMIT 1").get(row.station_id,row.route_id,row.stop_sequence)?.collected_at||null,items:JSON.parse(items_json||'[]'),stale:!row.expires_at||Date.parse(row.expires_at)<Date.now(),source:JSON.parse(items_json||'[]')[0]?.source||ENDPOINT,ttl_seconds:TTL_MS/1000};}
 function save(station,route,seq,status,error,items,generated,requested){const now=new Date().toISOString();if(status==='error'||status==='unavailable'){const good=db.prepare("SELECT * FROM live_snapshots WHERE station_id=? AND route_id=? AND stop_sequence=? AND status='ready' ORDER BY id DESC LIMIT 1").get(station,route,seq);if(good){items=JSON.parse(good.items_json);generated=good.generated_at;}}db.prepare('INSERT INTO live_snapshots(station_id,route_id,stop_sequence,requested_at,collected_at,generated_at,expires_at,status,error_code,items_json) VALUES(?,?,?,?,?,?,?,?,?,?)').run(station,route,seq,requested,now,generated||null,status==='ready'||status==='no_prediction'?new Date(Date.now()+TTL_MS).toISOString():null,status,error||null,JSON.stringify(items));return publicLive(latest(station,route,seq));}
 const safeNum=n=>n!==null&&n!==undefined&&n!==''&&Number.isFinite(Number(n))&&Number(n)>=0?Number(n):null;
 const safeCount=n=>{if(typeof n!=='number'&&typeof n!=='string'||typeof n==='string'&&!n.trim())return null;const v=safeNum(n);return Number.isInteger(v)?v:null;};
 const safeCrowding=n=>{const v=safeCount(n);return v>=1&&v<=4?v:null;};
 async function collect(station,route,seq){
  const previous=latest(station,route,seq);
  if(previous&&Date.now()-Date.parse(previous.requested_at)<MIN_INTERVAL_MS)return {...publicLive(previous),rate_limited:true,retry_after_seconds:Math.ceil((MIN_INTERVAL_MS-(Date.now()-Date.parse(previous.requested_at)))/1000)};
  const requested=new Date().toISOString();
  const day=requested.slice(0,10);if(db.prepare('SELECT count(*) n FROM live_snapshots WHERE requested_at>=?').get(day).n>=DAILY_LIMIT)return {status:'unavailable',error_code:'local_daily_limit',items:[]};
  const providerSeq=routing.currentRegistration.currentSequence(route,seq,station)??seq;
  const url=new URL(ENDPOINT);url.searchParams.set('format','json');url.searchParams.set('serviceKey',key);url.searchParams.set('stationId',station);url.searchParams.set('routeId',route);url.searchParams.set('staOrder',String(providerSeq));
  const publicUrl=new URL(PUBLIC_ENDPOINT);publicUrl.searchParams.set('stationId',station);
  try {
   let source=ENDPOINT,response=null;
   // The portal key path has returned 403 and connect timeouts; either falls back to the public GBIS lookup.
   if(key){try{response=await fetcher(url,{signal:AbortSignal.timeout(6000)});}catch{response=null;}}
   if(!response||response.status===401||response.status===403){source=PUBLIC_ENDPOINT;response=await fetcher(publicUrl,{signal:AbortSignal.timeout(15000)});}
   if(!response.ok)return save(station,route,seq,'error','upstream_http_'+response.status,[],null,requested);
   const text=await response.text();let body;try{body=JSON.parse(text);}catch{return save(station,route,seq,'error','upstream_non_json',[],null,requested);}
   const header=body.response?.msgHeader||body.response?.header||body.msgHeader||{};
   const code=String(header.resultCode??header.result_code??'');
   if(code==='4'||code==='04')return save(station,route,seq,'no_prediction',null,[],header.queryTime||null,requested);
   if(code!=='0'&&code!=='00')return save(station,route,seq,'error','provider_result_'+code.replace(/[^\w-]/g,'').slice(0,30),[],header.queryTime||null,requested);
   let raw=body.response?.msgBody?.busArrivalItem||body.response?.msgBody?.busArrivalList||body.msgBody?.busArrivalItem||[];if(!Array.isArray(raw))raw=[raw];
   raw=raw.map(v=>{if(!v)return v;const mapped=routing.currentRegistration.mapLive(String(v.routeId??route),Number(v.staOrder),station);return mapped?{...v,providerStaOrder:v.staOrder,staOrder:mapped.sequence}:v;});
   if(source===PUBLIC_ENDPOINT)raw=raw.filter(v=>v&&String(v.routeId)===String(route)&&Number(v.staOrder)===Number(seq));
   const items=raw.filter(v=>v&&Object.keys(v).length).map(v=>{const type=safeCount(v.routeTypeCd),seats=SEAT_PROVISION[type]||'unverified',crowd=CROWDING_PROVISION[type]||'unverified',seat=n=>seats==='provided'?safeCount(n):null,crowding=n=>crowd==='not_provided'?null:safeCrowding(n),plate=n=>typeof n==='string'&&n.trim()?n.trim():null;return {source,route_type:type,seat_provision:seats,crowding_provision:crowd,route_id:String(v.routeId??route),route_name:String(v.routeName??''),destination:String(v.routeDestName??''),station_id:String(v.stationId??station),stop_sequence:safeNum(v.staOrder)??seq,first_minutes:safeNum(v.predictTime1),second_minutes:safeNum(v.predictTime2),first_seconds:safeNum(v.predictTimeSec1),second_seconds:safeNum(v.predictTimeSec2),first_stops_away:safeNum(v.locationNo1),second_stops_away:safeNum(v.locationNo2),first_plate_no:plate(v.plateNo1),second_plate_no:plate(v.plateNo2),first_remaining_seats:seat(v.remainSeatCnt1),second_remaining_seats:seat(v.remainSeatCnt2),first_crowding:crowding(v.crowded1),second_crowding:crowding(v.crowded2)};});
   for(const item of items){item.current_stop_sequence=routing.currentRegistration.currentSequence(route,seq,station);item.sequence_reference='stored_registration';}
   return save(station,route,seq,items.length?'ready':'no_prediction',null,items,header.queryTime||null,requested);
  }catch(error){const code=String(error?.cause?.code||error?.code||'timeout').replace(/[^A-Z0-9_]/gi,'').slice(0,30);return save(station,route,seq,'error','network_'+code,[],null,requested);}
 }
 function send(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));}
 const server=http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1');
   if(url.pathname.startsWith('/api/')){
    // 공개 서버(오라클 VM 등)는 역방향 프록시 뒤에서 MANSE_PUBLIC_ORIGIN(예: https://manse.example.com)의 호스트·출처만 추가로 허용한다.
    const host=req.headers.host||'',pub=publicOrigin();if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)&&!(pub&&host===pub.host)){send(res,403,{error:'local_host_required'});return;}
    if(req.headers.origin&&req.headers.origin!=='http://'+host&&!(pub&&host===pub.host&&req.headers.origin===pub.origin)){send(res,403,{error:'same_origin_required'});return;}
    if(url.pathname==='/api/journey-reliability/status'){
      if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}
      const read=relative=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,relative),'utf8'));}catch{return null;}};
      const accepted=read('data/transit/journey_reliability_improvement_20261206/accepted-model.json');
      const improvement=accepted?.status==='accepted_after_temporal_holdout'?{modelVersion:accepted.modelVersion,candidate:accepted.candidate,dayTypes:accepted.dayTypes,evaluatedEndpoints:accepted.evaluatedEndpoints,evaluatedQueryGrid:accepted.evaluatedQueryGrid,validation:accepted.validation,observations:accepted.observationSummary,refit:accepted.refit}:null;
      send(res,200,{scope:'operation_time_only',report:read('data/transit/journey_reliability_20261206/model-report.json'),sources:read('data/transit/journey_reliability_20261206/sources.json'),improvement,passengerObservationCount:journeyValidation.list().records.filter(r=>r.outcome&&r.outcome.source!=='operation_replay').length});return;
    }
    if(url.pathname==='/api/journey-reliability/predict'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      try{let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>65536)throw Object.assign(Error('입력이 너무 큽니다.'),{status:413});chunks.push(chunk);}const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));send(res,200,reliability().predict(body));}
      catch(error){send(res,error.status||400,{error:'invalid_time_probability_input',message:String(error.message||'이동 조건을 확인해 주세요.').slice(0,200)});}return;
    }
    if(url.pathname.startsWith('/api/journey-validation')&&await journeyValidation.handle(req,res,url,send))return;
    if(url.pathname==='/api/policy-watch/confirm'){if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>1024){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{send(res,400,{error:'bad_json'});return;}if(typeof b.id!=='string'||!/^[a-z0-9-]{2,40}$/.test(b.id)){send(res,400,{error:'bad_request'});return;}try{send(res,200,policyWatch.confirm(b.id));}catch(e){send(res,e.status||500,{error:String(e.message||e).slice(0,80)});}return;}
    // 민원 처리 대안 비교용: 노선 시간대별 승차(STCIS 교통카드)와 GBIS 도착예측 오차(앱 이용 승객 대기). 파일이 없으면 null.
    if(url.pathname==='/api/desk-demand'){const id=String(url.searchParams.get('routeId')||'').slice(0,20);const read=p=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,p),'utf8'));}catch{return null;}};const hp=read('data/ridership/hourly_profile_20261204/hourly_profile.json'),rel=read('data/transit/arrival_reliability_20261204/arrival_reliability.json'),r=hp?.routes?.[id],own=rel?.routes?.[id]?.['3-7'],pool=rel?.buckets?.['3-7'],use=own||pool;send(res,200,{hourly:r?{yearMonth:r.yearMonth||'',weekday:r.weekday||null,saturday:r.saturday||null,source:'STCIS 노선 시간대별 승차(교통카드)'}:null,reliability:use?{q:use.q,n:use.n,scope:own?'route':'all_routes',bucket:'3-7',dates:rel.dates||[]}:null});return;}
    if(url.pathname==='/api/desk-store/approve'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>4096){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw Error('bad_json');}catch{send(res,400,{error:'bad_json'});return;}
      try{
        let location;
        if(b.stopId!=null&&b.stopId!==''){
          if(typeof b.stopId!=='string'||b.stopId.length>30)throw Object.assign(Error('invalid_stop'),{status:400});
          const stop=db.prepare('SELECT stop_id,name,lat,lon FROM stops WHERE stop_id=?').get(b.stopId);
          if(!stop||!Number.isFinite(stop.lat)||!Number.isFinite(stop.lon))throw Object.assign(Error('invalid_stop'),{status:400});
          location={precision:'stop',stop_id:String(stop.stop_id),label:stop.name,lat:stop.lat,lon:stop.lon,basis:'담당자가 최종 승인 시 선택한 공식 등록 정류장'};
        }
        // 클라이언트가 보낸 좌표·승인시각은 수용하지 않는다.
        const out=deskStore.approve({id:b.id,type:b.type,baseRev:b.baseRev,...(location?{location}:{})});send(res,out.conflict?409:200,out);
      }catch(e){send(res,e.status||500,{error:String(e.message||e).slice(0,80)});}return;
    }
    if(url.pathname==='/api/desk-store'){if(req.method==='GET'){send(res,200,deskStore.get());return;}if(req.method!=='PUT'){send(res,405,{error:'get_or_put'});return;}const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>deskStore.MAX_BYTES){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{send(res,400,{error:'bad_json'});return;}try{const out=deskStore.put(b);send(res,out.conflict?409:200,out);}catch(e){send(res,e.status||500,{error:String(e.message||e).slice(0,80)});}return;}
    if(url.pathname==='/api/policy-watch/decide'){if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>4096){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{send(res,400,{error:'bad_json'});return;}if(typeof b.id!=='string'||!/^[a-f0-9]{12}$/.test(b.id)||!['apply','dismiss'].includes(b.action)){send(res,400,{error:'bad_request'});return;}try{send(res,200,policyWatch.decide(b.id,b.action));}catch(e){send(res,e.status||500,{error:String(e.message||e).slice(0,80)});}return;}
    if(url.pathname==='/api/policy-watch'){if(req.method==='GET'){send(res,200,{running:policyWatch.running,watch:policyWatch.read()});return;}if(req.method!=='POST'){send(res,405,{error:'get_or_post'});return;}try{const out=await policyWatch.run('button');send(res,200,{running:false,watch:out});}catch(e){send(res,500,{error:'policy_watch_failed',detail:String(e?.message||e).slice(0,200)});}return;}
    if(url.pathname==='/api/health'){if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}send(res,200,await runtimeHealth.status());return;}
    if(url.pathname.startsWith('/api/route-simulation/')&&await routeSimulation().handle(req,res,url,send))return;
    if(url.pathname==='/api/improvement-scenarios'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      try{let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw Object.assign(Error('입력이 너무 큽니다.'),{status:413});chunks.push(chunk);}send(res,200,improvement.evaluate(JSON.parse(Buffer.concat(chunks).toString('utf8'))));}catch(error){send(res,error.status||400,{error:'invalid_improvement_input',message:error.status?error.message:'비교 조건을 확인해 주세요.'});}return;
    }
    if(url.pathname.startsWith('/api/documents/')&&await documentExport.handle(req,res,url,send))return;
    if(url.pathname==='/api/vworld/config'){
      if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}
      // VWorld's domain-bound browser SDK key is intentionally sent to this local
      // origin. Other credentials and the .env file are never exposed here.
      send(res,200,loadVworldConfig({root:ROOT}));return;
    }
    if(url.pathname==='/api/geocode'){
      if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}
      const q=(url.searchParams.get('q')||'').trim().slice(0,80);if(q.length<2){send(res,400,{error:'query_too_short'});return;}
      send(res,200,await geocode(q));return;
    }
    if(url.pathname==='/api/journey-options'){
      if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}
      send(res,200,routing.options());return;
    }
    if(url.pathname==='/api/taxi'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>16384){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      try{const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));send(res,200,await taxiRouting.estimate(input));}
      catch{send(res,400,{error:'invalid_taxi_input'});}return;
    }
    if(url.pathname==='/api/journeys'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>16384){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(res,400,{error:'invalid_json'});return;}
      try{
        if(!routing.hasDate(String(body.departureAt||'').slice(0,10))){const result=filterDetours(await routing.searchLive(body,lookupStation),{arriveBy:body.arriveBy});if(!result.journeys.length)result.nextService=routing.nextService(body);send(res,200,journeyEvidence.enrich(result,body)||result);return;}
        const result=filterDetours(routing.search(body),{arriveBy:body.arriveBy});
        if(!result.journeys.length)result.nextService=routing.nextService(body);
        // Live waits are independent evidence, never fabricated intermediate trip times.
        result.liveArrivals=(result.nearbyStops||[]).slice(0,20).flatMap(stop=>(stop.routes||[]).filter(route=>!body.routeId||route.route_id===body.routeId).slice(0,20).map(route=>({stop_id:stop.stop_id,stop_name:stop.name,route_id:route.route_id,route_name:route.name,stop_sequence:route.stop_sequence,...publicLive(latest(stop.stop_id,route.route_id,route.stop_sequence))})));
        send(res,200,journeyEvidence.enrich(result,body)||result);
      }catch(error){send(res,400,{error:'invalid_journey_input',message:String(error.message||'이동 조건을 확인해 주세요.').slice(0,160)});}return;
    }
    if(url.pathname.startsWith('/api/complaints/')&&await complaints.handle(req,res,url,send))return;
    if(url.pathname==='/api/buddy/status'){send(res,200,buddy.status());return;}
    if(url.pathname==='/api/buddy'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>32768){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(res,400,{error:'invalid_json'});return;}
      try{if(body.task==='understand')send(res,200,await buddy.understand(body));else if(body.task==='summarize')send(res,200,await buddy.summarize(body));else send(res,400,{error:'unknown_task'});}
      catch(error){send(res,503,{error:String(error.message||'model_error').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,60)});}return;
    }
    if(url.pathname==='/api/agent/status'){if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}send(res,200,agent.status());return;}
    const agentItem=url.pathname.match(/^\/api\/agent\/(runs|cases)\/([a-z0-9_-]+)$/i);
    if(agentItem){if(req.method!=='GET'){send(res,405,{error:'get_required'});return;}const value=agentItem[1]==='runs'?agent.getRun(agentItem[2]):agent.getCase(agentItem[2]);send(res,value?200:404,value||{error:'agent_record_not_found'});return;}
    if(url.pathname==='/api/agent'){
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>65536){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(res,400,{error:'invalid_json'});return;}
      try{send(res,200,await agent.handle(body));}catch(error){send(res,400,{error:String(error.message||'agent_input_error').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,80)});}return;
    }
    if(url.pathname==='/api/status'){send(res,200,{status:'ready',schema_version:db.prepare("SELECT value FROM metadata WHERE key='schema_version'").get()?.value,demand_imported_at:db.prepare("SELECT value FROM metadata WHERE key='demand_imported_at'").get()?.value,version:db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value,built_at:db.prepare("SELECT value FROM metadata WHERE key='built_at'").get()?.value,counts:Object.fromEntries(['routes','stops','route_stops','scheduled_departures','observations','observation_coverage','demand_aggregates','scenario_runs','reviews'].map(t=>[t,db.prepare('SELECT count(*) n FROM '+t).get().n])),sources:db.prepare('SELECT * FROM sources').all(),live:{configured:Boolean(key),ttl_seconds:TTL_MS/1000,minimum_interval_seconds:MIN_INTERVAL_MS/1000,local_daily_limit:DAILY_LIMIT,last:db.prepare('SELECT requested_at,collected_at,status,error_code FROM live_snapshots ORDER BY id DESC LIMIT 1').get()||null},notes:['과거 관측 이력과 실시간 도착예측을 별도로 저장합니다.','응답 없음은 미운행 확정이 아닙니다.']});return;}
    if(url.pathname==='/api/demand'){send(res,200,{items:db.prepare('SELECT * FROM demand_aggregates WHERE route_id=? ORDER BY period,stop_sequence,hour,metric LIMIT 12000').all(url.searchParams.get('routeId')||'233000378'),note:'원자료 집계 단위를 보존합니다. 노선 집계를 정류장별로 배분하지 않았습니다.'});return;}
    if(url.pathname==='/api/scenario-runs'||url.pathname==='/api/reviews'){
      const isReview=url.pathname==='/api/reviews',table=isReview?'reviews':'scenario_runs';
      if(req.method==='GET'){const limit=Math.floor(Math.min(100,Math.max(1,Number(url.searchParams.get('limit'))||50)));const rows=db.prepare('SELECT * FROM '+table+' ORDER BY id DESC LIMIT ?').all(limit).map(row=>{const out={...row,simulated:Boolean(row.simulated)};for(const key of ['items','inputs','result','settings'])if(out[key+'_json']){out[key]=JSON.parse(out[key+'_json']);delete out[key+'_json'];}return out;});send(res,200,{items:rows});return;}
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>65536){send(res,413,{error:'body_too_large'});return;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(res,400,{error:'invalid_json'});return;}
      if(body?.simulated!==true||(isReview?(!Array.isArray(body.items)||body.items.length>200):(!body.inputs||typeof body.inputs!=='object'||Array.isArray(body.inputs)||!body.result||typeof body.result!=='object'||Array.isArray(body.result)))){send(res,400,{error:'simulated_object_required'});return;}
      const created=new Date().toISOString(),version=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value||null;
      const insert=isReview?db.prepare('INSERT INTO reviews(created_at,simulated,items_json,settings_json,dataset_version) VALUES(?,?,?,?,?)').run(created,1,JSON.stringify(body.items),JSON.stringify(body.settings||{}),version):db.prepare('INSERT INTO scenario_runs(created_at,kind,simulated,inputs_json,result_json,dataset_version) VALUES(?,?,?,?,?,?)').run(created,String(body.kind||'h404_mobility').replace(/[^a-z0-9_-]/gi,'').slice(0,60),1,JSON.stringify(body.inputs),JSON.stringify(body.result),version);
      send(res,201,{id:Number(insert.lastInsertRowid),created_at:created,simulated:true,dataset_version:version});return;
    }
    if(url.pathname==='/api/routes'){const q=(url.searchParams.get('q')||'').slice(0,80);send(res,200,{items:db.prepare('SELECT r.*,count(rs.stop_sequence) stop_count FROM routes r LEFT JOIN route_stops rs USING(route_id) WHERE r.name LIKE ? OR r.route_id=? GROUP BY r.route_id ORDER BY r.name').all('%'+q+'%',q)});return;}
    const route=url.searchParams.get('routeId')||'233000378';
    if(url.pathname==='/api/stops'){send(res,200,{items:listStops(route)});return;}
    if(url.pathname==='/api/observations'){
      const date=url.searchParams.get('date')||'2026-11-24';const seq=Number(url.searchParams.get('sequence'));
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){send(res,400,{error:'invalid_service_date'});return;}
      const params=[route,date];let where='route_id=? AND service_date=?';if(Number.isInteger(seq)&&seq>0){where+=' AND stop_sequence=?';params.push(seq);}
      const total=db.prepare('SELECT count(*) n FROM observations WHERE '+where).get(...params).n;
      send(res,200,{route_id:route,service_date:date,status:total?'observed':'not_observed',total,limit:2000,items:db.prepare('SELECT * FROM observations WHERE '+where+' ORDER BY stop_sequence,coalesce(departure_seconds,arrival_seconds) LIMIT 2000').all(...params),coverage:db.prepare('SELECT * FROM observation_coverage WHERE '+where).all(...params),note:'관측 기록 없음과 실제 미운행을 구분합니다. 자정 이후 초는 86400보다 클 수 있습니다.'});return;
    }
    if(url.pathname==='/api/boarding'){
      // 경로 상세의 "탈 수 있나" 표시: 정류장별 버스 1대당 평균 승차 λ의 포아송 예측 + 노선 유형별 탑승 규칙(일반·마을=입석 가능, 광역=좌석제)
      const seq=Number(url.searchParams.get('sequence'));if(!/^\d{5,12}$/.test(route)||!Number.isInteger(seq)){send(res,400,{error:'invalid_route_sequence'});return;}
      const type=routeTypeOf(route),forecast=seatModel.boardingForecast(currentBoardTable(),{routeId:route,targetSeq:seq});
      send(res,200,{route_id:route,stop_sequence:seq,route_type:type,boarding_rule:type===13||type===30?'standing_allowed':type===11?'seated_only':'unknown',forecast,note:'λ는 2025 교통카드 정류장 일평균 승차 ÷ GBIS 관측 일평균 출발 대수입니다. 시간대 차이는 반영하지 않습니다.'});return;
    }
    if(url.pathname==='/api/boarding-path'){
      // 이용자 경로 상세: 승차 정류장부터 하차 직전 정류장까지 정류장마다 "버스 1대에 새로 타는 예상 인원"(포아송 λ, 90% 범위)
      const fromSeq=Number(url.searchParams.get('fromSequence')),toSeq=Number(url.searchParams.get('toSequence')),fromStop=url.searchParams.get('fromStopId')||'',toStop=url.searchParams.get('toStopId')||'';
      if(!/^\d{5,12}$/.test(route)){send(res,400,{error:'invalid_route'});return;}
      const hourRaw=url.searchParams.get('hour'),hour=hourRaw===null?null:Number(hourRaw),dayType=url.searchParams.get('dayType')||'all';
      if(hourRaw!==null&&(!/^\d{1,2}$/.test(hourRaw)||!Number.isInteger(hour)||hour<0||hour>23)||!['all','weekday','saturday','sunday'].includes(dayType)){send(res,400,{error:'invalid_boarding_period'});return;}
      send(res,200,boardingPath(route,{fromSeq,toSeq,fromStop,toStop,hour,dayType}));return;
    }
    if(url.pathname==='/api/crowding-segments'){
      // 기관 취약지점 지도: 정류장 사이 구간별 차내 혼잡도 관측 비율(crowding-segments.cjs). 5분마다 원자료를 다시 읽는다.
      const dt=url.searchParams.get('dayType')||'all',band=url.searchParams.get('band')||'all',group=url.searchParams.get('group')||'all';
      if(!['all','weekday','weekend'].includes(dt)||!Object.hasOwn(crowdingModel.BANDS,band)||!Object.hasOwn(crowdingModel.GROUPS,group)){send(res,400,{error:'invalid_filter'});return;}
      send(res,200,crowdingSegments(dt,band,group));return;
    }
    if(url.pathname==='/api/live'){
      const station=url.searchParams.get('stationId')||'',seq=Number(url.searchParams.get('sequence'));if(!/^\d{5,12}$/.test(station)||!/^\d{5,12}$/.test(route)||!Number.isInteger(seq)||!db.prepare('SELECT 1 FROM route_stops WHERE route_id=? AND stop_id=? AND stop_sequence=? AND boardable=1').get(route,station,seq)){send(res,400,{error:'invalid_route_stop_sequence'});return;}
      if(req.method==='GET'){send(res,200,withSeatProbability(publicLive(latest(station,route,seq)),route,seq));return;}
      if(req.method!=='POST'){send(res,405,{error:'post_required'});return;}
      const id=[station,route,seq].join(':');if(!inFlight.has(id)){const p=collect(station,route,seq).finally(()=>inFlight.delete(id));inFlight.set(id,p);}send(res,200,withSeatProbability(await inFlight.get(id),route,seq));return;
    }
    send(res,404,{error:'api_not_found'});return;
   }
   if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
   let pathname;try{pathname=decodeURIComponent(url.pathname);}catch{res.writeHead(400);res.end();return;}
   if(pathname==='/'){res.writeHead(302,{'Location':'/vulnerability_map/','Cache-Control':'no-store'});res.end();return;}if(pathname.endsWith('/'))pathname+='index.html';
   const target=path.resolve(ROOT,'.'+pathname);const relative=path.relative(ROOT,target);
   if(relative.startsWith('..')||path.isAbsolute(relative)||!['dashboard','vulnerability_map','plan'].includes(relative.split(path.sep)[0])||relative.split(path.sep).some(v=>v.startsWith('.'))||relative.startsWith('dashboard'+path.sep+'service'+path.sep)||!/\.(html|js|css|json|geojson|csv|png|jpg|svg|pdf|md|woff2?)$/i.test(target)){res.writeHead(403);res.end('Forbidden');return;}
   const ext=path.extname(target).toLowerCase(),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/geo+json','.csv':'text/csv','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.pdf':'application/pdf','.md':'text/plain'};
   const stat=fs.statSync(target);if(!stat.isFile())throw new Error('not_file');res.writeHead(200,{'Content-Type':(types[ext]||'application/octet-stream')+'; charset=utf-8','Content-Length':stat.size,'X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')res.end();else fs.createReadStream(target).pipe(res);
  }catch{if(!res.headersSent)send(res,500,{error:'local_service_error'});else res.end();}
 });
 server.on('close',()=>db.close());return {server,db,collect,publicLive,agent,geocode};
}
module.exports={createService,ENDPOINT,PUBLIC_ENDPOINT,SEAT_PROVISION,TTL_MS,MIN_INTERVAL_MS};
if(require.main===module){const port=Number(process.env.MANSE_PORT)||8765;if(process.env.MANSE_POLICY_WATCH!=='0'){const auto=()=>policyWatch.run('auto').catch(e=>console.error('policy watch',e?.message||e));setTimeout(auto,15000).unref();setInterval(auto,6*3600*1000).unref();}const {server}=createService();server.listen(port,'127.0.0.1',()=>console.log('만세구 취약지도 http://127.0.0.1:'+port+'/vulnerability_map/'));}
