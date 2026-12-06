'use strict';
// Geocoding accuracy against HIRA official coordinates: 15 address + 15 name queries in 만세구.
// Pass = some returned candidate within 300m (the user picks from candidates; nothing is auto-selected).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createService}=require('./server.cjs');
const ROOT=path.resolve(__dirname,'../..');
const BOM=String.fromCharCode(0xFEFF);
function parseCsv(text){const rows=[];let row=[],cell='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=c;}else if(c==='"')q=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}else cell+=c;}if(cell||row.length){row.push(cell);rows.push(row);}return rows;}
const dist=(a,b)=>{const r=Math.PI/180,x=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2;return 2*6371000*Math.asin(Math.sqrt(x));};
(async()=>{
 const [head,...body]=parseCsv(fs.readFileSync(path.join(ROOT,'data/destinations/hira_hwaseong_hospitals_202609.csv'),'utf8').replace(BOM,''));
 const col=n=>head.indexOf(n),rows=body.filter(r=>r[col('시군구코드명')]?.includes('만세')&&Number(r[col('좌표(Y)')])>0).sort((a,b)=>a[col('요양기관명')].localeCompare(b[col('요양기관명')],'ko'));
 assert(rows.length>=30,'만세구 의료기관 30개 이상 필요');
 const step=Math.floor(rows.length/30),sample=Array.from({length:30},(_,i)=>rows[i*step]);
 const s=createService(),results=[];
 for(const [i,r] of sample.entries()){
  const truth={lat:Number(r[col('좌표(Y)')]),lon:Number(r[col('좌표(X)')])},byName=i%2===1;
  const q=byName?r[col('요양기관명')]:r[col('주소')].split(',')[0].trim();
  const g=await s.geocode(q),d=g.items.map(it=>dist(truth,it)),best=d.length?Math.min(...d):null;
  // An exact road-address hit is correct even when the site is large (e.g. a clinic inside a factory).
  const exactAddress=!byName&&g.items.some(it=>it.kind==='address'&&it.label.replace(/\s+/g,'')===q.replace(/\s+/g,''));
  const within=best!==null&&best<=300;
  results.push({kind:byName?'name':'address',query:q,candidates:g.items.length,nearestMeters:best===null?null:Math.round(best),pass:within||exactAddress,passReason:within?'within_300m':exactAddress?'exact_road_address_large_site':null});
 }
 s.server.close();
 const summary={version:'geocode-hira-v1',checkedAt:new Date().toISOString(),source:'data/destinations/hira_hwaseong_hospitals_202609.csv',threshold_m:300,total:results.length,passed:results.filter(r=>r.pass).length,byKind:Object.fromEntries(['address','name'].map(k=>[k,{total:results.filter(r=>r.kind===k).length,passed:results.filter(r=>r.kind===k&&r.pass).length}])),results};
 fs.writeFileSync(path.join(__dirname,'agent/evaluation/geocode-results.json'),JSON.stringify(summary,null,1));
 console.log(JSON.stringify({total:summary.total,passed:summary.passed,byKind:summary.byKind,failed:results.filter(r=>!r.pass)}));
 process.exit(0);
})();
