'use strict';
// 지도와 같은 OSM 보행망(vulnerability_map/output/walk_graph.js) + 링크 속성(walk_attributes.json: 경사 Tobler 배율, 횡단 대기 가정)으로
// 제한 시간 안 다익스트라 보행시간을 낸다. 보행망에서 80m 이내는 network, 80~300m는 길까지 직선 접근 후 보행망(network_offroad),
// 300m 넘게 떨어진 점은 직선거리(straight_line)로 대신하고 method로 표시한다.
const fs=require('node:fs'),path=require('node:path');
const BASE=path.join(__dirname,'..','..','vulnerability_map','output');
const SNAP_LIMIT_M=80, OFFROAD_LIMIT_M=300, CELL=0.003;
function loadWalkNetwork({graphPath=path.join(BASE,'walk_graph.js'),attrPath=path.join(BASE,'walk_attributes.json')}={}){
  if(!fs.existsSync(graphPath))return null;
  const txt=fs.readFileSync(graphPath,'utf8'),g=JSON.parse(txt.slice(txt.indexOf('=')+1).trim().replace(/;$/,''));
  let attr=null;try{attr=JSON.parse(fs.readFileSync(attrPath,'utf8'));}catch{}
  const n=g.x.length,lon=new Float64Array(n),lat=new Float64Array(n);
  for(let i=0;i<n;i++){lon[i]=g.origin[0]+g.x[i]/1e6;lat[i]=g.origin[1]+g.y[i]/1e6;}
  const m=g.edges.length/2;
  if(attr&&!['slope_pct','speed_factor_ab','speed_factor_ba','crossing_wait_s'].every(key=>Array.isArray(attr[key])&&attr[key].length===m&&attr[key].every(v=>Number.isFinite(v)&&(key.startsWith('speed_factor')?v>0:key==='crossing_wait_s'?v>=0:true))))attr=null;
  // This bound comes from the loaded model, not an additional assumed speed.
  let maxSpeedFactor=1;
  if(attr)for(let e=0;e<m;e++)maxSpeedFactor=Math.max(maxSpeedFactor,attr.speed_factor_ab[e],attr.speed_factor_ba[e]);
  const deg=new Int32Array(n+1);for(let e=0;e<m;e++){deg[g.edges[2*e]+1]++;deg[g.edges[2*e+1]+1]++;}
  for(let i=0;i<n;i++)deg[i+1]+=deg[i];
  const fill=deg.slice(0,n),to=new Int32Array(2*m),len=new Float32Array(2*m),fac=new Float32Array(2*m),reverseFac=new Float32Array(2*m),wait=new Float32Array(2*m);
  const R=6371000,rad=Math.PI/180;
  for(let e=0;e<m;e++){
    const a=g.edges[2*e],b=g.edges[2*e+1],x=(lon[b]-lon[a])*rad*Math.cos((lat[a]+lat[b])/2*rad)*R,y=(lat[b]-lat[a])*rad*R,d=Math.hypot(x,y);
    const fab=attr?attr.speed_factor_ab[e]:1,fba=attr?attr.speed_factor_ba[e]:1,w=attr?attr.crossing_wait_s[e]:0;
    let k=fill[a]++;to[k]=b;len[k]=d;fac[k]=fab;reverseFac[k]=fba;wait[k]=w;
    k=fill[b]++;to[k]=a;len[k]=d;fac[k]=fba;reverseFac[k]=fab;wait[k]=w;
  }
  const grid=new Map();const cell=(x,y)=>Math.floor(x/CELL)+','+Math.floor(y/CELL);
  for(let i=0;i<n;i++){const k=cell(lon[i],lat[i]);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);}
  const meters=(i,p)=>{const x=(lon[i]-p.lon)*rad*Math.cos(p.lat*rad)*R,y=(lat[i]-p.lat)*rad*R;return Math.hypot(x,y);};
  function snap(p){
    if(!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon))return null;
    const cx=Math.floor(p.lon/CELL),cy=Math.floor(p.lat/CELL);let best=-1,bd=Infinity;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const i of grid.get((cx+dx)+','+(cy+dy))||[]){const d=meters(i,p);if(d<bd){bd=d;best=i;}}
    return best>=0&&bd<=OFFROAD_LIMIT_M?{node:best,offset:bd,offroad:bd>SNAP_LIMIT_M}:null;
  }
  const cache=new Map();
  function dijkstra(src,limit,speed,reverse=false){
    const key=src+'|'+limit+'|'+speed+'|'+(reverse?'reverse':'forward');if(cache.has(key))return cache.get(key);
    // The reverse graph uses the cost of the opposite directed arc. Crossing
    // waits are currently one symmetric edge cost and are retained in both directions.
    const factors=reverse?reverseFac:fac;
    const dist=new Map([[src,0]]),heap=[[0,src]];
    const push=(d,v)=>{heap.push([d,v]);let i=heap.length-1;while(i){const p=(i-1)>>1;if(heap[p][0]<=heap[i][0])break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p;}};
    const pop=()=>{const top=heap[0],last=heap.pop();if(heap.length){heap[0]=last;let i=0;for(;;){const l=2*i+1,r=l+1;let s=i;if(l<heap.length&&heap[l][0]<heap[s][0])s=l;if(r<heap.length&&heap[r][0]<heap[s][0])s=r;if(s===i)break;[heap[s],heap[i]]=[heap[i],heap[s]];i=s;}}return top;};
    while(heap.length){const [d,v]=pop();if(d>dist.get(v))continue;for(let k=deg[v];k<deg[v+1];k++){const nd=d+len[k]/(speed*factors[k])+wait[k];if(nd>limit)continue;const u=to[k];if(!(dist.get(u)<=nd)){dist.set(u,nd);push(nd,u);}}}
    if(cache.size>500)cache.clear();cache.set(key,dist);return dist;
  }
  const snapCache=new Map();
  const snapCached=p=>{const k=p.lat.toFixed(6)+','+p.lon.toFixed(6);if(!snapCache.has(k))snapCache.set(k,snap(p));return snapCache.get(k);};
  // Default: origin→targets. reverse: targets→origin, computed from origin on
  // the transposed directed graph. Offroad offsets/straight fallback are symmetric.
  // Return: Map(target index -> {seconds, method}).
  function times(origin,targets,limitSeconds,speed,{reverse=false}={}){
    const out=new Map(),o=snapCached(origin);
    const straight=(t,i)=>{const s=haversine(origin,t)/speed;if(s<=limitSeconds)out.set(i,{seconds:s,method:'straight_line'});};
    if(!o){targets.forEach(straight);return out;}
    const dist=dijkstra(o.node,limitSeconds,speed,reverse);
    targets.forEach((t,i)=>{const s=snapCached(t);if(!s){straight(t,i);return;}const d=dist.get(s.node);if(d===undefined)return;const sec=Math.max(d+(o.offset+s.offset)/speed,haversine(origin,t)/(speed*maxSpeedFactor));if(sec<=limitSeconds)out.set(i,{seconds:sec,method:o.offroad||s.offroad?'network_offroad':'network'});});
    return out;
  }
  return {times,snap,nodes:n,edges:m,attributes:!!attr,maxSpeedFactor};
}
function haversine(a,b){const r=Math.PI/180,p1=a.lat*r,p2=b.lat*r,x=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((b.lon-a.lon)*r/2)**2;return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));}
module.exports={loadWalkNetwork,SNAP_LIMIT_M,OFFROAD_LIMIT_M};
