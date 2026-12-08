'use strict';
const fs=require('node:fs'),path=require('node:path');

// RAPTOR over dated observations, labelled GTFS patterns and live projections.
// The response mode distinguishes observations from model-generated events.
const DATA_GAPS = [
  '전 노선의 현행 공식 편별 시간표와 공식 운행일 달력은 미확정입니다. 미확보 날짜는 관측 정규편과 운행일 가정으로 계산합니다.',
  '현재 버스별 잔여좌석·승차 가능 정원과 정류장별 실시간 대기인원은 경로 DB에 없습니다.',
  '요금은 수도권 통합환승 공개 규칙으로 계산하지만, 일반형 단독 탑승의 단일/거리비례 여부와 유형50·공항 기본요금, 개인 할인은 미확인입니다.',
  '보도 유무·실제 신호주기·야간 조명은 보행시간에 반영되지 않습니다(OSM 태그 대부분 미기재).'
];
const LIMITATIONS = [
  '관측 운행·관측 정규편·실시간 예측은 다른 근거이므로 응답의 mode와 출처를 확인하셔야 합니다. 현재 또는 미래의 운행·탑승을 보장하지 않습니다.',
  '보행은 OSM 보행망(2026-11-23)에 경사(Copernicus DSM, Tobler 보정)와 횡단 대기(신호 30초·비신호 5초 가정)를 더한 값입니다. 망에서 80~300m 떨어진 지점은 망까지 직선 접근을 더하고, 300m 안 연결점을 찾지 못하면 직선거리로 대체합니다. 망의 경로가 서로 연결되지 않은 경우에는 경로를 찾지 못한 것으로 둡니다. 보도 유무·야간 안전은 반영하지 않습니다.',
  '환승마다 최소 2분을 둡니다. 관측 누락 시 경로 없음은 실제 이동 불가를 뜻하지 않습니다.',
  '일부 관측일 비교는 요일의 일반적 차이나 민원 발생 원인의 인과 추정이 아닙니다.',
  '도달가능 정류장은 관측 경로에서 계산한 도착시간이며 배차간격 절반으로 대기시간을 대체하지 않습니다.'
];
function dayType(date) { const d = new Date(date+'T12:00:00Z').getUTCDay(); return d===6?'saturday':d===0?'sunday':'weekday'; }
function distance(a,b) {
  const r=Math.PI/180, p1=a.lat*r,p2=b.lat*r;
  const x=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((b.lon-a.lon)*r/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function number(value, fallback, min, max) { if(value===undefined||value===null) return fallback; const n=typeof value==='boolean'||String(value).trim()===''?NaN:Number(value); if(!Number.isFinite(n)||n<min||n>max) throw new Error('입력 범위를 확인해 주세요.'); return n; }
function departure(value) {
  const m=String(value||'').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\+09:00)?$/);
  if(!m||Number(m[2])>47||Number(m[3])>59||Number(m[4]||0)>59) throw new Error('출발시각은 한국시각 YYYY-MM-DDTHH:mm 형식으로 입력해 주세요.');
  const date=new Date(m[1]+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==m[1]) throw new Error('출발 날짜가 유효하지 않습니다.');
  return {serviceDate:m[1],time:m[2]+':'+m[3],seconds:Number(m[2])*3600+Number(m[3])*60+Number(m[4]||0)};
}

// Unobserved segments: straight line x DETOUR at busMps + dwell. busMps, Kalman variances, decay and layover
// are fitted by calibrate-live.cjs (GBIS predictions vs derived actual passages) into calibration.json.
const DETOUR=1.3, DWELL_SECONDS=20, LIVE_BLOCK_SECONDS=1800, PROBE_STEP=20, PROBE_COUNT=4, LAST_DEP_TOLERANCE=300;
// lateDrift: projections ran early in proportion to the horizon (validated 40-100 min), so segments
// are stretched by lateDrift x (hours ahead, capped at 2).
const DEFAULT_PARAMS={busMps:5.5,kalmanPriorVar:0.04,kalmanMeasVar:0.09,decaySeconds:1800,layoverSeconds:300,lateDrift:0};
const CALIBRATION_PATH=path.join(__dirname,'calibration.json');
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
// 관측 기반 정규편 GTFS(vulnerability_map/build_gtfs.py)와 운행일 달력(공휴일=일요일 운행).
const GTFS_DIR=path.join(__dirname,'..','..','vulnerability_map','output','gtfs_manse');
const CALENDAR_PATH=path.join(__dirname,'..','..','data','transit','stage2_20261129','service_calendar_2026_2027.json');
function readCsv(file){const [head,...lines]=fs.readFileSync(file,'utf8').replace(/^\u{FEFF}/u,'').split(/\r?\n/).filter(Boolean);const cols=head.split(',');return lines.map(l=>{const v=l.split(',');return Object.fromEntries(cols.map((c,i)=>[c,v[i]]));});}
function holidaySet(file=CALENDAR_PATH){try{return new Set(JSON.parse(fs.readFileSync(file,'utf8')).holidays.map(h=>h.date));}catch{return new Set();}}
// Direction labels follow the registered stop order. Never infer a side from a station ID or turn flag.
function stopDirections(stops, routeStops, routeById) {
  const names = new Map(stops.map(s => [String(s.stop_id), s.name])), result = new Map();
  for (const [routeId, line] of routeStops) for (let i = 0; i < line.length; i++) {
    const row = line[i]; if (!row.boardable && !row.alightable) continue;
    const id = String(row.stop_id), next = line.slice(i + 1).find(s => String(s.stop_id) !== id && names.get(String(s.stop_id)) && names.get(String(s.stop_id)) !== names.get(id));
    const entry = {routeId: String(routeId), routeName: routeById.get(routeId)?.name || String(routeId), nextStopId: next ? String(next.stop_id) : null,
      nextStopName: next ? names.get(String(next.stop_id)) : null, label: next ? names.get(String(next.stop_id)) + ' 방면' : '노선 종점', source: 'registered_stop_order'};
    if (!result.has(id)) result.set(id, []);
    if (!result.get(id).some(d => d.routeId === entry.routeId && d.nextStopId === entry.nextStopId)) result.get(id).push(entry);
  }
  return result;
}

