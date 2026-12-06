'use strict';
// 질문 해석 정확도 평가: 정답이 붙은 100개 질문으로 규칙 기반·Gemini·앱 결합(mergeLLM) 결과를 항목별로 비교.
// 장소는 앱과 같은 규칙(유일한 완전 일치만 자동 선택)으로 확정될 때만 정답으로 센다.
// 실행: node dashboard/service/agent/verify-understand.cjs  (Gemini 키가 없으면 규칙 기반만 평가)
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../../..');
require(path.join(ROOT,'vulnerability_map/ai-agent.js'));
const B=globalThis.BuddyAgent,{createBuddyLLM}=require('../buddy-llm.cjs');
const db=new DatabaseSync(path.join(ROOT,'dashboard/service/transit.sqlite'),{readOnly:true});
const places=B.buildPlaces(db.prepare('SELECT stop_id,name,lat,lon FROM stops').all()),routeNames=[...new Set(db.prepare('SELECT name FROM routes').all().map(r=>r.name))];
const NOW='2026-11-28T22:00';
const NAMES=['수원시동부차고지','슬항3리','단독주택단지','부성아파트','힐스테이트중앙아파트','덕성초등학교','대방노블랜드1차','매송휴먼시아','상두리입구','대야미건건로','어은4리','석포초등학교','장명초교입구','반석초등학교','후사1리앞','현민초등학교','용소교차로','금광포란재아파트','삼봉근린공원','구문천4리입구','안석2리동녘회관','지화2리','당넘어앞','오산대학'];
const DATES=[['오늘','2026-11-28'],['내일','2026-11-29'],['월요일','2026-11-30'],['12월 3일','2026-12-03'],['11월 30일','2026-11-30']];
const TIMES=[['오후 2시','14:00'],['아침 8시 30분','08:30'],['18시','18:00'],['오전 7시','07:00'],['밤 9시','21:00'],['14시 20분','14:20']];
const ROUTES=['H404','400','400A','9','8155','20-3'];
const T=[
 (o,d,D,t,r)=>[o+'에서 '+d+'까지 '+D[0]+' '+t[0]+'에 가는 길 알려줘',{origin:o,destination:d,date:D[1],time:t[1]}],
 (o,d,D,t,r)=>[D[0]+' '+t[0]+' '+o+' 출발해서 '+d+' 가려면 '+r+'번 타면 돼?',{origin:o,destination:d,date:D[1],time:t[1],route:r}],
 (o,d)=>['지금 '+o+'에서 '+d+' 가는 버스 언제 와?',{origin:o,destination:d,now:true}],
 (o,d)=>['현위치에서 '+d+'까지 어떻게 가?',{useGeo:true,destination:d}],
 (o,d,D,t)=>[d+' 가야 하는데 '+o+'에서 '+t[0]+'쯤 출발하면 평일이랑 주말 차이 있어?',{origin:o,destination:d,time:t[1]}],
 (o)=>[o+'에서 15분 안에 갈 수 있는 정류장 보여줘',{origin:o}],
 (o,d,D)=>[D[0]+' '+o+'에서 '+d+'로 가요. 다른 경로도 알려줘',{origin:o,destination:d,date:D[1]}],
 (o,d,D,t)=>[o+' 정류장에서 '+d+' 정류장까지 '+t[0]+' 출발',{origin:o,destination:d,time:t[1]}],
 (o,d,D,t)=>[t[0]+'에 '+o+' → '+d,{origin:o,destination:d,time:t[1]}],
 (o,d,D,t,r)=>[D[0]+' '+t[0]+'에 '+r+' 타고 '+o+'에서 '+d+'까지 얼마나 걸려?',{origin:o,destination:d,date:D[1],time:t[1],route:r}],
];
const cases=Array.from({length:100},(_,i)=>{const o=NAMES[i%24],d=NAMES[(i*7+5)%24]===o?NAMES[(i*7+6)%24]:NAMES[(i*7+5)%24];const [q,gold]=T[i%10](o,d,DATES[i%5],TIMES[i%6],ROUTES[i%6]);return {id:'u'+String(i+1).padStart(3,'0'),q,gold};});
// 앱과 같은 확정 규칙: 후보 문구 중 유일 완전 일치가 있으면 그것, 아니면 첫 문구 → 유일 완전 일치일 때만 확정
const settle=list=>{const p=(list||[]).find(x=>B.stopCandidates(places,x).sure)||(list||[])[0];return p?B.stopCandidates(places,p).sure?.name||null:null;};
function rule(q){const p=B.parse(q,{routeNames,now:NOW});return {p,origin:settle(p.originPhrases),destination:settle(p.destinationPhrases),date:p.date||null,time:p.time||null,route:p.route||null,useGeo:!!p.useGeo,now:!!p.now};}
function combine(r,l){const rn=l.route&&routeNames.find(n=>n.toLowerCase()===l.route.toLowerCase().replace(/번$/,''));return {origin:settle([l.origin,...(r.p.originPhrases||[])].filter(Boolean)),destination:settle([l.destination,...(r.p.destinationPhrases||[])].filter(Boolean)),date:r.date||l.date||null,time:r.time||l.time||null,route:rn||r.route,useGeo:l.useCurrentLocation||r.useGeo,now:(l.now&&!l.time)||r.now};}
const FIELDS=['origin','destination','date','time','route','useGeo','now'];
// 날짜 미언급 = 오늘(앱 기본값과 동일), "지금" = 현재 시각으로 답해도 같은 동작이므로 정답 처리
// 미언급 날짜=오늘, 미언급 시각=현재 시각은 앱 기본값과 같은 동작. 날짜 없이 이미 지난 시각을 말하면 내일로 해석해도 정답.
const TOMORROW='2026-11-29';
const norm=(out,gold)=>{const o={...out};if(!gold.time&&o.time===NOW.slice(11,16))o.time=null;if(gold.now){if(o.time===null||o.time===undefined)o.now=true;}
 if(!gold.date&&(o.date===NOW.slice(0,10)||(o.date===TOMORROW&&gold.time&&gold.time<NOW.slice(11,16))))o.date=null;return o;};
