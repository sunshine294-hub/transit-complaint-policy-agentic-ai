'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const ROUTE_ID='233000378';
function createImprovementScenarios({root,routing}){
 let data=null,stamp='',sourceHash='',cells=null;
 function inputs(){const file=path.join(root,'dashboard/h404-data.js'),stat=fs.statSync(file);if(!data||stamp!==String(stat.mtimeMs)){delete require.cache[require.resolve(file)];data=require(file);stamp=String(stat.mtimeMs);sourceHash=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');}if(!cells){const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'vulnerability_map/output/data.js'),'utf8'),ctx);cells=new Map(ctx.window.MANSE_MAP.cells.features.map(f=>[String(f.properties.grid_id),f.properties]));}return data;}
 function evaluate(body={}){
  const d=inputs(),p=cells.get(String(body.gridId));if(!p)throw Object.assign(Error('분석 격자를 선택해 주세요.'),{status:400});
  const limit=Number(body.walkLimit)||10;if(![5,10,15].includes(limit))throw Object.assign(Error('보행 기준을 확인해 주세요.'),{status:400});
  const stops=Number.isFinite(p.centre_lat)&&Number.isFinite(p.centre_lon)?routing._nearby({lat:p.centre_lat,lon:p.centre_lon},limit,'board',body.slow===true ? 0.8 : 1.2).filter(s=>s.routes.some(r=>r.route_id===ROUTE_ID)):[];
  const scope={gridId:String(body.gridId),routeId:ROUTE_ID,routeName:'H404',dayType:'saturday',kind:'legacy_schedule_model',walkLimit:limit,walkSpeedMps:body.slow===true?0.8:1.2,representativePoint:{lat:p.centre_lat,lon:p.centre_lon},sourcePath:'dashboard/h404-data.js',sourceSha256:sourceHash,populationEffectEstimated:false,realWorldImprovementVerified:false};
  if(!stops.length)return {status:'unavailable',scope,reason:'선택 격자 대표점의 보행 범위에서 H404 모형을 연결하지 못했습니다. 이 지점의 배차 개선 효과는 미산정입니다.'};
  const requested={baseId:'S0',from:String(body.from||'12:00'),to:String(body.to||'12:15'),fleet:body.fleet==null?5:Number(body.fleet),targetHour:14},engine=require('../../dashboard/scenario.js'),result=engine.compare(d,requested);
  if(result.status!=='ready')throw Object.assign(Error(result.reason||'모형 입력을 확인해 주세요.'),{status:400});
  const baselineCheck=engine.compare(d,{baseId:'S0',fleet:requested.fleet,targetHour:14});
  const sameDenominator=Math.abs(result.baseline.passengers-result.candidate.passengers)<1e-6&&result.bands.every(b=>Math.abs(b.passengers-result.candidate.hours.filter(h=>h.hour>=b.start&&h.hour<b.end).reduce((n,h)=>n+h.passengers,0))<1e-6);
  const blocking=result.constraints.filter(c=>c.status!=='pass'),baselineBlocking=baselineCheck.constraints.filter(c=>c.status!=='pass');
  return {status:'ready',scope,inputs:requested,linkedStops:stops.map(s=>({id:s.stop_id,name:s.name,walkMinutes:s.walkMinutes})),unit:'가중분/모형 승객 상당',denominatorKind:'same_simulated_demand_weights',sameDenominator,baseline:{score:result.baseline.total,passengers:result.baseline.passengers},candidate:{score:result.candidate.total,passengers:result.candidate.passengers},delta:result.candidate.total-result.baseline.total,bands:result.bands,worsenedHours:result.hourly.filter(h=>h.delta>1e-6),departureChanges:result.departureChanges,constraints:result.constraints,baselineConstraints:baselineCheck.constraints,blocking,baselineBlocking,recommendable:sameDenominator&&!blocking.length&&!baselineBlocking.length,verdict:sameDenominator&&!blocking.length&&!baselineBlocking.length?'model_constraints_pass':'hold',notes:['같은 과거 토요일 수요·운행시간 모형을 사용한 조건부 비교입니다. 현재 운행·현장 성과가 아닙니다.','승객 분모는 모형 가중치이며 선택 격자의 인구나 실제 피해인원이 아닙니다.','기준안에도 제약 실패가 있으면 원래 모형과 게시표의 차이를 먼저 해결해야 합니다.','차량·기사·충전·인가 등 실제 운영 확인 없이 도입을 권하지 않습니다.']};
 }
 return {evaluate};
}
module.exports={createImprovementScenarios,ROUTE_ID};
