'use strict';
// 경기데이터드림 BMS 공개 OpenAPI 수집(인증키: .env GG_DATA_DREAM_API_KEY, 키 값은 저장하지 않음).
//  TBBMSTCRESTDAYM   경기도_BMS 휴일관리(버스 운행 휴일 달력)
//  TBBMSROUTESTATIONM 경기도_BMS 노선 경유정류소 정보(정류장별 GIS거리·확정거리·누적거리)
//  TBBMSPAYMENTRULEM 경기도_BMS 운임기준 자료
// 공개 API는 필터 인자를 받지 않아 전체를 페이지(1000행)로 받고, 경유정류소는 만세구 157개 노선만 남긴다.
// 실행: node data/transit/gg_bms_20261202/collect.cjs
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../../..');
const env=Object.fromEntries(fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')).trim(),l.slice(l.indexOf('=')+1).trim().replace(/^['"]|['"]$/g,'')]));
const KEY=env.GG_DATA_DREAM_API_KEY;if(!KEY)throw new Error('GG_DATA_DREAM_API_KEY missing');
const SIZE=1000;
async function page(svc,i){for(let t=0;t<4;t++){try{const r=await fetch('https://openapi.gg.go.kr/'+svc+'?KEY='+encodeURIComponent(KEY)+'&Type=json&pIndex='+i+'&pSize='+SIZE,{signal:AbortSignal.timeout(60000)});const j=await r.json();const body=j[svc];if(!body){if(j.RESULT?.CODE==='INFO-200')return {total:0,rows:[]};throw new Error(JSON.stringify(j).slice(0,200));}return {total:body[0].head[0].list_total_count,rows:body[1].row};}catch(e){if(t===3)throw e;await new Promise(r=>setTimeout(r,2000*(t+1)));}}}
async function all(svc,keep=()=>true){const first=await page(svc,1),pages=Math.ceil(first.total/SIZE),rows=first.rows.filter(keep);
 for(let i=2;i<=pages;i++){const p=await page(svc,i);rows.push(...p.rows.filter(keep));if(i%50===0)console.error(svc,i,'/',pages);}
 return {total:first.total,pages,rows};}
(async()=>{
 const manse=new Set(JSON.parse(fs.readFileSync(path.join(ROOT,'data/transit/stage2_20261129/raw/gbis_route_info_157.json'),'utf8')).map(r=>String(r.route_id)));
 const log={collectedAt:new Date().toISOString(),endpoint:'https://openapi.gg.go.kr',pageSize:SIZE,services:{}};
 for(const [svc,file,keep] of [['TBBMSTCRESTDAYM','bms_rest_days.json'],['TBBMSPAYMENTRULEM','bms_payment_rules.json'],['TBBMSROUTESTATIONM','bms_route_stations_manse157.json',r=>manse.has(String(r.ROUTE_ID))]]){
  const t0=Date.now(),res=await all(svc,keep);const text=JSON.stringify(res.rows);fs.writeFileSync(path.join(__dirname,file),text);
  log.services[svc]={file,totalRows:res.total,pages:res.pages,keptRows:res.rows.length,sha256:crypto.createHash('sha256').update(text).digest('hex'),seconds:Math.round((Date.now()-t0)/1000)};
  if(svc==='TBBMSROUTESTATIONM')log.services[svc].routesFound=new Set(res.rows.map(r=>String(r.ROUTE_ID))).size;
  console.log(svc,JSON.stringify(log.services[svc]));
 }
 fs.writeFileSync(path.join(__dirname,'collect_log.json'),JSON.stringify(log,null,1));
})().catch(e=>{console.error(e);process.exit(1);});
