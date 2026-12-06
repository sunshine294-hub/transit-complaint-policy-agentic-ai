'use strict';
// 누적 기회 접근성: 인구 격자 중심에서 정한 출발시각에 30·60분 안에 닿는 시설 수(범주별, 가중치 없음).
// 경로: 관측 정규편 시간표(routing.cjs reachableFrom, 실시간 미사용) + OSM 보행망(경사·횡단 대기).
// 실행: node dashboard/service/build-accessibility.cjs [--shards 4]  -> vulnerability_map/output/accessibility.json/.js
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const facilityHours=require('./facility-hours.cjs');
const {HOURS_INPUT_PATHS}=facilityHours;
const ROOT=path.join(__dirname,'..','..'),OUT=path.join(ROOT,'vulnerability_map','output');
const SCENARIOS=[
  {id:'wd08',label:'평일 08:00',departureAt:'2026-12-02T08:00:00+09:00',speed:1.2},
  {id:'wd14',label:'평일 14:00',departureAt:'2026-12-02T14:00:00+09:00',speed:1.2},
  {id:'su14',label:'일요일 14:00',departureAt:'2026-12-06T14:00:00+09:00',speed:1.2},
  {id:'wd14s',label:'평일 14:00 · 보행 0.8m/s',departureAt:'2026-12-02T14:00:00+09:00',speed:0.8},
];
const CATEGORIES=[
  {id:'hospital',label:'의료기관 전체',test:f=>f.category==='hospital'},
  {id:'hospital_major',label:'종합·대학병원·보건기관',test:f=>f.category==='hospital'&&['종합병원','대학병원','보건기관'].includes(f.hospitalGroup)},
  {id:'public_service',label:'공공행정(행정복지센터 등)',test:f=>f.category==='public_service'},
  {id:'welfare',label:'복지시설',test:f=>f.category==='welfare'},
  {id:'market',label:'전통시장',test:f=>f.category==='market'},
  {id:'library',label:'도서관',test:f=>f.category==='library'},
  // 도착 시각에 진료 중인 의료기관만 센다(국립중앙의료원 요일별 진료시간, data/destinations/nemc_hours_20261202). 진료시간 미확인 기관은 넣지 않는다.
  {id:'hospital_open',label:'진료 중 의료기관(도착 시각 기준)',test:f=>f.category==='hospital'&&!!f.hours,openOnly:true},
  {id:'public_service_open',label:'업무 중 확인 공공행정(확인시설만)',test:f=>f.category==='public_service'&&f.hoursRecord?.status==='verified_schedule',openOnly:true},
  {id:'library_open',label:'이용시간 내 확인 도서관(확인시설만)',test:f=>f.category==='library'&&f.hoursRecord?.status==='verified_schedule',openOnly:true},
];
const BUDGETS=[30,60],DIRECT_WALK_MAX=30,ACCESS_WALK=15,OFFSETS_MIN=[-20,0,20];
const shift=(iso,min)=>{const d=new Date(Date.parse(iso)+min*60000+9*3600000).toISOString();return d.slice(0,19)+'+09:00';};
const median=v=>{const s=v.filter(x=>x!=null).sort((a,b)=>a-b);return s.length*2>v.length?s[Math.floor((s.length-1)/2)]:null;};
function origins(){
  const cells=JSON.parse(fs.readFileSync(path.join(OUT,'cells.geojson'),'utf8')).features;
  return cells.map(f=>f.properties).filter(p=>p.population>0&&Number.isFinite(p.centre_lat)).map(p=>({id:p.grid_id,town:p.town,population:p.population,lat:p.centre_lat,lon:p.centre_lon}));
}
function loadHours(){return facilityHours.loadHours();}
function facilities(){
  const all=JSON.parse(fs.readFileSync(path.join(OUT,'facilities.json'),'utf8')).facilities,hours=loadHours();
  return all.map(f=>({...f,hours:hours[f.id]?.days||null,hoursRecord:hours[f.id]||null})).map(f=>({id:f.id,name:f.name,category:f.category,lat:f.lat,lon:f.lon,hours:f.hours,hoursRecord:f.hoursRecord,cats:CATEGORIES.map((c,i)=>c.test(f)?i:-1).filter(i=>i>=0)})).filter(f=>f.cats.length&&Number.isFinite(f.lat)&&Number.isFinite(f.lon));
}
// iso: 'YYYY-MM-DDTHH:MM:SS+09:00' 현지 시각. 요일 1=월…7=일, 분 단위 시각
function localClock(iso){const [d,t]=iso.split('T'),[y,m,dd]=d.split('-').map(Number),wd=new Date(Date.UTC(y,m-1,dd)).getUTCDay();return {dow:wd===0?7:wd,minutes:Number(t.slice(0,2))*60+Number(t.slice(3,5))};}
// 도착 시각(출발 분 + 이동 분)에 진료 중인지. 자정 넘김은 다음 요일로 본다. 공휴일 운행일은 8(공휴일) 시간을 쓴다.
function openAt(hours,clock,travelMin,holiday=false){if(!hours||!Number.isFinite(travelMin))return false;let t=clock.minutes+travelMin,dow=clock.dow;while(t>=1440){t-=1440;dow=dow%7+1;}const span=hours[holiday?8:dow];return !!span&&t>=span[0]&&t<span[1];}
function createPointEvaluator(r,fac,scenarios=SCENARIOS){
  const walk=r.walkNetwork(),egress={},directCache=new Map();
  if(!walk||walk.attributes!==true||typeof walk.times!=='function')throw new Error('Accessibility inputs unavailable: walking network with aligned slope/crossing attributes is required');
  const calendar=facilityHours.holidayCalendar();
  const stats={egressCandidates:{},directCandidates:{},originAccessCandidates:{}};
  const count=(group,method)=>{const key=method||'unknown';group[key]=(group[key]||0)+1;};
  for(const sp of new Set(scenarios.map(s=>s.speed)))egress[sp]=fac.map(f=>r._nearby(f,ACCESS_WALK,'alight',sp).map(s=>{count(stats.egressCandidates,s.walkMethod);return [s.stop_id,s.walkMinutes];}));
  const evaluate=(p,sc,off)=>{
    const key=[p.lat,p.lon,sc.speed].join('|');
    if(!directCache.has(key)){if(directCache.size>16)directCache.clear();const d=walk.times(p,fac,DIRECT_WALK_MAX*60,sc.speed);for(const v of d.values())count(stats.directCandidates,v.method);directCache.set(key,d);}
    const direct=directCache.get(key);
    const res=r.reachableFrom({origin:{lat:p.lat,lon:p.lon},departureAt:shift(sc.departureAt,off),walkSpeedMps:sc.speed,walkMinutes:ACCESS_WALK,maxTransfers:2},{maxMinutes:60});
    if(res?.status!=='ok'||res.mode!=='regular_pattern'||!Array.isArray(res.reachableStops)||!Array.isArray(res.nearbyStops))throw new Error('Accessibility service inputs unavailable: '+String(res?.status)+'/'+String(res?.mode)+' at '+sc.id+' offset '+off+'; not a zero-facility observation');
    for(const s of res.nearbyStops)count(stats.originAccessCandidates,s.walkMethod);
    const arr=new Map(res.reachableStops.filter(s=>s.totalMinutes<=60).map(s=>[s.stop_id,s.totalMinutes]));
    const best=fac.map((f,i)=>{let m=direct.get(i)?direct.get(i).seconds/60:Infinity;for(const [sid,w]of egress[sc.speed][i]){const a=arr.get(sid);if(a!==undefined&&a+w<m)m=a+w;}return m;});
    const departure=shift(sc.departureAt,off),clock={...localClock(departure),date:departure.slice(0,10)};
    const ok=(ci,i)=>!CATEGORIES[ci].openOnly||(fac[i].hoursRecord?facilityHours.openStatus(fac[i].hoursRecord,clock,best[i],{calendar})==='open':openAt(fac[i].hours,clock,best[i]));
    const counts=BUDGETS.flatMap(b=>CATEGORIES.map((_,ci)=>fac.reduce((n,f,i)=>n+(f.cats.includes(ci)&&best[i]<=b&&ok(ci,i)?1:0),0)));
    const nearest=CATEGORIES.map((_,ci)=>{let m=Infinity;fac.forEach((f,i)=>{if(f.cats.includes(ci)&&best[i]<m&&ok(ci,i))m=best[i];});return m<=60?m:null;});
    return [...counts,...nearest];
  };
  evaluate.stats=stats;return evaluate;
}
function aggregateRuns(runs){
  if(!runs.length)throw new Error('At least one departure is required');
  return runs[0].map((_,j)=>{const v=median(runs.map(x=>x[j]));return v==null?null:j>=BUDGETS.length*CATEGORIES.length?Math.round(v*10)/10:v;});
}
function runShard(k,n){
  const {DatabaseSync}=require('node:sqlite'),{createRouting}=require('./routing.cjs');
  const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true}),r=createRouting(db),walk=r.walkNetwork();
  const fac=facilities(),pts=origins().filter((_,i)=>i%n===k),evaluate=createPointEvaluator(r,fac);
  const out={};let done=0;const t0=Date.now();
  for(const p of pts){
    out[p.id]={};
    for(const sc of SCENARIOS){
      // Median over departures t-20, t, t+20 so one bus's phase does not decide the result.
      out[p.id][sc.id]=aggregateRuns(OFFSETS_MIN.map(off=>evaluate(p,sc,off)));
    }
    if(++done%50===0)console.error('shard',k,done,'/',pts.length,Math.round((Date.now()-t0)/1000)+'s');
  }
  fs.writeFileSync(path.join(OUT,'.accessibility_shard_'+k+'.json'),JSON.stringify({cells:out,walkMethodCounts:evaluate.stats}));
}
async function main(){
  const i=process.argv.indexOf('--shard');
  if(i>0){const [k,n]=process.argv[i+1].split('/').map(Number);runShard(k,n);return;}
  const j=process.argv.indexOf('--shards'),n=j>0?Number(process.argv[j+1]):4,t0=Date.now();
  await Promise.all(Array.from({length:n},(_,k)=>new Promise((ok,bad)=>{const c=spawn(process.execPath,['--no-warnings',__filename,'--shard',k+'/'+n],{stdio:['ignore','inherit','inherit']});c.on('exit',code=>code===0?ok():bad(new Error('shard '+k+' exit '+code)));})));
  const cells={},walkMethodCounts={egressCandidates:{},directCandidates:{},originAccessCandidates:{}};
  for(let k=0;k<n;k++){const f=path.join(OUT,'.accessibility_shard_'+k+'.json'),part=JSON.parse(fs.readFileSync(f,'utf8'));if(!part.cells||!part.walkMethodCounts)throw new Error('Missing validated shard metadata: '+k);Object.assign(cells,part.cells);for(const group of Object.keys(walkMethodCounts))for(const [method,count]of Object.entries(part.walkMethodCounts[group]))walkMethodCounts[group][method]=(walkMethodCounts[group][method]||0)+count;fs.unlinkSync(f);}
  const pts=origins(),fac=facilities(),C=CATEGORIES.length,summary={};
  for(const sc of SCENARIOS){
    const tot=pts.reduce((a,p)=>a+p.population,0);summary[sc.id]={};
    CATEGORIES.forEach((c,ci)=>{
      const share=b=>Math.round(1000*pts.reduce((a,p)=>a+(cells[p.id]?.[sc.id]?.[(b===30?0:C)+ci]>0?p.population:0),0)/tot)/10;
      const near=pts.map(p=>cells[p.id]?.[sc.id]?.[2*C+ci]).filter(v=>v!=null).sort((a,b)=>a-b);
      summary[sc.id][c.id]={populationSharePct30:share(30),populationSharePct60:share(60),nearestMedianMin:near.length?near[Math.floor((near.length-1)/2)]:null,cellsUnreached60:pts.filter(p=>cells[p.id]?.[sc.id]?.[2*C+ci]==null).length};
    });
  }
  const doc={metadata:{generatedAt:new Date().toISOString(),method:'누적 기회 접근성(cumulative opportunities). 격자 중심 출발, 정한 시각에 출발해 30·60분 안에 도착 가능한 시설 수. 범주별로 따로 세고 가중합하지 않음.',routing:'관측 정규편 시간표(GTFS 자체 구축, 실시간 미사용) RAPTOR, 환승 최대 2회·환승 여유 2분, 승하차 보행 최대 '+ACCESS_WALK+'분, 도보만으로는 '+DIRECT_WALK_MAX+'분까지',walk:'OSM 보행망 + Copernicus DSM 경사(Tobler) + 횡단 대기 가정(신호 30초·비신호 5초)',departureWindow:'각 시나리오 시각의 -20·0·+20분 3회 출발 결과의 중앙값(개수·최단시간 각각). 3회 중 2회 이상 60분 안에 못 닿으면 최단시간 null',origins:'인구 있는 격자('+pts.length+'곳) 중심점. 실제 거주지 분포·출입구 미반영',facilities:'output/facilities.json(의료: HIRA 2026-09, 생활시설: OSM 2026-11-23). 좌표는 대표점. 진료시간: 국립중앙의료원 병·의원 찾기(2026-12-02), 의료기관 271곳 중 263곳 연결',limits:['출발 3회(40분 창)의 중앙값이라 배차 30분 이상 노선은 여전히 위상 영향이 남음','정규편 시간표는 결행·지연·임시 시간표를 반영하지 않음','진료 중 의료기관은 국립중앙의료원 요일별 진료시간(2026-12-02 수집)으로 도착 시각에 진료 중인 곳만 셈. 점심시간·접수 마감·임시 휴진은 반영하지 않음','의료기관 외 범주(공공행정·복지·시장·도서관)는 운영시간을 반영하지 않음'],layout:'cells[grid_id][scenario] = [30분 내 개수 x 범주, 60분 내 개수 x 범주, 최단 도착분(60분 초과·미도달 null) x 범주]',elapsedSeconds:Math.round((Date.now()-t0)/1000)},scenarios:SCENARIOS.map(({id,label,departureAt,speed})=>({id,label,departureAt,speed})),categories:CATEGORIES.map(c=>({id:c.id,label:c.label,total:fac.filter(f=>f.cats.includes(CATEGORIES.indexOf(c))).length})),budgets:BUDGETS,summary,cells};
  doc.metadata.walkMethodCounts=walkMethodCounts;
  doc.metadata.walkMethodCountUnits='Counts of computed candidates, not unique journeys: facility egress preprocessing repeats once per speed per worker, direct walk once per origin/speed cache entry, origin access once per departure. unknown means the producer did not expose a method.';
  doc.metadata.walk='OSM 보행망 + 정렬 확인된 Copernicus DSM 경사(Tobler)·횡단 대기 가정. 일부 연결은 network_offroad 또는 straight_line 대체이며 보행망 전수 검증 아님. 시설 하차보행은 역방향 비용으로 계산.';
  doc.metadata.requiredInputs='Walking network and slope/crossing attributes required; all evaluated departures require status ok and mode regular_pattern. Missing service inputs abort instead of becoming facility count zero.';
  const allFacilities=JSON.parse(fs.readFileSync(path.join(OUT,'facilities.json'),'utf8')).facilities;
  doc.metadata.hoursCoverage=facilityHours.coverage(allFacilities);
  doc.metadata.facilities+=' · 공공행정·도서관 시간: 공식 기관 안내(2026-12-02 수집), 연결·미확인 수는 hoursCoverage에 표시';
  doc.metadata.limits=doc.metadata.limits.filter(t=>!t.startsWith('의료기관 외 범주'));
  doc.metadata.limits.push('업무·이용시간 내 확인 범주는 공식 정규시간이 연결된 시설만 센 하한. 운영시간 미확인을 폐쇄로 판정하지 않으며, 범주별 연결·미확인 분모는 hoursCoverage에 기록');
  doc.metadata.limits.push('공공행정 '+doc.metadata.hoursCoverage.byCategory.public_service.scheduleLinked+'/'+doc.metadata.hoursCoverage.byCategory.public_service.total+'곳·도서관 '+doc.metadata.hoursCoverage.byCategory.library.scheduleLinked+'/'+doc.metadata.hoursCoverage.byCategory.library.total+'곳 시간 연결. 복지·시장 시간 미확인. 임시휴관·민원 접수마감·개별 서비스 자격 미반영');
  fs.writeFileSync(path.join(OUT,'accessibility.json'),JSON.stringify(doc));
  fs.writeFileSync(path.join(OUT,'accessibility.js'),'window.MANSE_ACCESSIBILITY='+JSON.stringify(doc)+';\n');
  console.log(JSON.stringify({cells:Object.keys(cells).length,elapsedSeconds:doc.metadata.elapsedSeconds,summary},null,1));
}
module.exports={SCENARIOS,CATEGORIES,BUDGETS,OFFSETS_MIN,DIRECT_WALK_MAX,ACCESS_WALK,shift,median,origins,facilities,createPointEvaluator,aggregateRuns,localClock,openAt,HOURS_INPUT_PATHS,loadHours,facilityHours};
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
