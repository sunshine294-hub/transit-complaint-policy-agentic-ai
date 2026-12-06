/* Shared browser views for the deterministic H404 comparison engine. */
(() => {
'use strict';
const engine=globalThis.H404Mobility;
if(!engine||!globalThis.H404_DATA)return;
const form=document.getElementById('mobility-form'),panel=document.getElementById('mobility-result');
const get=(name)=>form.elements.namedItem(name);
const num=value=>Number.isFinite(value)?value.toFixed(1):'미확인';
const minutes=value=>Number.isFinite(value)?num(value)+'분':'미확인';
const yen=value=>Number.isFinite(value)?Math.round(value).toLocaleString('ko-KR')+'원':'미확인';
const clock=value=>Number.isFinite(value)?analysis.toClock(value):'미확인';
let latest=null,reviewRows=[],ranked=[];
const storageNotice='공통 DB 서버로 연결하면 계산 입력·결과와 검토대장 원문이 이 PC의 SQLite에 저장됩니다. 식별정보를 입력하지 마세요. 파일·정적 서버에서는 화면의 임시 기록만 사용합니다.';
const mobilityStorage=element('p',storageNotice,'meta'),reviewStorage=element('p',storageNotice,'meta');mobilityStorage.setAttribute('role','status');reviewStorage.setAttribute('role','status');form.append(mobilityStorage);
async function persistRecord(endpoint,payload,statusNode){
 if(location.protocol==='file:'){statusNode.textContent='파일 실행: DB 저장 없이 임시 결과로 유지합니다.';return;}
 try{
  const statusResponse=await fetch('/api/status',{signal:AbortSignal.timeout(3000)});
  if(!statusResponse.ok)throw new Error('not-connected');
  const service=await statusResponse.json();if(!service.version||!service.counts)throw new Error('not-connected');
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
  if(!response.ok){statusNode.textContent='DB 저장 실패('+response.status+'). 화면 결과는 유지됩니다.';return;}
  const saved=await response.json();statusNode.textContent='로컬 DB 저장 완료 · 기록 '+saved.id+' · '+(saved.created_at||'시각 미확인')+' · 입력 원문도 이 PC에 보관됩니다.';
 }catch{statusNode.textContent='공통 DB 연결을 확인할 수 없어 화면의 임시 결과로 유지합니다. 로컬 서버 연결 후 다시 계산하거나 검토해 주세요.';}
}
function download(filename,text,type='text/plain;charset=utf-8'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['\ufeff',text],{type}));a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const csv=rows=>rows.map(row=>row.map(v=>{let text=String(v??'미확인');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';}).join(',')).join('\r\n');
function calculate(event,persist=false){
 event?.preventDefault();if(!form.reportValidity())return;
 const input={...Object.fromEntries(new FormData(form)),day:'saturday'};
 latest=engine.compare(data,input);panel.replaceChildren();
 const section=element('section',null,'card');section.append(element('h3','동일 출발 조건 · 모형 시간 비교'));
 section.append(element('p','보행 입력 '+input.access+' + '+input.egress+'분 · '+input.time+' 출발 · 토요일 · '+(input.direction==='up'?'바이오단지 → 수원역':'수원역 → 바이오단지'),'pill'));
 section.append(table(['안','정류장 대기','탑승','총이동','목적지 도착','S0 대비 대기 감소','S0 대비 총시간 감소','택시보다 더 걸림','버스/택시 시간비'],latest.scenarios.map(r=>[r.scenario,r.status==='ready'?minutes(r.wait):r.reason,minutes(r.ride),minutes(r.total),clock(r.arrival),r.waitReduction.minutes===null?'미확인':minutes(r.waitReduction.minutes)+(r.waitReduction.percent===null?' · 감소율 미산출':' · '+num(r.waitReduction.percent)+'%'),r.reduction.minutes===null?'미확인':minutes(r.reduction.minutes)+(r.reduction.percent===null?' · 감소율 미산출':' · '+num(r.reduction.percent)+'%'),minutes(r.extraVsTaxi),Number.isFinite(r.timeRatio)?num(r.timeRatio)+'배':'미확인'])));
 section.append(element('p','총이동 = 출발 보행 + 정류장 대기 + 중앙 운행시간 + 도착 보행. 음수 감소는 악화입니다. S0 총시간이 0이면 감소율을 계산하지 않습니다. 좌석·만차로 인한 추가 대기와 환승은 이 종점 간 계산에 포함되지 않습니다.','meta'));
 section.append(table(['택시 비교 항목','값'],[['호출 대기',minutes(latest.taxi.wait)],['주행시간',minutes(latest.taxi.ride)],['접근·하차 이동',minutes(latest.taxi.access)],['택시 총시간',minutes(latest.taxi.total)],['차량당 총요금',yen(latest.taxi.fare)],['동행 인원',latest.taxi.people??'미확인'],['택시 1인 분담금',yen(latest.taxi.perPerson)],['버스 1인 요금',input.busFare===''?'미확인':yen(Number(input.busFare))],['택시−버스 1인 비용',yen(latest.taxi.extraCostPerPerson)]]));
 section.append(element('p','택시 값은 사용자 입력 견적입니다. 출처 '+(input.taxiSource||'미입력')+' · 조회시각 '+(input.taxiAt||'미입력')+'. 호출 대기·주행·접근 중 하나라도 미입력이면 택시 총시간을 미확인으로 둡니다. 택시 비용은 동행 인원으로 균등 분담한 비교이며 지원제도 요금과 구분합니다.','meta'));
 section.append(element('h3','다른 출발 시각 · S0'));
 section.append(table(['희망 시각 변화','정류장 대기','총이동','목적지 도착'],latest.otherTimes.map(r=>[(r.offset>0?'+':'')+r.offset+'분',r.status==='ready'?minutes(r.wait):r.reason??'날짜 범위 밖',minutes(r.total),clock(r.arrival)])));
 section.append(element('h3','고정 시각 표본 · 05:00~23:00, 30분 간격'));
 const samples=engine.sample(data,input);
 section.append(table(['안','전체 표본','탑승 가능','남은 편 없음','미판정','평균 대기','평균 총시간'],samples.map(r=>[r.id,r.samples,r.served,r.failed,r.unknown,minutes(r.meanWait),minutes(r.meanTotal)])));
 section.append(element('p','37개 표본에 같은 가중치를 사용했습니다. 평균은 탑승 가능한 표본만의 값이므로 실패 건수를 함께 비교해 주세요. 실제 수요의 이동 실패율이나 무작위 도착 평균 대기를 뜻하지 않습니다.','meta'));
 section.append(sourceNote('시간표는 캡스톤 토요일 S0·S4·S6 모형, 운행시간은 기존 방향·시간대 중앙값입니다. 모형과 게시 막차는 다르며 운영 제약을 충족하지 못할 수 있습니다.',data.model.reportFile,'토요일 모형 출처'),link('기관용 운영 제약 확인','#agency'));
 panel.append(section);document.getElementById('mobility-csv').disabled=false;if(persist)persistRecord('/api/scenario-runs',{kind:'h404_mobility',simulated:true,inputs:input,result:latest},mobilityStorage);
}
form.addEventListener('submit',event=>calculate(event,true));form.addEventListener('input',()=>{latest=null;panel.replaceChildren(element('p','조건이 변경되었습니다. 다시 비교해 주세요.','notice'));document.getElementById('mobility-csv').disabled=true;});
document.getElementById('mobility-rider').onclick=()=>{
 if(!latestCase?.details){panel.replaceChildren(element('p','먼저 이용자 진단에서 종점 간 이동과 출발 가능 시각을 입력해 주세요.','notice'));return;}
 const d=latestCase.details;
 const dir=d.origin==='233000297'&&d.destination==='201000592'?'up':d.origin==='201000592'&&d.destination==='233000295'?'dn':null;
 if(d.day!=='saturday'||!dir||!d.departure){panel.replaceChildren(element('p','토요일 종점 간 이동과 출발 가능 시각이 있어야 같은 조건을 가져올 수 있습니다.','notice'));return;}
 get('direction').value=dir;get('time').value=d.departure;calculate(null,true);
};
document.getElementById('mobility-csv').onclick=()=>{if(!latest)return;download('H404_이동비교.csv',csv([['자료구분','토요일 모형 / 택시 사용자 입력'],['입력조건',JSON.stringify(latest.input)],['안','대기분','탑승분','총시간분','S0대비감소분','감소율%','택시대비추가분'],...latest.scenarios.map(r=>[r.scenario,r.wait,r.ride,r.total,r.reduction.minutes,r.reduction.percent,r.extraVsTaxi]),['택시합계분',latest.taxi.total],['택시1인비용원',latest.taxi.perPerson],['택시−버스1인비용원',latest.taxi.extraCostPerPerson]]),'text/csv;charset=utf-8');};
const rf=document.getElementById('review-form'),sf=document.getElementById('review-settings'),rp=document.getElementById('review-result');
rf.append(reviewStorage);
const rv=name=>rf.elements.namedItem(name);
rv('issue').replaceChildren(...globalThis.H404Complaints.TYPES.map(({id,label})=>option(label,id)));
function renderReview(event){event?.preventDefault();if(!sf.reportValidity())return;const s=Object.fromEntries(new FormData(sf));try{ranked=engine.prioritize(reviewRows,s.mode,s);}catch(e){rp.replaceChildren(element('p',e.message,'notice warning'));return;}
 rp.replaceChildren();
 rp.append(element('p','가중 점수 = 기초 점수 × 거리 가중치. 단거리 강조는 max(1, 기준거리/이동거리), 장거리 강조는 max(1, 이동거리/기준거리)에 상한을 적용합니다. 0km는 단거리 계산에서 0.1km로 다룹니다. 거리 미확인은 가중 대안에서 미판정입니다. 같은 점수는 공동 순위입니다.','meta'));
 if(!ranked.length){rp.append(element('p','검토 항목을 추가해 주세요.','empty'));return;}
 const ordered=[...ranked].sort((a,b)=>(a.weightedRank??Infinity)-(b.weightedRank??Infinity)||a.index-b.index);
 rp.append(table(['항목·유형','기초점수','거리 km','가중치','가중점수','가중 전→후 순위','판단 점검','검토상태','관리'],ordered.map(r=>[r.label+' · '+r.issueLabel,num(r.score),num(r.distance),num(r.weight),num(r.weighted),(r.scoreRank??'미판정')+' → '+(r.weightedRank??'미판정'),r.mismatch,r.review,'삭제: 아래 버튼'])));
 const buttons=element('div',null,'actions');for(const row of ordered){const button=element('button',row.label+' 삭제','secondary');button.type='button';button.onclick=()=>{reviewRows=reviewRows.filter(r=>r.id!==row.id);renderReview();};buttons.append(button);}rp.append(buttons);
 document.getElementById('review-csv').disabled=!ranked.length;document.getElementById('review-report').disabled=!ranked.length;
}
rf.onsubmit=event=>{event.preventDefault();if(!rf.reportValidity())return;const input=Object.fromEntries(new FormData(rf)),score=Number(input.score),threshold=Number(input.threshold);const high=score>=threshold;const mismatch=input.experience==='unknown'?'체감 미확인':(input.experience==='high')!==high?'불일치 · 기준·자료·개인상황 검토':'일치 · 적용범위 확인';reviewRows.push({...input,id:Date.now().toString(36)+'_'+reviewRows.length,issueLabel:globalThis.H404Complaints.TYPES.find(t=>t.id===input.issue)?.label??'미분류',mismatch});renderReview();persistRecord('/api/reviews',{simulated:true,items:ranked,settings:Object.fromEntries(new FormData(sf))},reviewStorage);};
sf.onsubmit=event=>{renderReview(event);if(sf.checkValidity())persistRecord('/api/reviews',{simulated:true,items:ranked,settings:Object.fromEntries(new FormData(sf))},reviewStorage);};
document.getElementById('review-current').onclick=()=>{const af=document.getElementById('agency-complaint'),inputs=Object.fromEntries(new FormData(af));const assessed=globalThis.H404Complaints.assess(data,inputs);if(assessed.absolute.score==null){rp.replaceChildren(element('p','현재 민원의 토요일 모형 점수를 확인할 수 없습니다.','notice'));return;}rv('label').value=(assessed.band?.label??'현재 민원')+' 모형';rv('score').value=assessed.absolute.score.toFixed(1);rv('issue').value=assessed.issue.id||'other';rv('note').value='토요일 시간대 전체 모형 평균 · 개인 점수와 구분';};
function reviewExport(){return [['자료구분','입력 검토대장 · 비공식 우선순위'],['거리설정',JSON.stringify(Object.fromEntries(new FormData(sf)))],['검토ID','항목','유형','기초점수','OD km','가중치','가중점수','가중전순위','가중후순위','체감','판단기준','불일치','검토상태','확인사항'],...ranked.map(r=>[r.id,r.label,r.issueLabel,r.score,r.distance,r.weight,r.weighted,r.scoreRank,r.weightedRank,r.experience,r.threshold,r.mismatch,r.review,r.note])];}
document.getElementById('review-csv').onclick=()=>download('H404_비식별검토.csv',csv(reviewExport()),'text/csv;charset=utf-8');
document.getElementById('review-report').onclick=()=>{const generated=new Date().toISOString();const report=['H404 기관 검토 보고서','생성 '+generated,'담당자 상태: 검토대장 각 항목 참조','입력 시나리오이며 실민원 접수통계나 정책 확정안이 아닙니다.','',...reviewExport().map(r=>r.join(' | ')),'','운영·해석 범위',analysis.compare(data).report,'','택시·다른 시간대 비교',latest?JSON.stringify(latest,null,2):'비교 미실행','', '추가 확인: 실제 배차·차량·기사 배정·비용, 미확보 수요, 정책 권역·자격·기간. 개인정보나 연락처는 저장 항목이 아닙니다.'];download('H404_기관검토보고서.txt',report.join('\n'));};
renderReview();calculate();
})();