function createRouting(db,{calibrationPath=CALIBRATION_PATH,params:override,walkNetwork,currentRegistration,endpointProfile=true}={}) {
  const walkNet=walkNetwork===false||process.env.MANSE_WALK_NETWORK==='0'?null:walkNetwork||require('./walk-network.cjs').loadWalkNetwork();
  let fareTables=null;try{fareTables=require('./fare.cjs').loadFareTables();}catch{}
  const params={...DEFAULT_PARAMS};let calibration=null;
  try{calibration=JSON.parse(fs.readFileSync(calibrationPath,'utf8'));if(calibration.samples>=30)Object.assign(params,calibration.params);}catch{}
  if(override)Object.assign(params,override);
  const stops=db.prepare('SELECT stop_id,name,lat,lon FROM stops ORDER BY name,stop_id').all().map(s=>({...s}));
  const stopById=new Map(stops.map(s=>[s.stop_id,s]));
  const routes=db.prepare('SELECT route_id,name FROM routes ORDER BY name,route_id').all().map(r=>({...r}));
  const routeById=new Map(routes.map(r=>[r.route_id,r]));
  const hasAccessTable=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='route_stop_access'").get();
  const rs=db.prepare(hasAccessTable?'SELECT rs.route_id,rs.stop_id,rs.stop_sequence,coalesce(a.boardable,rs.boardable) boardable,coalesce(a.alightable,1) alightable FROM route_stops rs LEFT JOIN route_stop_access a ON a.route_id=rs.route_id AND a.stop_sequence=rs.stop_sequence AND a.stop_id=rs.stop_id':'SELECT route_id,stop_id,stop_sequence,boardable,1 alightable FROM route_stops').all();
  const positions=new Map(rs.map(r=>[r.route_id+'|'+r.stop_sequence,r]));
  const registration=currentRegistration||require('./current-registration.cjs').createCurrentRegistration({root:path.resolve(__dirname,'../..'),rows:rs});
  const supplemental=require('./supplemental-observations.cjs').loadSupplemental({root:path.resolve(__dirname,'../..'),registration,positions});
  const endpointReference=endpointProfile?require('./weekday-endpoint-profile.cjs').loadEndpointProfile({root:path.resolve(__dirname,'../..'),registration,positions}):{status:'disabled',summary:null,tripsFor:()=>[]};
  const stopRoutes=new Map();
  const boardingStops=new Set(rs.filter(r=>r.boardable).map(r=>r.stop_id)),alightingStops=new Set(rs.filter(r=>r.alightable).map(r=>r.stop_id));
  for(const r of rs) if(r.boardable) {if(!stopRoutes.has(r.stop_id))stopRoutes.set(r.stop_id,[]);stopRoutes.get(r.stop_id).push({route_id:r.route_id,name:routeById.get(r.route_id)?.name||r.route_id,stop_sequence:r.stop_sequence});}
  const routeStops=new Map(),seqIndex=new Map();
  for(const r of [...rs].sort((a,b)=>a.stop_sequence-b.stop_sequence)){if(!routeStops.has(r.route_id))routeStops.set(r.route_id,[]);seqIndex.set(r.route_id+'|'+r.stop_sequence,routeStops.get(r.route_id).length);routeStops.get(r.route_id).push(r);}
  const directionsByStop = stopDirections(stops, routeStops, routeById);
  for (const stop of stops) stop.directions = directionsByStop.get(String(stop.stop_id)) || [];
  const dates=db.prepare('SELECT service_date date,count(*) eventCount,count(DISTINCT route_id) routeCount FROM observations GROUP BY service_date ORDER BY service_date').all().map(d=>({...d,dayType:dayType(d.date)}));
  for(const d of supplemental.dates){if(!dates.some(old=>old.date===d.date))dates.push({...d,dayType:dayType(d.date)});}dates.sort((a,b)=>a.date.localeCompare(b.date));
  const cache=new Map(),transferCache=new Map();
  function options(){ return {dates,stops,routes,defaultWalkMinutes:15,walkSpeedMps:1.2,walkSpeedOptions:[1.2,0.8],walkNetwork:walkNet?{nodes:walkNet.nodes,edges:walkNet.edges,attributes:walkNet.attributes}:null,dataGaps:DATA_GAPS,limitations:LIMITATIONS}; }
  function point(raw) {
    if(!raw||typeof raw!=='object')throw new Error('출발지와 목적지를 지정해 주세요.');
    if(raw.stopId){ const s=stopById.get(String(raw.stopId));if(!s)throw new Error('정류장 ID를 확인해 주세요.');return {...s,stopId:s.stop_id}; }
    return {lat:number(raw.lat,null,-90,90),lon:number(raw.lon,null,-180,180)};
  }
  function nearby(p,minutes,access='any',speed=1.2) {
    const permitted=id=>access==='board'?boardingStops.has(id):access==='alight'?alightingStops.has(id):boardingStops.has(id)||alightingStops.has(id);
    if(p.stopId&&(!Number.isFinite(p.lat)||!Number.isFinite(p.lon)))return permitted(p.stopId)?[{...stopById.get(p.stopId),walkMinutes:0,distanceMeters:0,routes:stopRoutes.get(p.stopId)||[]}]:[];
    if(p.lat===null||p.lon===null)throw new Error('위도와 경도를 모두 입력해 주세요.');
    // A spherical latitude bound cannot exclude any point inside the radius.
    // Apply it before allocating records or evaluating the haversine formula;
    // cold transfer discovery otherwise scans and allocates every district stop
    // for each reached stop across the dated comparisons.
    const radius=minutes*60*speed*(walkNet?.maxSpeedFactor||1),latitudeLimit=radius/6371000*180/Math.PI+1e-10;
    const cand=stops.filter(s=>permitted(s.stop_id)&&Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&Math.abs(s.lat-p.lat)<=latitudeLimit).map(s=>({...s,distanceMeters:distance(p,s)})).filter(s=>s.distanceMeters<=radius);
    // 직선거리는 보행망 거리의 하한이므로 위 후보 거르기는 안전하다.
    // Egress is stop-to-destination: use the transposed graph for directed slope costs.
    const walk=walkNet?walkNet.times(p,cand,minutes*60,speed,{reverse:access==='alight'}):new Map(cand.map((s,i)=>[i,{seconds:s.distanceMeters/speed,method:'straight_line'}]));
    return cand.flatMap((s,i)=>{const w=p.stopId===s.stop_id||s.distanceMeters<1?{seconds:0,method:'same_stop'}:walk.get(i);return w?[{...s,walkMinutes:w.seconds/60,walkMethod:w.method,routes:stopRoutes.get(s.stop_id)||[]}]:[];}).sort((a,b)=>a.walkMinutes-b.walkMinutes||a.distanceMeters-b.distanceMeters);
  }
  function load(date) {
    if(cache.has(date))return cache.get(date);
    const rows=db.prepare('SELECT route_id,stop_id,stop_sequence,vehicle_id,route_sequence,arrival_seconds,departure_seconds,source_id FROM observations WHERE service_date=? ORDER BY route_id,vehicle_id,route_sequence,stop_sequence').all(date);
    if(supplemental.status==='verified'&&supplemental.date===date)rows.push(...supplemental.rows);
    const groups=new Map();let rejectedRuns=0;
    for(const e of rows){
      if(!e.vehicle_id||!e.route_sequence)continue;
      const key=[e.route_id,e.vehicle_id,e.route_sequence].join('|');
      if(!groups.has(key))groups.set(key,new Map());
      const g=groups.get(key),position=positions.get(e.route_id+'|'+e.stop_sequence);
      if(!position||position.stop_id!==e.stop_id)continue;
      const arr=e.arrival_seconds??e.departure_seconds,dep=e.departure_seconds;
      if(!Number.isFinite(arr)||arr<0||arr>172800||(dep!==null&&(!Number.isFinite(dep)||dep<arr||dep>172800)))continue;
      const old=g.get(e.stop_sequence);
      if(old&&(old.arr!==arr||old.dep!==dep)){g.invalid=true;continue;}
      g.set(e.stop_sequence,{stopId:e.stop_id,sequence:e.stop_sequence,arr,dep,boardable:!!position.boardable,alightable:!!position.alightable,sourceId:e.source_id});
    }
    const trips=[];
    for(const [id,g] of groups){const events=[...g.values()].sort((a,b)=>a.sequence-b.sequence);if(g.invalid||events.some((e,i)=>i&&e.arr<(events[i-1].dep??events[i-1].arr))){rejectedRuns++;continue;}if(events.length>1)trips.push({id,routeId:id.split('|')[0],events});}
    const value={trips,rejectedRuns,eventCount:rows.length};cache.set(date,value);return value;
  }
  function transferEdges(id,minutes,speed=1.2) {
    const key=id+'|'+minutes+'|'+speed;if(transferCache.has(key))return transferCache.get(key);
    const p=stopById.get(id);if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return [];
    const edges=nearby(p,minutes,'any',speed).filter(s=>s.stop_id!==id);transferCache.set(key,edges);return edges;
  }
  function walkLeg(from,to,at,seconds,method) { return {type:'walk',fromStopId:from,toStopId:to,departureSeconds:at,arrivalSeconds:at+seconds,minutes:seconds/60,walkMethod:method||null}; }
  // 버스 구간 거리(km): 공식 노선 형상을 따라 잰 거리 하나로 통일한다(route-distance.cjs).
  // 경기도 BMS 정산거리 대비 중앙 오차 0.4%, 정류장 좌표 직선 연결은 평균 7% 짧아 쓰지 않는다
  // (근거: data/transit/gg_bms_20261202/distance_method_comparison.json). 형상이 없는 노선만 구간 거리 불가로 둔다.
  let routeDistance=null;try{routeDistance=require('./route-distance.cjs').loadRouteDistance({routeStops,stopById});}catch{}
  function legKm(routeId,fromSeq,toSeq){
    const i=seqIndex.get(routeId+'|'+fromSeq),j=seqIndex.get(routeId+'|'+toSeq);
    if(i===undefined||j===undefined||!routeDistance)return null;return routeDistance.legKm(routeId,i,j);
  }
  function fareFor(legs,args={}){
    if(!fareTables)return null;
    const bus=legs.filter(l=>l.type==='bus').map(l=>{const d=legKm(l.routeId,l.fromSequence,l.toSequence);return {routeId:l.routeId,distanceKm:d?d.km:null,distanceBasis:d?.basis??null,boardSeconds:l.departureSeconds,alightSeconds:l.arrivalSeconds};});
    if(bus.some(l=>l.distanceKm===null))return {status:'unknown',minKrw:null,maxKrw:null,reason:'구간 거리 계산 불가'};
    return require('./fare.cjs').journeyFare(bus,{age:args.fareAge||'adult',payment:args.farePayment||'transport_card'},fareTables);
  }
  function summarize(label,seconds) {
    const legs=label.legs,buses=legs.filter(l=>l.type==='bus');
    return {arrivalSeconds:label.at,totalMinutes:(label.at-seconds)/60,walkMinutes:legs.filter(l=>l.type==='walk').reduce((n,l)=>n+l.minutes,0),waitMinutes:buses.reduce((n,l)=>n+l.waitMinutes,0),rideMinutes:buses.reduce((n,l)=>n+l.minutes,0),transfers:Math.max(0,buses.length-1),fare:null,remainingSeats:null,waitingPeople:null,capacityStatus:'unknown',legs};
  }
  function paretoJourneys(values) {
    // Keep the earliest representative for each transfer count before applying
    // cross-count dominance. A display limit must never truncate this frontier.
    const earliest=new Map(),epsilon=1e-7;
    for(const j of values){const old=earliest.get(j.transfers);if(!old||j.arrivalSeconds<old.arrivalSeconds-epsilon||(Math.abs(j.arrivalSeconds-old.arrivalSeconds)<=epsilon&&(j.walkMinutes<old.walkMinutes||(j.walkMinutes===old.walkMinutes&&j.waitMinutes<old.waitMinutes))))earliest.set(j.transfers,j);}
    const candidates=[...earliest.values()];
    return candidates.filter(j=>!candidates.some(k=>k.transfers<j.transfers&&k.arrivalSeconds<=j.arrivalSeconds+epsilon)).sort((a,b)=>a.arrivalSeconds-b.arrivalSeconds||a.transfers-b.transfers);
  }
  function mergeReachable(primary,alternate) {
    const best=new Map(primary.map(s=>[s.stop_id,s]));
    for(const s of alternate){const old=best.get(s.stop_id);if(!old||s.arrivalSeconds<old.arrivalSeconds||(s.arrivalSeconds===old.arrivalSeconds&&s.boardings<old.boardings))best.set(s.stop_id,s);}
    return [...best.values()].sort((a,b)=>a.arrivalSeconds-b.arrivalSeconds);
  }
  function replay(date,args,excludeRoute=null) {
    const {seconds,origin,destination,walkMinutes,transferWalkMinutes,maxTransfers,routeId,walkSpeedMps:speed=1.2}=args;
    const nearbyStops=nearby(origin,walkMinutes,'board',speed),destStops=nearby(destination,walkMinutes,'alight',speed),data=typeof date==='string'?load(date):date;
    let prev=new Map(nearbyStops.map(s=>[s.stop_id,{at:seconds+s.walkMinutes*60,legs:[walkLeg(null,s.stop_id,seconds,s.walkMinutes*60,s.walkMethod)]}]));
    const best=new Map(prev),candidates=[],transferBoardingIds=new Set();
    function collect(labels){for(const s of destStops){const l=labels.get(s.stop_id);if(l)candidates.push({...l,at:l.at+s.walkMinutes*60,legs:[...l.legs,walkLeg(s.stop_id,null,l.at,s.walkMinutes*60,s.walkMethod)]});}}
    // Direct walking is an explicit geometry estimate, never evidence of bus service.
    const directMeters=origin.stopId&&destination.stopId&&origin.stopId===destination.stopId?0:Number.isFinite(origin.lat)&&Number.isFinite(destination.lat)?distance(origin,destination):Infinity;
    if(directMeters<=walkMinutes*60*speed){const w=walkNet&&Number.isFinite(origin.lat)&&Number.isFinite(destination.lat)?walkNet.times(origin,[destination],walkMinutes*60,speed).get(0):{seconds:directMeters/speed,method:'straight_line'};if(w)candidates.push({at:seconds+w.seconds,legs:[{...walkLeg(origin.stopId||null,destination.stopId||null,seconds,w.seconds),walkMethod:w.method}]});}
    collect(prev);
    for(let round=1;round<=maxTransfers+1;round++){
      const next=new Map();
      const improve=(id,label)=>{if(!next.has(id)||label.at<next.get(id).at)next.set(id,label);};
      // Scan every run in each route. Unlike a single earliest-trip scan this is
      // safe when the observed runs overtake one another or omit some stops.
      for(const trip of data.trips){
        if((routeId&&trip.routeId!==routeId)||trip.routeId===excludeRoute)continue;
        let boarded=null;const blockedUntil=!trip.live&&data.blocked?.get(trip.routeId)||null;if(blockedUntil?.get('*')===Infinity)continue;
        for(const e of trip.events){
          if(boarded&&e.alightable&&e.arr>=boarded.dep){const leg={type:'bus',routeId:trip.routeId,routeName:routeById.get(trip.routeId)?.name||trip.routeId,fromStopId:boarded.stopId,toStopId:e.stopId,fromSequence:boarded.sequence,toSequence:e.sequence,departureSeconds:boarded.dep,arrivalSeconds:e.arr,minutes:(e.arr-boarded.dep)/60,waitMinutes:(boarded.dep-boarded.label.at)/60,profile:trip.profile||null,evidence:trip.evidence|| (trip.live?(boarded.sourceId==='gbis_live'?'live_arrival_prediction':'live_vehicle_projection'):data.kind==='regular'?'observed_regular_schedule_estimate':data.kind==='pattern'?'observed_pattern_projection':'observed_vehicle_run_endpoints'),estimatedSegment:!!(boarded.estimated||e.estimated),plateNo:trip.plateNo||null,factor:trip.factor??null,lastBus:!!trip.lastBus,sourceIds:[boarded.sourceId,e.sourceId]};improve(e.stopId,{at:e.arr,legs:[...boarded.label.legs,leg]});}
          const label=prev.get(e.stopId),buffer=round>1?120:0;
          if(label&&e.boardable&&e.dep!==null&&label.at+buffer<=e.dep&&!boarded&&!(blockedUntil?.get(e.stopId)>=e.dep))boarded={...e,label};
        }
      }
      if(!next.size)break;
      const busLabels=[...next];
      for(const [id,l]of busLabels)for(const s of transferEdges(id,transferWalkMinutes,speed)){const t=s.walkMinutes*60;improve(s.stop_id,{at:l.at+t,legs:[...l.legs,walkLeg(id,s.stop_id,l.at,t,s.walkMethod)]});}
      if(round<=maxTransfers)for(const id of next.keys())transferBoardingIds.add(id);
      collect(next);
      for(const [id,l]of next)if(!best.has(id)||l.at<best.get(id).at)best.set(id,l);
      prev=next;
    }
    const unique=new Map();
    for(const l of candidates){const j=summarize(l,seconds);j.fare=fareFor(j.legs,args);const key=j.legs.filter(l=>l.type==='bus').map(l=>[l.routeId,l.fromStopId,l.toStopId,l.departureSeconds].join(':')).join('|')||'walk';if(!unique.has(key)||j.arrivalSeconds<unique.get(key).arrivalSeconds)unique.set(key,j);}
    const journeys=paretoJourneys(unique.values());
    for(const journey of journeys)for(const leg of journey.legs)if(leg.type==='bus')leg.registration=registration.describe(leg);
    const reachableStops=[...best].map(([id,l])=>({...stopById.get(id),arrivalSeconds:l.at,totalMinutes:(l.at-seconds)/60,boardings:l.legs.filter(x=>x.type==='bus').length})).sort((a,b)=>a.arrivalSeconds-b.arrivalSeconds);
    const destinationIds=new Set(destStops.map(s=>s.stop_id)),modeledAtDestination=new Set(),modeledBoardings=new Set();
    for(const t of data.coverageTrips||data.trips){
      if(t.events.some((e,i)=>i>0&&e.alightable&&destinationIds.has(e.stopId)&&t.events.slice(0,i).some(p=>p.boardable&&p.dep!==null)))modeledAtDestination.add(t.routeId);
      let downstreamAlighting=false;
      for(let i=t.events.length-1;i>=0;i--){const e=t.events[i];if(downstreamAlighting&&e.boardable&&e.dep!==null)modeledBoardings.add(t.routeId+'|'+e.stopId);if(e.alightable)downstreamAlighting=true;}
    }
    const boardingCoverage=ids=>{
      const relevant=rs.filter(r=>r.boardable&&ids.has(r.stop_id)&&seqIndex.get(r.route_id+'|'+r.stop_sequence)<routeStops.get(r.route_id).length-1),registered=new Set(relevant.map(r=>r.route_id)),modeled=new Set(relevant.filter(r=>modeledBoardings.has(r.route_id+'|'+r.stop_id)).map(r=>r.route_id));
      return {registered:registered.size,missing:[...registered].filter(id=>!modeled.has(id)).map(id=>({routeId:id,name:routeById.get(id)?.name||id}))};
    };
    const originCoverage=boardingCoverage(new Set(nearbyStops.map(s=>s.stop_id))),transferCoverage=boardingCoverage(transferBoardingIds);
    const destinationRoutes=[...new Set(rs.filter(r=>r.alightable&&destinationIds.has(r.stop_id)).map(r=>r.route_id))],missingDestinationRoutes=destinationRoutes.filter(id=>!modeledAtDestination.has(id)).map(id=>({routeId:id,name:routeById.get(id)?.name||id}));
    return {status:journeys.length?'ok':'unknown',reason:journeys.length?null:'관측자료 안에서 연결되는 경로를 확인하지 못했습니다. 실제 운행 불가를 뜻하지 않습니다.',journeys,reachableStops,nearbyStops,modelCoverage:{status:missingDestinationRoutes.length||originCoverage.missing.length||transferCoverage.missing.length?'partial':'stored_routes_covered',missingOriginRoutes:originCoverage.missing,missingTransferRoutes:transferCoverage.missing,missingDestinationRoutes,registeredOriginRoutes:originCoverage.registered,registeredTransferRoutes:transferCoverage.registered,registeredDestinationRoutes:destinationRoutes.length,travelTimeVerified:false,scope:'출발·도달한 환승 정류장·목적지 주변 저장 등록노선과 모형 승하차 지점 대조. 운행 빈도·현행 최단시간 검증 아님'},diagnostics:{observedEvents:data.eventCount,usableRuns:data.trips.length,rejectedRuns:data.rejectedRuns}};
  }
  function parseArgs(body) {
    const dep=departure(body.departureAt),origin=point(body.origin),destination=point(body.destination);
    const alternativeForRouteId=body.alternativeForRouteId==null?null:String(body.alternativeForRouteId);
    if(alternativeForRouteId!==null&&(!['string','number'].includes(typeof body.alternativeForRouteId)||!/^\d{5,12}$/.test(alternativeForRouteId)||!routeById.has(alternativeForRouteId)))throw new Error('대체 경로 기준 노선 ID를 확인해 주세요.');
    const fareAge=['adult','youth','child'].includes(body.fareAge)?body.fareAge:'adult',farePayment=body.farePayment==='cash'?'cash':'transport_card';
    if(body.walkPreference!==undefined&&!['fixed','fastest'].includes(body.walkPreference))throw new Error('보행 검색 조건을 확인해 주세요.');
    const walkPreference=body.walkPreference==='fastest'?'fastest':'fixed',requestedWalkMinutes=number(body.walkMinutes,15,0,60),walkMinutes=walkPreference==='fastest'?60:requestedWalkMinutes;
    // Four boardings are needed for valid coastal connections such as
    // Seokpo -> feeder -> 1002 -> 737. An implicit two-transfer cap silently
    // discarded them and left the long 123 detour as the only result.
    const args={...dep,origin,destination,fareAge,farePayment,walkPreference,requestedWalkMinutes,walkMinutes,walkSpeedMps:number(body.walkSpeedMps,1.2,0.5,1.6),transferWalkMinutes:number(body.transferWalkMinutes,5,0,15),maxTransfers:number(body.maxTransfers,3,0,3),routeId:body.routeId?String(body.routeId):null};
    if(!Number.isInteger(args.maxTransfers))throw new Error('환승 횟수는 정수로 입력해 주세요.');
    if(args.routeId&&!routeById.has(args.routeId))throw new Error('노선 ID를 확인해 주세요.');
    return {dep,origin,destination,args,alternativeForRouteId};
  }
  const hasDate=date=>dates.some(d=>d.date===date);
  // Ride seconds from route stop index i to i+1: observed median on the template day, else geometry.
  function segments(trips) {
    const samples=new Map();
    for(const t of trips)for(let k=1;k<t.events.length;k++){const a=t.events[k-1],b=t.events[k],i=seqIndex.get(t.routeId+'|'+a.sequence);if(seqIndex.get(t.routeId+'|'+b.sequence)!==i+1)continue;const key=t.routeId+'|'+i;if(!samples.has(key))samples.set(key,[]);samples.get(key).push(b.arr-(a.dep??a.arr));}
    const table=new Map([...samples].map(([k,v])=>[k,median(v)]));
    // routeScale: per-route correction fitted from real GBIS passages (calibrate-live.cjs).
    return (routeId,i)=>raw(routeId,i)*(params.routeScale?.[routeId]??1);
    function raw(routeId,i){const v=table.get(routeId+'|'+i);if(Number.isFinite(v)&&v>=0)return v;const list=routeStops.get(routeId),a=stopById.get(list[i]?.stop_id),b=stopById.get(list[i+1]?.stop_id);return a&&b&&Number.isFinite(a.lat)&&Number.isFinite(b.lat)?distance(a,b)*DETOUR/params.busMps+DWELL_SECONDS:120;}
  }
  const estimatedEvent=(r,t)=>({stopId:r.stop_id,sequence:r.stop_sequence,arr:t,dep:t,boardable:!!r.boardable,alightable:!!r.alightable,sourceId:null,estimated:true});
  // Observed runs usually cover only the district stretch; extend each run over its whole route.
  function extendTrip(trip,seg) {
    const list=routeStops.get(trip.routeId);if(!list)return trip;
    const at=new Map(trip.events.map(e=>[seqIndex.get(trip.routeId+'|'+e.sequence),e]));
    const known=[...at.keys()].sort((a,b)=>a-b),out=[];
    for(let i=0;i<list.length;i++){
      if(at.has(i)){out.push(at.get(i));continue;}
      if(i<known[0]){let t=at.get(known[0]).arr;for(let k=known[0]-1;k>=i;k--)t-=seg(trip.routeId,k);if(t>=0)out.push(estimatedEvent(list[i],t));continue;}
      if(i>known.at(-1)){const p=out.at(-1);out.push(estimatedEvent(list[i],(p.dep??p.arr)+seg(trip.routeId,i-1)));continue;}
      // Middle gap: scale the estimated segments to fit between the observed neighbours.
      const lo=known.filter(k=>k<i).at(-1),hi=known.find(k=>k>i),a=at.get(lo),b=at.get(hi),start=a.dep??a.arr;
      let part=0,whole=0;for(let k=lo;k<hi;k++){const s=seg(trip.routeId,k);whole+=s;if(k<i)part+=s;}
      out.push(estimatedEvent(list[i],start+(b.arr-start)*(whole?part/whole:0)));
    }
    return {...trip,events:out};
  }
  const patternCache=new Map();
  function pattern(date) {
    if(patternCache.has(date))return patternCache.get(date);
    const base=load(date),seg=segments(base.trips),value={kind:'pattern',date,seg,trips:base.trips.map(t=>extendTrip(t,seg)),rejectedRuns:base.rejectedRuns,eventCount:base.eventCount};
    patternCache.set(date,value);return value;
  }
  const holidays=holidaySet();
  const serviceDayType=date=>holidays.has(date)?'sunday':dayType(date);
  function templateDate(serviceDate) {
    const covered=new Set(db.prepare('SELECT DISTINCT service_date d FROM observation_coverage').all().map(r=>r.d));
    const eligible=dates.filter(d=>!d.supplementalOnly),usable=eligible.filter(d=>!covered.size||covered.has(d.date));
    return (usable.filter(d=>d.dayType===serviceDayType(serviceDate)).at(-1)||usable.at(-1)||eligible.at(-1))?.date;
  }
  // GTFS 정규편을 RAPTOR 운행 형식으로. 구간 소요시간 seg는 같은 요일유형 최근 관측일 패턴에서 가져와 노선 전체로 연장한다.
  let gtfsTrips=null;
  function loadGtfs(){
    if(gtfsTrips)return gtfsTrips;gtfsTrips=new Map();
    if(!fs.existsSync(path.join(GTFS_DIR,'trips.txt')))return gtfsTrips;
    const meta=new Map(readCsv(path.join(GTFS_DIR,'trips.txt')).map(t=>[t.trip_id,t])),byTrip=new Map();
    const sec=s=>{const [h,m,x]=s.split(':').map(Number);return h*3600+m*60+x;};
    for(const r of readCsv(path.join(GTFS_DIR,'stop_times.txt'))){const p=positions.get(meta.get(r.trip_id)?.route_id+'|'+r.stop_sequence);if(!p||p.stop_id!==r.stop_id)continue;if(!byTrip.has(r.trip_id))byTrip.set(r.trip_id,[]);const t=sec(r.departure_time);byTrip.get(r.trip_id).push({stopId:r.stop_id,sequence:Number(r.stop_sequence),arr:t,dep:t,boardable:!!p.boardable,alightable:!!p.alightable,sourceId:'gtfs_regular'});}
    for(const [id,events] of byTrip){const t=meta.get(id);if(events.length<2)continue;events.sort((a,b)=>a.sequence-b.sequence);if(!gtfsTrips.has(t.service_id))gtfsTrips.set(t.service_id,[]);gtfsTrips.get(t.service_id).push({id:'gtfs|'+id,routeId:t.route_id,source:t.source,events});}
    return gtfsTrips;
  }
  const regularCache=new Map();
  function regular(serviceDate){
    const dt=serviceDayType(serviceDate),sid={weekday:'WD',saturday:'SA',sunday:'SU'}[dt],tpl=templateDate(serviceDate),key=sid+'|'+tpl+'|'+serviceDate;
    if(regularCache.has(key))return regularCache.get(key);
    const list=loadGtfs().get(sid);if(!list?.length)return null;
    const base=pattern(tpl),trips=list.map(t=>extendTrip(t,base.seg)),extra=endpointReference.tripsFor(serviceDate).filter(t=>!trips.some(p=>p.routeId===t.routeId&&p.events.some(e=>e.sequence===t.events[0].sequence)&&p.events.some(e=>e.sequence===t.events[1].sequence)));
    const value={kind:'regular',date:tpl,serviceId:sid,dayType:dt,holiday:holidays.has(serviceDate),seg:base.seg,trips:[...trips,...extra],endpointProfile:extra.length?{...endpointReference.summary,appliedTrips:extra.length}:null,rejectedRuns:0,eventCount:list.length};
    regularCache.set(key,value);return value;
  }
  // live: Map stationId -> parsed GBIS items (gbis-live.cjs) | null
  // Kalman filter on a per-route travel-time factor (Shalaby & Farhan 2004 style): prior = historical
  // segment times (factor 1), measurements = GBIS predicted seconds / historical seconds over the same stops.
  function routeFactors(base,live) {
    const state=new Map();
    for(const [station,items] of live)for(const raw of items||[]){
      const item=normalizeLive(station,raw);if(!item)continue;
      const i=seqIndex.get(item.routeId+'|'+item.staOrder);if(i===undefined)continue;
      item.predSecs.forEach((p,k)=>{const away=item.stopsAway?.[k];if(!(away>0)||away>i||p<60)return;let hist=0;for(let j=i-away;j<i;j++)hist+=base.seg(item.routeId,j);if(!(hist>0))return;
        const s=state.get(item.routeId)||{x:1,P:params.kalmanPriorVar},K=s.P/(s.P+params.kalmanMeasVar);s.x+=K*(p/hist-s.x);s.P*=(1-K);state.set(item.routeId,s);});
    }
    return new Map([...state].map(([r,s])=>[r,Math.min(2,Math.max(.5,s.x))]));
  }
  function normalizeLive(station,item){const mapped=registration.mapLive(item.routeId,item.staOrder,station);if(!mapped)return null;return {...item,staOrder:mapped.sequence,providerStaOrder:item.staOrder,registrationStatus:mapped.status,stopsAway:mapped.remapped?(item.stopsAway||[]).map(()=>null):item.stopsAway};}
  // Rolling-horizon trajectory projection from route index i at time t (also used by calibrate-live.cjs).
  // Wraps past the terminal (index 0) into the vehicle's next run after a layover.
  function* trajectory(base,routeId,i,t,nowSec,f) {
    const list=routeStops.get(routeId);if(!list)return;
    for(let n=1;n<list.length;n++){const j=(i+n)%list.length,ahead=t-nowSec;t+=j===0?params.layoverSeconds:base.seg(routeId,j-1)*(1+(f-1)*Math.exp(-ahead/params.decaySeconds))*(1+params.lateDrift*Math.min(ahead/3600,2));yield {j,n,t,stop:list[j],nextRun:i+n>=list.length};}
  }
  function liveData(base,live,nowSec) {
    const factors=routeFactors(base,live),best=new Map(),blocked=new Map(),lastDep=new Map(),ended=new Set();
    const block=(route,stop,until)=>{if(!blocked.has(route))blocked.set(route,new Map());const b=blocked.get(route);b.set(stop,Math.max(b.get(stop)||0,until));};
    for(const [stationId,items] of live)for(const raw of items||[]){
      if(raw.lastSeconds!=null)lastDep.set(raw.routeId,raw.lastSeconds);
      if(raw.ended){ended.add(raw.routeId);continue;}
      const item=normalizeLive(stationId,raw);if(!item)continue;
      const list=routeStops.get(item.routeId),i=seqIndex.get(item.routeId+'|'+item.staOrder);
      if(!list||i===undefined||list[i].stop_id!==stationId)continue;
      // No bus predicted here: the pattern is not trusted for the near term.
      if(!item.predSecs.length){block(item.routeId,stationId,nowSec+LIVE_BLOCK_SECONDS);continue;}
      // Same vehicle seen from several stations: keep the furthest GBIS prediction (least projection).
      item.predSecs.forEach((p,k)=>{const plate=item.plateNos[k],key=plate?item.routeId+'|'+plate:'anon|'+stationId+'|'+item.routeId+'|'+k,old=best.get(key);if(!old||p>old.p)best.set(key,{p,i,list,item,plate,lastBus:!!item.endBus?.[k]});});
    }
    // 막차: drop pattern runs leaving the terminal after GBIS lastTime; a route with drvEnd=Y has no more service.
    const trips=base.trips.filter(t=>!ended.has(t.routeId)&&!(lastDep.has(t.routeId)&&t.events[0].sequence===routeStops.get(t.routeId)?.[0]?.stop_sequence&&t.events[0].dep>lastDep.get(t.routeId)+LAST_DEP_TOLERANCE));
    const lastBusRoutes=new Set();
    for(const [key,{p,i,list,item,plate,lastBus}] of best){
      const f=factors.get(item.routeId)??1,last=lastDep.get(item.routeId);
      const events=[{...estimatedEvent(list[i],nowSec+p),estimated:false,sourceId:'gbis_live'}];
      for(const s of trajectory(base,item.routeId,i,nowSec+p,nowSec,f)){
        // A last bus, or a next run that would leave the terminal after lastTime, ends at the terminal.
        if(s.j===0&&(lastBus||(last!=null&&s.t>last+LAST_DEP_TOLERANCE)))break;
        events.push({...estimatedEvent(s.stop,s.t),nextRun:s.nextRun});
      }
      trips.push({id:'live|'+key,routeId:item.routeId,live:true,plateNo:plate||null,factor:f,lastBus,events});
      if(lastBus)lastBusRoutes.add(item.routeId);
      // The pattern is replaced at every stop up to the last live vehicle's projected time (after a 막차: for good).
      for(const e of events)block(item.routeId,e.stopId,lastBus?Infinity:e.dep);
    }
    for(const r of ended)block(r,'*',Infinity);
    return {...base,trips,coverageTrips:[...base.trips,...trips],blocked,factors,ended:[...ended],lastBusRoutes:[...lastBusRoutes]};
  }
  // Upstream stations of a boarding stop: GBIS lists ~2 buses per station, so probing every
  // PROBE_STEP stops back along the route reveals the vehicles that reach the stop later.
  function probeStations(routeId,sequence) {
    const list=routeStops.get(routeId),i=seqIndex.get(routeId+'|'+sequence);if(!list||i===undefined)return [];
    const out=[];for(let k=0;k<=Math.min(PROBE_COUNT,Math.floor((list.length-1)/PROBE_STEP));k++)out.push(list[((i-k*PROBE_STEP)%list.length+list.length)%list.length].stop_id);return out;
  }
  async function searchLive(body,lookupStation,now=Date.now()) {
    const {dep,origin,destination,args,alternativeForRouteId}=parseArgs(body);
    const kst=new Date(now+9*3600000),today=kst.toISOString().slice(0,10),nowSec=kst.getUTCHours()*3600+kst.getUTCMinutes()*60+kst.getUTCSeconds();
    const isNow=dep.serviceDate===today&&Math.abs(dep.seconds-nowSec)<=900,tpl=templateDate(dep.serviceDate),reg=regular(dep.serviceDate),base=reg||pattern(tpl),live=new Map();
    const fetchStops=ids=>Promise.all([...new Set(ids)].filter(id=>!live.has(id)).slice(0,24).map(async id=>{try{live.set(id,await lookupStation(id));}catch{live.set(id,null);}}));
    if(isNow)await fetchStops(nearby(origin,args.walkMinutes,'board',args.walkSpeedMps).slice(0,10).map(s=>s.stop_id));
    let result,lastData=null;
    // Re-run RAPTOR until every boarding on the returned journeys is covered by live vehicles.
    for(let pass=0;pass<6;pass++){
      lastData=isNow?liveData(base,live,nowSec):null;result=replay(lastData||base,args);
      if(args.routeId){
        const selectedStatus=result.status,alternate=replay(lastData||base,{...args,routeId:null});
        const keys=new Set(result.journeys.map(j=>JSON.stringify(j.legs)));
        result.journeys.push(...alternate.journeys.filter(j=>!keys.has(JSON.stringify(j.legs))).map(j=>({...j,alternative:true})));
        result.reachableStops=mergeReachable(result.reachableStops,alternate.reachableStops);result.selectedRouteStatus=selectedStatus;
        if(result.journeys.length){result.status='ok';result.reason=null;}
      }
      // Keep the original frontier, then explicitly compare paths avoiding the reported route.
      // Run inside the live loop so alternatives receive the same boarding-stop probes and snapshot.
      if(alternativeForRouteId){
        const alternate=replay(lastData||base,{...args,routeId:null},alternativeForRouteId);
        const keys=new Set(result.journeys.map(j=>JSON.stringify(j.legs)));
        for(const journey of alternate.journeys){const key=JSON.stringify(journey.legs);if(!keys.has(key)){keys.add(key);result.journeys.push({...journey,alternative:true});}}
        result.reachableStops=mergeReachable(result.reachableStops,alternate.reachableStops);
        if(result.journeys.length){result.status='ok';result.reason=null;}
      }
      if(!isNow)break;
      const legs=result.journeys.flatMap(j=>j.legs.filter(l=>l.type==='bus'&&!String(l.evidence).startsWith('live')));
      const need=legs.flatMap(l=>probeStations(l.routeId,l.fromSequence)).filter(id=>!live.has(id));
      if(!need.length)break;await fetchStops(need);
    }
    if(args.walkPreference==='fastest')result.journeys.sort((a,b)=>a.totalMinutes-b.totalMinutes||a.transfers-b.transfers||a.walkMinutes-b.walkMinutes);
    const reachabilityMinutes=number(body.reachabilityMinutes,15,1,120);
    // A long detour can be caused by the requested access/egress walking cap.
    // Compare one explicitly different constraint on the same data snapshot;
    // never merge it into the constraint-respecting primary frontier.
    let relaxationAlternative=null;
    const fastest=Math.min(...result.journeys.map(j=>j.totalMinutes));
    if(args.walkPreference==='fixed'&&Number.isFinite(fastest)&&fastest>120&&args.walkMinutes<40){
      const relaxed=replay(lastData||base,{...args,walkMinutes:40});
      const faster=relaxed.journeys.filter(j=>j.totalMinutes<fastest-1);
      if(faster.length)relaxationAlternative={status:'estimate',label:'보행 한도 40분으로 넓힌 별도 대안',requestedWalkMinutes:args.walkMinutes,walkMinutes:40,maxTransfers:args.maxTransfers,departureAt:body.departureAt,sourceMode:isNow?'live_prediction_plus_unqueried_pattern_estimate':reg?'regular_pattern':'pattern_estimate',liveCoverage:isNow?'additional_stops_not_fully_queried':'not_live',journeys:faster,modelCoverage:relaxed.modelCoverage,assumptions:{walkSpeedMps:args.walkSpeedMps,walkMinutes:40,transferWalkMinutes:args.transferWalkMinutes,maxTransfers:args.maxTransfers},scope:'선택한 보행 한도를 초과하는 대안입니다. 같은 자료로 비교했으며, 추가 정류장의 실시간 도착은 별도로 조회하지 않았습니다. 보행 한도를 변경해 다시 조회해야 합니다.'};
    }
    let referenceObservation=null;if(supplemental.status==='verified'&&supplemental.date!==dep.serviceDate&&args.seconds<86400&&result.modelCoverage?.missingDestinationRoutes?.length){const observed=replay(supplemental.date,{...args,routeId:null});if(observed.journeys.length)referenceObservation={sourceDate:supplemental.date,departureAt:supplemental.date+'T'+dep.time,journey:observed.journeys[0],scope:'다른 날짜의 일부 구간 관측 대조 사례 / 현재 운행 아님',sourcePath:supplemental.sourcePath,sourceSha256:supplemental.sha256};}
    return {...result,relaxationAlternative,endpointProfile:reg?.endpointProfile||null,referenceObservation,reachabilityScope:'all_routes',comparisonRouteId:args.routeId,isochroneStops:result.reachableStops.filter(s=>s.totalMinutes<=reachabilityMinutes),reachabilityMinutes,serviceDate:dep.serviceDate,time:dep.time,mode:isNow?'live_prediction':reg?'regular_pattern':'pattern_estimate',templateDate:tpl,serviceDayType:serviceDayType(dep.serviceDate),holiday:holidays.has(dep.serviceDate),endedRoutes:(lastData?.ended||[]).map(id=>routeById.get(id)?.name||id),lastBusRoutes:(lastData?.lastBusRoutes||[]).map(id=>routeById.get(id)?.name||id),liveStations:[...live].map(([id,items])=>({stop_id:id,status:items?'ready':'error',routeCount:items?.length||0})),comparison:{status:'unknown',baselineDate:null,days:[],differences:[]},dataGaps:DATA_GAPS,limitations:[(isNow?'실시간 모드: 운행 중 차량은 GBIS 도착예측 위치에서 궤적을 투영(칼만 보정 구간시간)하고, 아직 출발하지 않은 차량은 ':'')+(reg?'관측 정규편(관측일의 70% 이상 반복된 출발, 불규칙·고빈도 노선은 대표일 출발) GTFS로 추정합니다. 구간 시간은 '+tpl+' 관측 기준이며 임시 시간표·우회는 반영하지 않습니다.':tpl+' 관측 운행패턴으로 추정합니다.'),...LIMITATIONS.slice(1)],assumptions:{walkPreference:args.walkPreference,requestedWalkMinutes:args.requestedWalkMinutes,effectiveWalkMinutes:args.walkMinutes,walkLimitScope:'origin_and_destination_each',objective:'total_time_including_walk_wait_ride',walkSpeedMps:args.walkSpeedMps,walkModel:walkNet?'osm_network_slope_crossing':'straight_line',walkMinutes:args.walkMinutes,transferWalkMinutes:args.transferWalkMinutes,transferBufferMinutes:2,maxTransfers:args.maxTransfers,routeId:args.routeId,...params,detourFactor:DETOUR,calibration:calibration?{samples:calibration.samples,mae:calibration.mae,fittedAt:calibration.fittedAt}:null},provenance:{kind:(isNow?'live_prediction_plus_':'')+(reg?'observed_regular_trips':'observed_pattern'),dates:[tpl],gtfs:reg?{serviceId:reg.serviceId,trips:reg.eventCount,feed:'vulnerability_map/output/gtfs_manse.zip'}:null,scheduledDeparturesUsed:false,livePredictionsUsed:isNow}};
  }
  function search(body={}) {
    const {dep,origin,destination,args}=parseArgs(body);
    const hasDate=dates.some(d=>d.date===dep.serviceDate);
    let result=hasDate?replay(dep.serviceDate,args):{status:'unknown',reason:'선택한 날짜의 정류장별 예정·관측 운행자료가 없어 현재 경로와 대기시간을 확정할 수 없습니다.',journeys:[],reachableStops:[],nearbyStops:nearby(origin,args.walkMinutes,'board',args.walkSpeedMps)};
    const selectedResult={status:result.status,reason:result.reason,journeys:[...result.journeys]};
    result.observationCoverage=dates.find(d=>d.date===dep.serviceDate)?.supplementalOnly?{scope:'partial_endpoint_observations',date:dep.serviceDate,sourcePath:supplemental.sourcePath,sourceSha256:supplemental.sha256,records:supplemental.rows.length,routeCount:supplemental.dates[0]?.routeCount}:null;
    if(hasDate){const first=result.journeys.find(j=>j.legs.some(l=>l.type==='bus'))?.legs.find(l=>l.type==='bus')?.routeId;const alternate=replay(dep.serviceDate,{...args,routeId:null},args.routeId?null:first);const keys=new Set(result.journeys.map(j=>JSON.stringify(j.legs)));result.journeys.push(...alternate.journeys.filter(j=>!keys.has(JSON.stringify(j.legs))).map(j=>({...j,alternative:true})));result.reachableStops=mergeReachable(result.reachableStops,alternate.reachableStops);}
    if(hasDate&&result.journeys.length){result.status='ok';result.reason=null;}
    result.selectedRouteStatus=args.routeId?selectedResult.status:null;
    if(args.walkPreference==='fastest')result.journeys.sort((a,b)=>a.totalMinutes-b.totalMinutes||a.transfers-b.transfers||a.walkMinutes-b.walkMinutes);
    // Compare only dates observed across the network; a date holding one route's extra capture
    // (e.g. H404-only days) is used only when that route is the one being compared.
    // Network-observed = the date has full-district query coverage (weekend route drops stay visible).
    const covered=new Set(db.prepare('SELECT DISTINCT service_date d FROM observation_coverage').all().map(r=>r.d)),onRoute=db.prepare('SELECT 1 FROM observations WHERE route_id=? AND service_date=? LIMIT 1');
    const comparable=d=>!covered.size||covered.has(d.date)||(!!args.routeId&&!!onRoute.get(args.routeId,d.date));
    const days=dates.filter(comparable).map(d=>{const r=d.date===dep.serviceDate?selectedResult:replay(d.date,args);const j=r.journeys[0];return {dayType:d.dayType,serviceDate:d.date,observedRouteCount:d.routeCount,status:r.status,totalMinutes:j?.totalMinutes??null,waitMinutes:j?.waitMinutes??null,walkMinutes:j?.walkMinutes??null,transfers:j?.transfers??null,fare:null,reason:r.reason};});
    const weekdays=days.filter(d=>d.dayType==='weekday'&&d.status==='ok');
    const weekday=weekdays.find(d=>d.serviceDate===dep.serviceDate)||weekdays.filter(d=>d.serviceDate<=dep.serviceDate).at(-1)||weekdays.at(-1);
    const differences=days.filter(d=>d.dayType!=='weekday').map(d=>({dayType:d.dayType,serviceDate:d.serviceDate,baselineDate:weekday?.serviceDate??null,totalMinutesDelta:weekday&&d.totalMinutes!==null?d.totalMinutes-weekday.totalMinutes:null,waitMinutesDelta:weekday&&d.waitMinutes!==null?d.waitMinutes-weekday.waitMinutes:null}));
    const reachabilityMinutes=number(body.reachabilityMinutes,15,1,120);
    return {...result,reachabilityScope:'all_routes',comparisonRouteId:args.routeId,isochroneStops:result.reachableStops.filter(s=>s.totalMinutes<=reachabilityMinutes),reachabilityMinutes,serviceDate:dep.serviceDate,time:dep.time,mode:hasDate?'historical_observation_replay':'current_service_unknown',comparison:{status:weekday&&differences.some(d=>d.totalMinutesDelta!==null)?'historical_comparison':'unknown',baselineDate:weekday?.serviceDate??null,baselinePolicy:'선택 평일 우선, 없으면 선택일 이전 최신 유효 평일, 없으면 보유 최신 유효 평일',metric:'동일 OD·출발시각의 총소요시간·대기시간 차이(분)',days,differences},dataGaps:DATA_GAPS,limitations:LIMITATIONS,assumptions:{walkPreference:args.walkPreference,requestedWalkMinutes:args.requestedWalkMinutes,effectiveWalkMinutes:args.walkMinutes,walkLimitScope:'origin_and_destination_each',objective:'total_time_including_walk_wait_ride',walkSpeedMps:args.walkSpeedMps,walkModel:walkNet?'osm_network_slope_crossing':'straight_line',walkMinutes:args.walkMinutes,transferWalkMinutes:args.transferWalkMinutes,transferBufferMinutes:2,maxTransfers:args.maxTransfers,routeId:args.routeId},provenance:{kind:'observed',dates:dates.map(d=>d.date),scheduledDeparturesUsed:false,livePredictionsUsed:false}};
  }
  // One-to-all earliest arrival on the regular-trip timetable (no live data), for cumulative accessibility.
  // One-to-all earliest arrival on the regular-trip timetable (no live data), for cumulative accessibility.
  // Same rounds/boarding rules as replay() but labels hold only the arrival time (no legs), and trips
  // departing after maxMinutes are skipped. Checked against replay() in verify-accessibility.cjs.
  const tplMemo=new Map();
  function reachableFrom(body={},{maxMinutes=Infinity,lean=true}={}) {
    const {dep,origin,args}=parseArgs({...body,destination:body.destination||body.origin});
    // templateDate()/regular() scan observation_coverage (~0.2 s each); batch callers hit the same few dates.
    if(!tplMemo.has(dep.serviceDate)){const tpl=templateDate(dep.serviceDate),reg=regular(dep.serviceDate);tplMemo.set(dep.serviceDate,{tpl,reg,base:reg||(tpl?pattern(tpl):null)});}
    const {tpl,reg,base}=tplMemo.get(dep.serviceDate);
    const meta={serviceDate:dep.serviceDate,time:dep.time,seconds:dep.seconds,mode:reg?'regular_pattern':'pattern_estimate',templateDate:tpl,serviceDayType:serviceDayType(dep.serviceDate),holiday:holidays.has(dep.serviceDate)};
    if(!base)return {status:'unknown',reachableStops:[],nearbyStops:[],...meta,mode:'current_service_unknown'};
    if(!lean){const r=replay(base,args);return {status:'ok',reachableStops:r.reachableStops,nearbyStops:r.nearbyStops,...meta};}
    const {seconds,walkMinutes,transferWalkMinutes,maxTransfers,walkSpeedMps:speed=1.2}=args,limit=seconds+maxMinutes*60;
    const nearbyStops=nearby(origin,walkMinutes,'board',speed);
    let prev=new Map(nearbyStops.map(s=>[s.stop_id,{at:seconds+s.walkMinutes*60,b:0}]));
    const best=new Map(prev);
    for(let round=1;round<=maxTransfers+1;round++){
      const next=new Map(),improve=(id,at,bd)=>{const o=next.get(id);if(!o||at<o.at)next.set(id,{at,b:bd});};
      for(const trip of base.trips){
        let boarded=null;const blockedUntil=!trip.live&&base.blocked?.get(trip.routeId)||null;if(blockedUntil?.get('*')===Infinity)continue;
        for(const e of trip.events){
          if(boarded&&e.alightable&&e.arr>=boarded.dep&&e.arr<=limit)improve(e.stopId,e.arr,boarded.b+1);
          if(boarded)continue;
          const label=prev.get(e.stopId),buffer=round>1?120:0;
          if(label&&e.boardable&&e.dep!==null&&e.dep<=limit&&label.at+buffer<=e.dep&&!(blockedUntil?.get(e.stopId)>=e.dep))boarded={dep:e.dep,b:label.b};
        }
      }
      if(!next.size)break;
      for(const [id,l] of [...next])for(const s of transferEdges(id,transferWalkMinutes,speed))improve(s.stop_id,l.at+s.walkMinutes*60,l.b);
      for(const [id,l]of next)if(!best.has(id)||l.at<best.get(id).at)best.set(id,l);
      prev=next;
    }
    const reachableStops=[...best].map(([id,l])=>({...stopById.get(id),arrivalSeconds:l.at,totalMinutes:(l.at-seconds)/60,boardings:l.b})).sort((a,b)=>a.arrivalSeconds-b.arrivalSeconds);
    return {status:'ok',reachableStops,nearbyStops,...meta};
  }
  function nextService(body){
    const {dep,args}=parseArgs(body);
    for(let offset=1;offset<=2;offset++){
      const date=new Date(Date.parse(dep.serviceDate+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10);
      const data=regular(date)||pattern(templateDate(date));if(!data)continue;
      const nextArgs={...args,routeId:null,serviceDate:date,seconds:0};
      const first=replay(data,nextArgs).journeys.find(j=>j.legs.some(l=>l.type==='bus'));if(!first)continue;
      const bus=first.legs.find(l=>l.type==='bus'),leading=first.legs.slice(0,first.legs.indexOf(bus)).reduce((n,l)=>n+(l.type==='walk'?l.minutes*60:0),0);
      const seconds=Math.max(0,Math.floor((bus.departureSeconds-leading)/60)*60),found=replay(data,{...nextArgs,seconds}).journeys;
      if(!found.length)continue;
      const time=String(Math.floor(seconds/3600)).padStart(2,'0')+':'+String(Math.floor(seconds%3600/60)).padStart(2,'0');
      return {departureAt:date+'T'+time,requestedDepartureAt:body.departureAt,mode:'regular_pattern',status:'estimate',journeys:found.slice(0,2),walkMinutes:args.walkMinutes,label:'다음 운행일 정규편 추정'};
    }
    return null;
  }
  // Build today's template pattern ahead of the first request (~6 s cold).
  function warm(now=Date.now()){const d=new Date(now+9*3600000).toISOString().slice(0,10),tpl=templateDate(d);if(tpl){pattern(tpl);regular(d);}return tpl;}
  return {options,search,searchLive,nextService,reachableFrom,hasDate,warm,params,endpointProfileStatus:{status:endpointReference.status,reason:endpointReference.reason,...endpointReference.summary},currentRegistration:registration,supplementalDates:supplemental.dates,supplementalStatus:{status:supplemental.status,reason:supplemental.reason,sourcePath:supplemental.sourcePath,sha256:supplemental.sha256,sourceCount:supplemental.sourceCount},_nearby:nearby,walkNetwork:()=>walkNet,calibrationModel:{pattern,regular,serviceDayType,templateDate,routeStops,seqIndex,routeFactors,trajectory,load,dates,dropCaches:()=>{patternCache.clear();cache.clear();}}};
}
module.exports={createRouting,dayType,distance,departure,stopDirections,DATA_GAPS,LIMITATIONS};
