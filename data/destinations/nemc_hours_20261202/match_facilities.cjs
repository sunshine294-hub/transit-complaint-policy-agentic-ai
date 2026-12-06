'use strict';
// facilities.json 의료기관(HIRA 2026-09)과 국립중앙의료원 진료시간을 이름+거리로 연결한다.
// 규칙: 정규화한 이름이 같고 (좌표 150m 이내 또는 도로명주소의 도로명+건물번호가 같으면) 연결. 후보가 여럿이면 주소 일치→가까운 순.
// 이름·주소가 같은데 좌표만 먼 경우는 한쪽 좌표 오류로 본다(2026-12-02 점검에서 13곳). 그 밖은 미연결(운영시간 미확인).
// 결과: facility_hours.json  {facilityId: {hpid, name, distM, days:{1..8:[startMin,endMin]|null}}}
const fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../../..');
const fac=JSON.parse(fs.readFileSync(path.join(ROOT,'vulnerability_map/output/facilities.json'),'utf8')).facilities.filter(f=>f.category==='hospital');
const nemc=JSON.parse(fs.readFileSync(path.join(__dirname,'nemc_hwaseong_hours.json'),'utf8'));
const norm=s=>String(s||'').replace(/\(.*?\)|의료법인|재단법인|사회복지법인|\s|[.·・]/g,'').toLowerCase();
const R=6371000,rad=Math.PI/180,dist=(a,b)=>{const x=(b.lon-a.lon)*rad*Math.cos((a.lat+b.lat)/2*rad)*R,y=(b.lat-a.lat)*rad*R;return Math.hypot(x,y);};
const road=a=>{const m=String(a||'').replace(/\(.*?\)/g,'').match(/([가-힣0-9.]+(?:로|길)(?:\d+번?길)?)\s*(\d+(?:-\d+)?)/);return m?m[1].replace(/\./g,'')+' '+m[2]:null;};
const hm=v=>{if(!v||!/^\d{3,4}$/.test(v))return null;const n=Number(v);return Math.floor(n/100)*60+n%100;};
const byName=new Map();for(const n of nemc){const k=norm(n.dutyName);if(!byName.has(k))byName.set(k,[]);byName.get(k).push(n);}
const out={},stats={facilities:fac.length,matched:0,nameOnlyFar:0,unmatched:0,withWeekdayHours:0,withSundayHours:0};
for(const f of fac){
  const fr=road(f.address);
  const cands=(byName.get(norm(f.name))||[]).map(n=>({n,d:dist(f,{lat:Number(n.wgs84Lat),lon:Number(n.wgs84Lon)}),addr:fr!=null&&road(n.dutyAddr)===fr})).sort((a,b)=>(b.addr-a.addr)||(a.d-b.d));
  if(!cands.length){stats.unmatched++;continue;}
  if(!(cands[0].d<=150||cands[0].addr)){stats.nameOnlyFar++;continue;}
  if(cands[0].d>150)stats.byAddressDespiteDistance=(stats.byAddressDespiteDistance||0)+1;
  const n=cands[0].n,days={};
  for(let d=1;d<=8;d++){const s=hm(n['dutyTime'+d+'s']),c=hm(n['dutyTime'+d+'c']);days[d]=s!=null&&c!=null&&c>s?[s,c]:null;}
  stats.matched++;if([1,2,3,4,5].some(d=>days[d]))stats.withWeekdayHours++;if(days[7])stats.withSundayHours++;
  out[f.id]={hpid:n.hpid,name:n.dutyName,distM:Math.round(cands[0].d),matchBy:cands[0].d<=150?'name+150m':'name+address',emergency:n.dutyEryn==='1',days};
}
fs.writeFileSync(path.join(__dirname,'facility_hours.json'),JSON.stringify({generatedAt:new Date().toISOString(),source:'국립중앙의료원 전국 병·의원 찾기 서비스(2026-12-02 수집) ↔ vulnerability_map/output/facilities.json',rule:'정규화 이름 일치 + 150m 이내. 요일 1~7=월~일, 8=공휴일, [시작분, 종료분]',stats,facilities:out},null,1));
console.log(JSON.stringify(stats));
