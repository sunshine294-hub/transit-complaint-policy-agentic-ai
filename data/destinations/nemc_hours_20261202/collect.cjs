'use strict';
// 국립중앙의료원 전국 병·의원 찾기 서비스(getHsptlMdcncListInfoInqire)로 화성시 병·의원의 요일별 진료시간을 받는다.
// 인증키: .env DATA_GO_KR_SERVICE_KEY(값은 저장하지 않음). dutyTime1~7 = 월~일, 8 = 공휴일, s/c = 시작/종료(HHMM).
// 실행: node data/destinations/nemc_hours_20261202/collect.cjs
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../../..');
const env=Object.fromEntries(fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/).filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')).trim(),l.slice(l.indexOf('=')+1).trim().replace(/^['"]|['"]$/g,'')]));
let KEY=env.DATA_GO_KR_SERVICE_KEY;try{KEY=decodeURIComponent(KEY);}catch{}
const URL='https://apis.data.go.kr/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire';
const FIELDS=['hpid','dutyName','dutyAddr','dutyDiv','dutyDivNam','dutyEryn','dutyTel1','wgs84Lat','wgs84Lon',...[1,2,3,4,5,6,7,8].flatMap(d=>['dutyTime'+d+'s','dutyTime'+d+'c'])];
const tag=(x,t)=>{const m=x.match(new RegExp('<'+t+'>([\\s\\S]*?)</'+t+'>'));return m?m[1].trim():null;};
async function page(n){const u=URL+'?serviceKey='+encodeURIComponent(KEY)+'&Q0='+encodeURIComponent('경기도')+'&Q1='+encodeURIComponent('화성시')+'&numOfRows=500&pageNo='+n;
  for(let t=0;t<4;t++){try{const r=await fetch(u,{signal:AbortSignal.timeout(60000)});const x=await r.text();if(tag(x,'resultCode')!=='00')throw new Error((tag(x,'resultMsg')||x).slice(0,200));
    return {total:Number(tag(x,'totalCount')),items:[...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m=>Object.fromEntries(FIELDS.map(f=>[f,tag(m[1],f)])))};}catch(e){if(t===3)throw e;await new Promise(r=>setTimeout(r,2000*(t+1)));}}}
(async()=>{
  const first=await page(1),items=[...first.items];const pages=Math.ceil(first.total/500);
  for(let n=2;n<=pages;n++)items.push(...(await page(n)).items);
  const text=JSON.stringify(items);fs.writeFileSync(path.join(__dirname,'nemc_hwaseong_hours.json'),text);
  const withWeekday=items.filter(i=>[1,2,3,4,5].some(d=>i['dutyTime'+d+'s'])).length;
  const log={collectedAt:new Date().toISOString(),endpoint:URL,query:{Q0:'경기도',Q1:'화성시'},totalCount:first.total,rows:items.length,withWeekdayHours:withWeekday,withSundayHours:items.filter(i=>i.dutyTime7s).length,sha256:crypto.createHash('sha256').update(text).digest('hex')};
  fs.writeFileSync(path.join(__dirname,'collect_log.json'),JSON.stringify(log,null,1));console.log(JSON.stringify(log));
})().catch(e=>{console.error(e);process.exit(1);});