const score=(raw,gold)=>{const out=norm(raw,gold);return Object.fromEntries(FIELDS.map(f=>[f,(gold[f]??(f==='useGeo'||f==='now'?false:null))===(out[f]??(f==='useGeo'||f==='now'?false:null))]));};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function understandPaced(llm,message){for(let a=0;a<4;a++){try{const r=await llm.understand({message,today:NOW,previous:{}});await sleep(4500);return r;}catch(e){if(!/429/.test(e.message)||a===3)throw e;await sleep(15000*(a+1));}}}
(async()=>{
 const llm=createBuddyLLM({root:ROOT}),rows=[];
 // --rescore: reuse stored model outputs (no API calls) after changing only the scoring
 const stored=process.argv.includes('--rescore')?new Map(JSON.parse(fs.readFileSync(path.join(__dirname,'evaluation/understand-results.json'),'utf8')).rows.filter(r=>r.geminiRaw).map(r=>[r.q,r.geminiRaw])):null;
 const useLLM=(stored?stored.size>0:llm.status().configured)&&!process.argv.includes('--rule-only');
 for(const c of cases){
  const r=rule(c.q),row={id:c.id,q:c.q,gold:c.gold,rule:score(r,c.gold)};
  if(useLLM){try{const l=stored?stored.get(c.q):await understandPaced(llm,c.q);if(!l)throw Error('no_stored_output');row.geminiRaw=l;const g={origin:settle([l.origin].filter(Boolean)),destination:settle([l.destination].filter(Boolean)),date:l.date||null,time:l.time||null,route:(l.route&&routeNames.find(n=>n.toLowerCase()===l.route.toLowerCase().replace(/번$/,'')))||null,useGeo:l.useCurrentLocation,now:l.now&&!l.time};row.gemini=score(g,c.gold);row.combined=score(combine(r,l),c.gold);}catch(e){row.geminiError=String(e.message).slice(0,40);}}
  rows.push(row);
 }
 const acc=k=>Object.fromEntries(FIELDS.map(f=>{const v=rows.filter(r=>r[k]).map(r=>r[k][f]);return [f,v.length?{correct:v.filter(Boolean).length,total:v.length,rate:+(v.filter(Boolean).length/v.length).toFixed(3)}:null];}));
 const exact=k=>{const v=rows.filter(r=>r[k]);return v.length?{correct:v.filter(r=>FIELDS.every(f=>r[k][f])).length,total:v.length}:null;};
 const out={version:'understand-eval-1',kind:'labeled_synthetic_questions_real_stop_names',model:useLLM?llm.status().model:null,now:NOW,cases:cases.length,geminiErrors:rows.filter(r=>r.geminiError).length,fieldAccuracy:{rule:acc('rule'),gemini:useLLM?acc('gemini'):null,combined:useLLM?acc('combined'):null},allFieldsCorrect:{rule:exact('rule'),gemini:useLLM?exact('gemini'):null,combined:useLLM?exact('combined'):null},rows};
 fs.writeFileSync(path.join(__dirname,'evaluation/understand-results.json'),JSON.stringify(out,null,1));
 console.log(JSON.stringify({model:out.model,geminiErrors:out.geminiErrors,allFieldsCorrect:out.allFieldsCorrect,fieldAccuracy:Object.fromEntries(Object.entries(out.fieldAccuracy).map(([k,v])=>[k,v&&Object.fromEntries(Object.entries(v).map(([f,x])=>[f,x.rate]))]))}));
})();
