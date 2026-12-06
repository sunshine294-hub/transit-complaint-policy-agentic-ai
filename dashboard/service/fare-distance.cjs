'use strict';
// 경기도 BMS 확정거리(요금 정산 거리)로 버스 구간 과금거리를 낸다. 원천: data/transit/gg_bms_20261202/fare_distance.json
// BMS 자료는 2022~2023 등록본이라 현재 노선과 정류장 순서가 다를 수 있다. 그래서 탑승~하차 사이 정류장 ID 순서가
// 현재 노선과 BMS에서 완전히 같은 구간만 거리를 돌려주고, 아니면 null(→ 기존 좌표 거리 근사)을 돌려준다.
const fs=require('node:fs'),path=require('node:path');
const FILE=path.join(__dirname,'..','..','data','transit','gg_bms_20261202','fare_distance.json');
function loadFareDistance(file=FILE){
  let doc;try{doc=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}
  const routes=new Map();
  for(const [id,r] of Object.entries(doc.routes||{}))if(Array.isArray(r.stopIds)&&Array.isArray(r.decidedDistanceM)&&r.stopIds.length===r.decidedDistanceM.length)routes.set(id,r);
  // currentIds: 현재 노선의 정류장 ID 배열(순서), i·j: 탑승·하차 위치(i<j)
  function segmentKm(routeId,currentIds,i,j){
    const r=routes.get(String(routeId));if(!r||!(j>i)||i<0||j>=currentIds.length)return null;
    const want=currentIds.slice(i,j+1);
    for(let p=0;p+want.length<=r.stopIds.length;p++){
      if(r.stopIds[p]!==want[0])continue;
      let ok=true;for(let k=1;k<want.length;k++)if(r.stopIds[p+k]!==want[k]){ok=false;break;}
      if(!ok)continue;
      let m=0;for(let k=p+1;k<p+want.length;k++){const d=r.decidedDistanceM[k];if(!Number.isFinite(d)||d<0)return null;m+=d;}
      return m/1000;
    }
    return null;
  }
  return {segmentKm,routes:routes.size,source:doc.source};
}
module.exports={loadFareDistance};
