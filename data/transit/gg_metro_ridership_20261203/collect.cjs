'use strict';
// 경기데이터드림 OpenAPI TBGGMETROPLBUSTKALGHTPSN (경기도 광역버스 노선별·정류장별·시간대별·일자별 승하차 인원) 수집.
// 명세: data/경기도 광역버스 버스노선별 정류장별 시간대별 일자별 승하차 인원_오픈API명세서.xlsx
// 공개 API는 요청인자(노선·일자·정류소) 필터를 무시하고 전체 5,800만 행을 운행일자 내림차순으로 준다(2026-12-03 확인, 최신 2025-12-31).
// 그래서 대상 주간(기본 2025-12-15~21)이 있는 페이지 구간을 이진탐색으로 찾고, 그 구간만 받아
// 만세구 정류장(boarding_lambda.json의 만세구 안 정류장) 또는 만세구 광역노선(routes.json) 행만 남긴다.
// 페이지마다 raw/page-NNNNN.json으로 저장해 중단 후 다시 실행하면 이어받는다. 인증키는 .env GG_DATA_DREAM_API_KEY(저장하지 않음).
// 실행: node data/transit/gg_metro_ridership_20261203/collect.cjs [시작일 YYYYMMDD] [끝일 YYYYMMDD] [동시요청수]
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../../..'),RAW=path.join(__dirname,'raw'),SVC='TBGGMETROPLBUSTKALGHTPSN',SIZE=1000;
const env=Object.fromEntries(fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')).trim(),l.slice(l.indexOf('=')+1).trim().replace(/^['"]|['"]$/g,'')]));
const KEY=env.GG_DATA_DREAM_API_KEY;if(!KEY)throw Error('GG_DATA_DREAM_API_KEY missing');
const FROM=process.argv[2]||'20251215',TO=process.argv[3]||'20251221',CONC=Number(process.argv[4]||3);
const lambda=JSON.parse(fs.readFileSync(path.join(ROOT,'data/transit/seat_depletion_20261201/boarding_lambda.json'),'utf8'));
const STOPS=new Set();for(const stops of Object.values(lambda.routes||{}))for(const s of Object.values(stops))if(s.reason!=='outside_manse')STOPS.add(String(s.stop_id));
const ROUTES=new Set(JSON.parse(fs.readFileSync(path.join(ROOT,'data/transit/seat_depletion_20261201/routes.json'),'utf8')).routes.map(r=>String(r.name)));
fs.mkdirSync(RAW,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),stamp=()=>new Date().toLocaleTimeString('ko-KR',{hour12:false});
let total=null;
async function fetchPage(i){for(let t=0;t<10;t++){try{const r=await fetch('https://openapi.gg.go.kr/'+SVC+'?KEY='+encodeURIComponent(KEY)+'&Type=json&pIndex='+i+'&pSize='+SIZE,{signal:AbortSignal.timeout(240000)});const text=await r.text();const j=JSON.parse(text),b=j[SVC];if(!b)throw Error(JSON.stringify(j).slice(0,160));total=b[0].head[0].list_total_count;return b[1].row;}catch(e){const wait=Math.min(120000,5000*2**t);console.log(stamp(),'page',i,'retry',t+1,e.message.slice(0,90),'→',wait/1000+'s 대기');await sleep(wait);}}throw Error('page '+i+' failed 10 times');}
const pageFile=i=>path.join(RAW,'page-'+String(i).padStart(5,'0')+'.json');
async function page(i){const f=pageFile(i);if(fs.existsSync(f))return JSON.parse(fs.readFileSync(f,'utf8'));const rows=await fetchPage(i),dates=rows.map(r=>r.OPRT_YMD).sort();
 const kept=rows.filter(r=>r.OPRT_YMD>=FROM&&r.OPRT_YMD<=TO&&(STOPS.has(String(r.STATION_ID))||ROUTES.has(String(r.ROUTE_NO)))).map(r=>[r.OPRT_YMD,r.TMZON,r.ROUTE_NO,String(r.STATION_ID),r.STATION_NM,r.RIDE_PSN_SUM,r.QUIT_PSN_SUM,r.OPRT_ENTRPS_NM]);
 const out={page:i,n:rows.length,minDate:dates[0]||null,maxDate:dates.at(-1)||null,kept};fs.writeFileSync(f,JSON.stringify(out));return out;}
async function probe(i){const f=pageFile(i);if(fs.existsSync(f))return JSON.parse(fs.readFileSync(f,'utf8'));const rows=await fetchPage(i),d=rows.map(r=>r.OPRT_YMD).sort();return {minDate:d[0],maxDate:d.at(-1)};}
(async()=>{
 const progressFile=path.join(__dirname,'progress.json');let prog=fs.existsSync(progressFile)?JSON.parse(fs.readFileSync(progressFile,'utf8')):{};
 if(prog.from!==FROM||prog.to!==TO)prog={from:FROM,to:TO};
 console.log(stamp(),'대상',FROM,'~',TO,'· 만세구 정류장',STOPS.size,'· 광역노선',ROUTES.size,'· 동시',CONC);
 if(!prog.startPage){let lo=1,hi=6000;// 첫 페이지 중 maxDate<=TO 인 가장 작은 페이지 (내림차순)
  while(lo<hi){const mid=(lo+hi)>>1,p=await probe(mid);console.log(stamp(),'탐색 page',mid,p.minDate,'~',p.maxDate);if(p.minDate<=TO)hi=mid;else lo=mid+1;}
  prog.startPage=Math.max(1,lo-1);fs.writeFileSync(progressFile,JSON.stringify(prog,null,1));}
 console.log(stamp(),'시작 페이지',prog.startPage,'· 전체 행',total);
 let next=prog.startPage,stopAt=Infinity,done=0,kept=0;const t0=Date.now();
 async function worker(){while(true){const i=next++;if(i>stopAt)return;const p=await page(i);done++;kept+=p.kept.length;if(p.maxDate&&p.maxDate<FROM){stopAt=Math.min(stopAt,i);}
   if(done%5===0||p.maxDate<FROM){const rate=(Date.now()-t0)/done/1000;console.log(stamp(),'page',i,p.minDate,'~',p.maxDate,'· 누적',done,'페이지',kept,'행 보존 · 페이지당',rate.toFixed(1)+'s(병렬 포함)');prog.lastPage=Math.max(prog.lastPage||0,i);prog.updatedAt=new Date().toISOString();fs.writeFileSync(progressFile,JSON.stringify(prog,null,1));}}}
 await Promise.all(Array.from({length:CONC},worker));
 prog.endPage=stopAt;prog.completedAt=new Date().toISOString();prog.totalRows=total;fs.writeFileSync(progressFile,JSON.stringify(prog,null,1));
 console.log(stamp(),'완료: 페이지',prog.startPage,'~',stopAt,'· 보존',kept,'행. 다음: node data/transit/gg_metro_ridership_20261203/build.cjs');
})().catch(e=>{console.error(stamp(),'중단:',e.message,'— 다시 실행하면 이어받습니다.');process.exitCode=1;});
