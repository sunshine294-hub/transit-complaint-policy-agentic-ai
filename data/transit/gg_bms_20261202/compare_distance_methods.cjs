'use strict';
// 버스 구간 거리 방식 비교: 경기 BMS 정산거리(DCSN_DSTN) vs 정류장 좌표 직선 연결 vs 공식 노선 형상 거리.
// 정류장 순서가 BMS와 현재에서 똑같은 5·15·30정류장 구간만 비교한다. 결과: distance_method_comparison.json
// 실행(프로젝트 루트에서): node --no-warnings data/transit/gg_bms_20261202/compare_distance_methods.cjs

const fs=require('fs');const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('dashboard/service/transit.sqlite',{readOnly:true});
const stops=new Map(db.prepare('select stop_id,lat,lon from stops').all().map(s=>[String(s.stop_id),s]));
const rs=new Map();for(const r of db.prepare('select route_id,stop_sequence,stop_id from route_stops order by route_id,stop_sequence').all()){if(!rs.has(r.route_id))rs.set(r.route_id,[]);rs.get(r.route_id).push(String(r.stop_id));}
const shapes=JSON.parse(fs.readFileSync(process.cwd()+'/vulnerability_map/output/route_shapes.json','utf8'));const shp=new Map();for(const v of (shapes.routes||shapes.shapes||[])){if(v&&v.id&&v.coordinates)shp.set(String(v.id),v.coordinates);}
const fd=JSON.parse(fs.readFileSync(process.cwd()+'/data/transit/gg_bms_20261202/fare_distance.json','utf8'));
const R=6371000,rad=Math.PI/180;const dist=(a,b)=>{const x=(b[0]-a[0])*rad*Math.cos((a[1]+b[1])/2*rad)*R,y=(b[1]-a[1])*rad*R;return Math.hypot(x,y);};
// progressive projection of stops on shape -> along-shape chainage
function chain(coords,pts){const cum=[0];for(let i=1;i<coords.length;i++)cum.push(cum[i-1]+dist(coords[i-1],coords[i]));
 const out=[];let seg=0;for(const p of pts){let best=null;for(let i=seg;i<Math.min(coords.length-1,seg+400);i++){const a=coords[i],b=coords[i+1];const ax=(b[0]-a[0])*Math.cos(a[1]*rad),ay=b[1]-a[1],px=(p[0]-a[0])*Math.cos(a[1]*rad),py=p[1]-a[1];const L=ax*ax+ay*ay;let t=L?(px*ax+py*ay)/L:0;t=Math.max(0,Math.min(1,t));const q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];const d=dist(p,q);if(!best||d<best.d)best={d,i,c:cum[i]+dist(a,q)};}
  if(!best||best.d>150){out.push(null);continue;}seg=best.i;out.push(best.c);}return out;}
const rows=[];
for(const [rid,r] of Object.entries(fd.routes)){const cur=rs.get(rid),sh=shp.get(rid);if(!cur||!r.stopIds)continue;
 const pts=cur.map(s=>{const t=stops.get(s);return t?[t.lon,t.lat]:null});if(pts.some(p=>!p))continue;
 const ch=sh?chain(sh,pts):cur.map(()=>null);
 // legs: from i, length L stops (5,15,30), verified via exact match
 for(const L of [5,15,30])for(let i=0;i+L<cur.length;i+=3){const want=cur.slice(i,i+L+1);let p=-1;for(let q=0;q+want.length<=r.stopIds.length;q++){if(want.every((s,k)=>r.stopIds[q+k]===s)){p=q;break;}}if(p<0)continue;
  let bms=0;for(let k=p+1;k<=p+L;k++)bms+=r.decidedDistanceM[k];let co=0;for(let k=i+1;k<=i+L;k++)co+=dist(pts[k-1],pts[k]);
  const sv=(ch[i]!=null&&ch[i+L]!=null&&ch[i+L]>ch[i])?ch[i+L]-ch[i]:null;if(bms<=0)continue;rows.push({rid,L,bms,co,sv});}}
const stat=(arr)=>{if(!arr.length)return {n:0};arr.sort((a,b)=>a-b);const q=p=>arr[Math.floor(p*(arr.length-1))];return {n:arr.length,median:+q(.5).toFixed(3),p10:+q(.1).toFixed(3),p90:+q(.9).toFixed(3)};};
const out={};for(const L of [5,15,30]){const s=rows.filter(r=>r.L===L);const sv=s.filter(r=>r.sv!=null);
 out['L'+L]={coord_over_bms:stat(s.map(r=>r.co/r.bms)),shape_over_bms:stat(sv.map(r=>r.sv/r.bms)),coord_absErrPct:stat(s.map(r=>Math.abs(r.co/r.bms-1)*100)),shape_absErrPct:stat(sv.map(r=>Math.abs(r.sv/r.bms-1)*100)),
 // fare-step disagreement: 10km base, 5km steps
 fareStepDiff_coord:s.filter(r=>Math.max(0,Math.ceil((r.co/1000-10)/5))!==Math.max(0,Math.ceil((r.bms/1000-10)/5))).length,fareStepDiff_shape:sv.filter(r=>Math.max(0,Math.ceil((r.sv/1000-10)/5))!==Math.max(0,Math.ceil((r.bms/1000-10)/5))).length,shapeN:sv.length,meanKm:+(s.reduce((a,r)=>a+r.bms,0)/s.length/1000).toFixed(1)};}
let shapeCov=0;for(const [rid,cur] of rs){if(shp.has(rid))shapeCov++;}
const res={generatedAt:new Date().toISOString(),meaning:'ratio = 방식 거리 / BMS 정산거리. fareStepDiff = 10km 기본·5km 단위 추가요금 구간이 정산거리와 달라지는 구간 수',routesWithShape:shapeCov,routes:rs.size,...out};fs.writeFileSync(process.cwd()+'/data/transit/gg_bms_20261202/distance_method_comparison.json',JSON.stringify(res,null,1));console.log(JSON.stringify(res));
