'use strict';
// 버스 구간 거리 = 공식 노선 형상(GBIS 노선 경로, vulnerability_map/output/route_shapes.json)을 따라 잰 거리.
// 정류장을 형상 위에 순서대로 투영해 누적 거리(chainage)를 만든다. 투영이 안 되는 정류장(형상에서 150m 초과·형상 공백)은
// 앞뒤 투영 정류장 사이를 좌표 거리 비율로 나눠 채우고, 그 구간은 basis 'route_shape_interpolated'로 표시한다.
// 검증(경기도 BMS 정산거리 대비): data/transit/gg_bms_20261202/compare_distance_methods.cjs
const fs=require('node:fs'),path=require('node:path');
const SHAPES=path.join(__dirname,'..','..','vulnerability_map','output','route_shapes.json');
const R=6371000,RAD=Math.PI/180,SNAP_M=150;
const meters=(a,b)=>{const x=(b[0]-a[0])*RAD*Math.cos((a[1]+b[1])/2*RAD)*R,y=(b[1]-a[1])*RAD*R;return Math.hypot(x,y);};
// 정류장마다 형상 위 후보 지점(150m 이내, 연속 구간마다 가장 가까운 점)을 모은 뒤, 정류장 순서대로 누적거리가 줄지 않는
// 후보 조합 중 비용(투영 거리 + 정류장 간 우회 초과 거리 벌점 + 투영 포기 벌점)이 가장 작은 것을 고른다(동적계획법).
// 왕복 노선에서 정류장이 반대 방향 경로에 잘못 붙는 문제를 막는다.
const SKIP_COST=250,MAX_SKIP=4;
function candidates(coords,cum,p){
  const out=[];let cur=null;
  for(let i=0;i<coords.length-1;i++){const a=coords[i],b=coords[i+1],k=Math.cos(a[1]*RAD),ax=(b[0]-a[0])*k,ay=b[1]-a[1],px=(p[0]-a[0])*k,py=p[1]-a[1],L=ax*ax+ay*ay;let t=L?(px*ax+py*ay)/L:0;t=Math.max(0,Math.min(1,t));const q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])],d=meters(p,q);
    if(d<=SNAP_M){const c={d,c:cum[i]+meters(a,q)};if(cur&&i===cur.last+1){if(d<cur.best.d)cur.best=c;cur.last=i;}else{if(cur)out.push(cur.best);cur={best:c,last:i};}}}
  if(cur)out.push(cur.best);return out;
}
// pts: [[lon,lat]|null] in stop order. Returns {km:[...], projected:[bool]}
function chainage(coords,pts){
  const cum=[0];for(let i=1;i<coords.length;i++)cum.push(cum[i-1]+meters(coords[i-1],coords[i]));
  const cand=pts.map(p=>p?candidates(coords,cum,p):[]);
  const n=pts.length,best=cand.map(c=>c.map(()=>({cost:Infinity,prev:null})));
  const straight=(s,t)=>{let m=0;for(let k=s+1;k<=t;k++)if(pts[k]&&pts[k-1])m+=meters(pts[k-1],pts[k]);return m;};
  let finalBest={cost:Infinity,ref:null};
  for(let s=0;s<n;s++)cand[s].forEach((c,k)=>{
    let bc=c.d+SKIP_COST*s,bp=null; // 앞 정류장을 모두 건너뛴 시작
    for(let q=Math.max(0,s-1-MAX_SKIP);q<s;q++)cand[q].forEach((pc,pk)=>{const pb=best[q][pk];if(!Number.isFinite(pb.cost)||c.c+5<pc.c)return;
      const along=c.c-pc.c,excess=Math.max(0,along-2.5*straight(q,s)-300);const cost=pb.cost+c.d+0.5*excess+SKIP_COST*(s-q-1);if(cost<bc){bc=cost;bp=[q,pk];}});
    best[s][k]={cost:bc,prev:bp};const tail=bc+SKIP_COST*(n-1-s);if(tail<finalBest.cost)finalBest={cost:tail,ref:[s,k]};
  });
  if(!finalBest.ref)return null;
  const ch=new Array(n).fill(null);let ref=finalBest.ref;while(ref){const [s,k]=ref;ch[s]=cand[s][k].c;ref=best[s][k].prev;}
  const projected=ch.map(v=>v!=null);
  // 투영 실패 정류장: 앞뒤 투영 정류장 사이를 좌표 거리 비율로 보간·외삽(형상 기준 축척을 유지)
  const cd=[0];for(let s=1;s<n;s++)cd.push(cd[s-1]+(pts[s]&&pts[s-1]?meters(pts[s-1],pts[s]):0));
  const known=ch.map((v,i)=>v!=null?i:-1).filter(i=>i>=0);
  for(let s=0;s<n;s++){if(ch[s]!=null&&projected[s])continue;
    const prev=known.filter(i=>i<s).at(-1),next=known.find(i=>i>s);
    if(prev!=null&&next!=null){const span=cd[next]-cd[prev];ch[s]=ch[prev]+(span>0?(cd[s]-cd[prev])/span:0)*(ch[next]-ch[prev]);}
    else if(prev!=null)ch[s]=ch[prev]+(cd[s]-cd[prev]);
    else ch[s]=ch[next]-(cd[next]-cd[s]);
  }
  return {km:ch.map(v=>v/1000),projected};
}
function loadRouteDistance({file=SHAPES,routeStops,stopById}){
  let doc;try{doc=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}
  const shapes=new Map((doc.routes||[]).filter(r=>r&&r.id&&Array.isArray(r.coordinates)&&r.coordinates.length>1).map(r=>[String(r.id),r.coordinates]));
  const cache=new Map();
  function forRoute(routeId){
    if(!cache.has(routeId)){const coords=shapes.get(String(routeId)),list=routeStops.get(routeId)||[];
      const pts=list.map(s=>{const t=stopById.get(s.stop_id);return t&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)?[t.lon,t.lat]:null;});
      cache.set(routeId,coords?chainage(coords,pts):null);}
    return cache.get(routeId);
  }
  // i,j: 노선 정류장 배열 위치. j<i는 회차를 넘는 구간(끝까지 + 처음부터)
  function legKm(routeId,i,j){
    const c=forRoute(routeId);if(!c)return null;const k=c.km;
    const km=j>=i?k[j]-k[i]:k.at(-1)-k[i]+k[j];if(!(km>=0))return null;
    const range=j>=i?c.projected.slice(i,j+1):[...c.projected.slice(i),...c.projected.slice(0,j+1)];
    return {km,basis:range[0]&&range.at(-1)?'route_shape':'route_shape_interpolated'};
  }
  return {legKm,forRoute,routes:shapes.size,snapshot:doc.snapshot_date||null};
}
module.exports={loadRouteDistance,chainage};
