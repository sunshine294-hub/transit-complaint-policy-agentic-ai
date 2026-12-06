'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const {createComplaintAnswer}=require('./complaint-answer.cjs');
const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
try{
 const answer=createComplaintAnswer({db});
 const input={routeId:'233000378',stopId:'233000297',sequence:1,date:'2026-11-27',startHour:12,endHour:18};
 const observed=answer(input,{type:'headway'});
 assert.equal(observed.results[0].data.observations.total,5);
 assert.match(observed.diagnosis.join(' '),/관측 이벤트 5건/);
 assert.equal(observed.classification.type,'headway');
 assert.match(observed.complaintResult.finding.title,/운행 기록을 확인/);
 assert.equal(observed.complaintResult.guidance.items.length,3);
 assert.ok(observed.complaintResult.evidence.items.some(item=>/도착|출발/.test(item)));
 assert.match(observed.complaintResult.evidence.items.join(' '),/운행 횟수가 아니며/);
 assert.equal(observed.complaintResult.context.find(row=>row.label==='노선').value,'H404번 버스');
 assert.equal(observed.complaintResult.context.find(row=>row.label==='방향').value,'상행');
 assert.ok(!observed.complaintResult.context.some(row=>/순번|sequence/.test(row.label)));
 const missing=answer({...input,date:'2026-12-02'},{type:'no_stop'});
 assert.equal(missing.results[0].status,'no_data');
 assert.match(missing.diagnosis.join(' '),/보유하고 있지 않습니다/);
 assert.match(missing.diagnosis.join(' '),/무정차·승차거부/);
 assert.match(missing.complaintResult.finding.body,/운행 기록이 없어/);
 assert.equal(missing.complaintResult.evidence,undefined);
 assert.doesNotMatch(JSON.stringify(missing.complaintResult),/get_transit_evidence|미확인 항목|취약 원인/);
 const withTime=answer({...input,time:'13:25'},{type:'headway'});
 assert.equal(withTime.complaintResult.context.find(row=>row.label==='발생 시각').value,'13:25');
 assert.equal(withTime.complaintResult.context.find(row=>row.label==='조회 시간대').value,'12:00~18:00');
 for(const time of [null,'',undefined])assert.ok(!answer({...input,time},{type:'headway'}).complaintResult.context.some(row=>row.label==='발생 시각'));
 const collectionError=answer({routeId:'241244013',date:'2026-11-11',sequence:67,stopId:'233000208'},{type:'headway'});
 assert.equal(collectionError.results[0].data.observations.total,0);
 assert.match(collectionError.complaintResult.finding.body,/해당 날짜·정류장의 자료 수집 중 오류/);
 assert.doesNotMatch(collectionError.complaintResult.finding.body,/시간대의.*수집.*오류/);
 for(const type of ['headway','no_stop','info','driver','fare','capacity','facility','other']){
  const result=answer(input,{type});assert.equal(result.classification.type,type);assert.ok(result.diagnosis[1].length>20);
  assert.ok(result.complaintResult.guidance.items.length>=2&&result.complaintResult.guidance.items.length<=3);
  if(['driver','fare','capacity','facility','other'].includes(type))assert.equal(result.complaintResult.evidence,undefined);
 }
 const generic=answer({...input,text:'정류장 이용에 관한 건의가 있습니다.'},{type:'other'}).complaintResult;
 assert.doesNotMatch(JSON.stringify(generic),/유실물|물품|두고 내린/);
 const lost=answer({...input,text:'버스에 우산을 두고 내렸습니다.'},{type:'other'}).complaintResult;
 assert.match(lost.summary,/유실물/);
 assert.match(lost.guidance.items.join(' '),/물품의 특징/);
 for(const patch of [{routeId:'999999999'},{stopId:'999999999'},{sequence:999},{date:'2026-02-30'},{startHour:18,endHour:12},{endHour:99},...['24:00','12:99','7:30',0,{}].map(time=>({time}))])assert.throws(()=>answer({...input,...patch},{type:'other'}));
 console.log('PASS: 8 complaint types, passenger guidance, selected-day observation times, missing records vs collection errors, generic vs lost-property help, occurrence-time validation (read-only database).');
}finally{db.close();}
