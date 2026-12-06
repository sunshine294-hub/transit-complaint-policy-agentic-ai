'use strict';
// 시간대별 이용 프로필(hourly_profile.json)을 만든다. 시뮬레이션의 "몇 명이 혜택을 보나"와 "실제 이용 시각대로 온다" 가정에 쓴다.
//  1) 정류소별 시간대 승차(STCIS 공개 지표 IC0308, data/collect_manse_stop_hourly.py가 날짜별 run 폴더에 모음) — 정류소 전체 노선 합계
//  2) 노선별 대표요일(수·토) 시간대 승차(2026-11, data/만세구_시간대별_수요공급_분석/노선별_대표요일_시간대_이용량.csv) — 노선 전체 합계
// 실행: node data/ridership/hourly_profile_20261204/build.cjs
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../../..'),BASE=path.join(ROOT,'data/만세구_시간대별_수요공급_분석');
const BOM=String.fromCharCode(0xFEFF);
function csv(file){const t=fs.readFileSync(file,'utf8').replace(BOM,'');const [h,...rows]=t.split(/\r?\n/).filter(Boolean);const k=h.split(',');return rows.map(l=>{const v=l.split(',');return Object.fromEntries(k.map((x,i)=>[x,v[i]]));});}
// 요일 종류별로 받은 모든 날짜의 평균을 쓴다(2026-12-05부터. 예: 평일 = 11-09~11-20의 월~금 10일). 같은 날짜가 여러 run에 있으면 먼저 읽은 run 하나만 쓴다.
const TYPE_LABEL={weekday:'평일',saturday:'토요일',sunday:'일요일'};
const dayType=d=>{const w=new Date(d+'T12:00:00Z').getUTCDay();return w===0?'sunday':w===6?'saturday':'weekday';};
const out={generatedAt:new Date().toISOString(),hours:'index 0..23 = 시각(시). STCIS 00~03시는 운행일 기준 여부 미확인이라 그대로 둠',routes:{},stops:{},sources:{routes:'data/만세구_시간대별_수요공급_분석/노선별_대표요일_시간대_이용량.csv',stops:[]},coverage:{}};
// 노선
const rr=csv(path.join(BASE,'노선별_대표요일_시간대_이용량.csv'));
for(const r of rr){if(!r.route_id)continue;const key=r.representative_day==='wednesday'?'weekday':r.representative_day==='saturday'?'saturday':null;if(!key)continue;const h=Number(String(r.hour_band).slice(0,2)),v=Number(r.all_boardings);if(!Number.isInteger(h)||!Number.isFinite(v))continue;const rt=out.routes[r.route_id]||(out.routes[r.route_id]={yearMonth:r.year_month});(rt[key]||(rt[key]=Array(24).fill(0)))[h]+=v;}
// 정류소: 추가수집 폴더 아래 run 폴더마다 stcis_stop_hour_verified.csv
const runs=[];const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(e.name==='stcis_stop_hour_verified.csv')runs.push(p);}};walk(path.join(BASE,'추가수집_20261127'));
runs.sort();const acc={},owner={};
for(const file of runs){const rows=csv(file);out.sources.stops.push(path.relative(ROOT,file).replace(/\\/g,'/'));for(const r of rows){if(!r.gbis_station_id||!r.service_date)continue;const key=r.gbis_station_id+'|'+r.service_date;if((owner[key]??=file)!==file)continue;const dt=dayType(r.service_date),byDate=((acc[r.gbis_station_id]??={})[dt]??={});(byDate[r.service_date]??=Array(24).fill(0))[Number(r.hour)]+=Number(r.boardings)||0;}}
for(const [id,types] of Object.entries(acc)){const st=out.stops[id]={};for(const [dt,byDate] of Object.entries(types)){const dates=Object.keys(byDate).sort(),n=dates.length,h=Array(24).fill(0);for(const d of dates)byDate[d].forEach((v,i)=>{h[i]+=v/n;});st[dt]={date:n===1?dates[0]:dates[0]+'~'+dates[n-1].slice(5)+' 중 '+TYPE_LABEL[dt]+' '+n+'일 평균',dates,days:n,h:h.map(v=>Math.round(v*100)/100)};}}
out.coverage={routes:Object.keys(out.routes).length,stops:Object.keys(out.stops).length,stopsByDayType:['weekday','saturday','sunday'].map(k=>[k,Object.values(out.stops).filter(s=>s[k]).length]),daysByDayType:['weekday','saturday','sunday'].map(k=>{const c={};for(const s of Object.values(out.stops))if(s[k])c[s[k].days]=(c[s[k].days]||0)+1;return [k,c];})};
fs.writeFileSync(path.join(__dirname,'hourly_profile.json'),JSON.stringify(out));
console.log(JSON.stringify(out.coverage));
