'use strict';
const T=require('../../vulnerability_map/complaint-types.js');
const {createDataTools}=require('./agent/data-tools.cjs');
const GUIDANCE={
 no_stop:'무정차·승차거부 여부는 정류장 통과 기록만으로 확정할 수 없습니다. 차량의 정차 여부와 당시 승차 의사를 확인할 자료가 필요합니다.',
 headway:'기다리신 시각과 실제 승차 시각을 함께 적어 주시면 배차·지연 문제를 확인하는 데 도움이 됩니다. 운행 기록이 없다는 이유만으로 결행으로 판정하지 않습니다.',
 info:'앱·전광판에 표시된 예정 시각과 실제 도착 시각을 나누어 적고, 가능하면 같은 시각의 화면을 첨부해 주세요.',
 driver:'발생 시각·진행 방향과 구체적인 언행 또는 운전 상황을 적어 주세요. 운행 시각 자료만으로 승무원의 행동을 확인할 수 없습니다.',
 fare:'승차·하차 정류장과 결제 시각, 청구 금액, 환승 여부를 적어 주세요. 개인 교통카드 거래 내역은 이 서비스에서 조회할 수 없습니다.',
 capacity:'탑승하지 못한 시각과 정류장·방향을 적어 주세요. 노선 전체 승객 집계로 해당 차량의 만석 여부를 확정할 수 없습니다.',
 facility:'시설 위치와 구체적인 불편 상황을 적고, 가능하면 사진을 첨부해 주세요. 현장 상태와 관리 주체는 별도 확인이 필요합니다.',
 other:'불편이 발생한 상황과 원하시는 처리 내용을 구체적으로 적어 주세요.'
};
const WRITING_HELP={
 no_stop:['버스가 지나간 시각과 기다리신 위치, 승차 의사를 표시한 상황을 적어 주세요.','기억하시는 차량 번호나 당시 사진·영상이 있으면 첨부해 주세요.','해당 차량의 정차 여부와 통과 경위를 확인해 달라고 요청해 주세요.'],
 headway:['기다리기 시작한 시각과 실제 승차 시각을 적어 주세요. 타지 못했다면 기다린 종료 시각을 적어 주세요.','예정 시각을 보신 시간표나 앱 화면이 있으면 함께 첨부해 주세요.','해당 시간대의 실제 운행 여부와 지연 사유를 확인해 달라고 요청해 주세요.'],
 info:['이용한 앱·전광판 이름, 확인 시각과 표시된 도착 예정 시간을 적어 주세요.','실제 도착 시각 또는 도착하지 않아 기다림을 마친 시각을 적고, 당시 화면이 있으면 첨부해 주세요.','표시 내용과 실제 운행이 달랐던 이유를 확인해 달라고 요청해 주세요.'],
 driver:['발생 시각과 기억하시는 차량 번호, 구체적인 언행·운전 상황을 적어 주세요.','당시 자료나 피해 내용이 있으면 함께 정리해 주세요.','해당 상황의 확인과 재발 방지 조치를 요청해 주세요.'],
 fare:['승하차 정류장과 결제 시각, 청구 금액, 환승 여부를 적어 주세요.','결제 내역을 첨부할 때는 카드 번호 등 개인정보를 가려 주세요.','청구 내역 확인과 과다 청구 시 환불 방법을 안내해 달라고 요청해 주세요.'],
 capacity:['혼잡하거나 탑승하지 못한 시각과 장소, 반복되는 요일·시간대를 적어 주세요.','노선 신설·변경 요청이라면 필요한 출발지·도착지와 이용 시간대를 적어 주세요.','겪으신 불편에 맞춰 배차 조정이나 이용 가능한 대체 경로를 검토해 달라고 요청해 주세요.'],
 facility:['문제가 있는 정류장 시설 또는 차량 설비와 구체적인 불편을 적어 주세요.','시설 위치를 알 수 있는 사진이나 차량 번호가 있으면 함께 첨부해 주세요.','점검·보수 가능 여부와 처리 일정을 안내해 달라고 요청해 주세요.'],
 other:['발생 상황과 실제로 겪으신 불편을 구체적으로 적어 주세요.','확인에 도움이 되는 자료가 있으면 첨부하고, 원하시는 처리 내용을 적어 주세요.']
};
const LIMITS={no_stop:'무정차·승차거부가 있었는지',headway:'지연·결행이 있었는지',info:'도착정보 오류가 있었는지',driver:'당시 언행·운전 상황을',fare:'청구 금액·환승 적용 여부를',capacity:'개별 차량의 혼잡도나 증차 필요성을',facility:'당시 시설 상태를',other:'민원에서 제기하신 상황을'};
function passengerResult({body,type,route,stop,date,period,obs}){
 const lost=type.id==='other'&&T.BY_ID.get('other').re.test(String(body.text||''));
 const direction={up:'상행',down:'하행',dn:'하행'}[stop.direction]||'방향 확인 필요';
 const context=[{label:'발생일',value:date},...(body.time?[{label:'발생 시각',value:body.time}]:[]),...(period?[{label:'조회 시간대',value:period}]:[]),{label:'노선',value:route.name.replace(/번$/, '')+'번 버스'},{label:'정류장',value:stop.name},{label:'방향',value:direction}];
 const relevant=['no_stop','headway','info'].includes(type.id);
 const collectionError=obs.coverage.some(row=>row.status==='request_error');
 let finding;
 if(!relevant)finding={title:'내용 확인에 필요한 자료',body:`운행 시각 자료만으로는 ${LIMITS[type.id]} 확인할 수 없습니다. 아래 항목을 초안에 보완해 주세요.`};
 else if(obs.total)finding={title:'보관된 운행 기록을 확인했습니다',body:`선택하신 조건에 해당하는 정류장 기록이 있습니다. 이 기록만으로 ${LIMITS[type.id]} 확인할 수는 없습니다.`};
 else if(collectionError)finding={title:'운행 자료 수집 오류가 있습니다',body:`해당 날짜·정류장의 자료 수집 중 오류가 기록되어 있습니다. 선택하신 시간대의 기록도 없어 ${LIMITS[type.id]} 확인할 수 없습니다.`};
 else finding={title:'운행 여부를 확인할 자료가 없습니다',body:`선택하신 날짜·정류장·시간대의 운행 기록이 없어 ${LIMITS[type.id]} 확인할 수 없습니다.`};
 const result={summary:(lost?'유실물':type.id==='other'?'기타':type.label)+' 민원 작성 안내',context,finding,guidance:{title:lost?'유실물 문의에 적어 주세요':'초안에 보완하면 좋은 내용',items:lost?['승하차 시각·정류장과 기억하시는 차량 번호를 적어 주세요.','물품의 특징과 두고 내린 위치를 정리해 주세요.','해당 운수사에 유실물 보관 여부와 수령 방법을 문의해 주세요.']:WRITING_HELP[type.id]}};
 if(relevant&&obs.total){
  const items=obs.items.slice().sort((a,b)=>(a.departure_seconds??a.arrival_seconds)-(b.departure_seconds??b.arrival_seconds)).slice(0,8).map(row=>[row.arrival_time&&`도착 ${row.arrival_time}`,row.departure_time&&`출발 ${row.departure_time}`].filter(Boolean).join(' · ')).filter(Boolean);
  if(obs.total>8)items.push(`전체 ${obs.total}건 중 최대 8건을 표시했습니다.`);
  items.push('기록 수는 운행 횟수가 아니며, 수집되지 않은 운행이 있을 수 있습니다.');
  if(collectionError)items.push('해당 날짜·정류장의 일부 자료 수집 요청에서 오류가 기록되었습니다.');
  result.evidence={summary:'조회한 운행 기록 보기',items};
 }
 return result;
}
function createComplaintAnswer({db}){
 const tools=createDataTools({db});
 return function answer(body,classification){
  const routeId=String(body.routeId||''),sequence=Number(body.sequence),date=String(body.date||'');
  const route=db.prepare('SELECT name,source_id FROM routes WHERE route_id=?').get(routeId);
  if(!route||!Number.isInteger(sequence)||sequence<1)throw Object.assign(Error('route_and_stop_required'),{status:400});
  const stop=db.prepare('SELECT rs.stop_id,rs.stop_sequence,rs.boardable,rs.direction,s.name FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id=? AND stop_sequence=?').get(routeId,sequence);
  if(!stop?.boardable||String(body.stopId||'')!==stop.stop_id)throw Object.assign(Error('stop_not_on_route'),{status:400});
  const args={routeId,date,sequence};
  if(body.time!=null&&body.time!==''&&(typeof body.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time)))throw Object.assign(Error('invalid_occurrence_time'),{status:400});
  for(const key of ['startHour','endHour'])if(body[key]!=null){if(!Number.isInteger(body[key])||body[key]<0||body[key]>(key==='endHour'?48:47))throw Object.assign(Error('invalid_hour_range'),{status:400});args[key]=body[key];}
  const evidence=tools.get_transit_evidence.execute(args),obs=evidence.data.observations;
  const type=T.BY_ID.get(classification.type)||T.BY_ID.get('other');
  const period=args.startHour!=null&&args.endHour!=null?`${String(args.startHour).padStart(2,'0')}:00~${String(args.endHour).padStart(2,'0')}:00`:'';
  const complaintResult=passengerResult({body,type,route,stop,date,period,obs});
  const scope=complaintResult.context.map(row=>`${row.label}: ${row.value}`).join(' · ');
  const diagnosis=[`입력하신 내용은 ‘${type.label}’ 관련 문의로 분류했습니다.`,GUIDANCE[type.id]];
  if(obs.total)diagnosis.push(`선택한 조건에서 보관된 운행 관측 이벤트 ${obs.total}건을 확인했습니다. 이 건수는 정류장 운행 기록 수이며, 민원 발생 횟수나 확인된 결행 횟수가 아닙니다.`);
  else diagnosis.push('선택하신 날짜·정류장·시간대의 운행 관측 기록을 보유하고 있지 않습니다. 이 결과로 실제 미운행이나 민원 사실 여부를 판단할 수 없습니다.');
  const unknowns=['민원 내용은 이용자 진술이며 운수사 확인이나 공식 접수가 완료된 상태가 아닙니다.'];
  if(!obs.coverage.length)unknowns.push('선택일·정류장의 수집 상태 기록도 없어 미운행과 미수집을 구분할 수 없습니다.');
  const sourceIds=new Set([route.source_id,...obs.items.map(row=>row.source_id)]);
  evidence.sources=evidence.sources.filter(source=>sourceIds.has(source.id));
  return {status:'complete',complaintResult,conditions:[scope],diagnosis,alternatives:[`추가 확인이 필요한 자료: ${type.checks.join(' / ')}`,'작성한 초안에 발생 일시·정류장·방향과 요청 사항을 확인한 뒤, 필요하시면 국민신문고 또는 해당 운수사에 직접 제출해 주세요.'],evidence:[`운행 관측 조회 결과: ${obs.total}건 · ${obs.coverage.length?'조회 상태 기록 있음':'조회 상태 기록 미보유'}`],unknowns,results:[{tool:'get_transit_evidence',...evidence}],metrics:[],classification:{type:type.id,label:type.label}};
 };
}
module.exports={createComplaintAnswer};
