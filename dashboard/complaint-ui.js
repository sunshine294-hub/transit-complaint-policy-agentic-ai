(() => {
'use strict';
const $=id=>document.getElementById(id), form=$('agent-form');
if(!$('complaint-name'))return;
const KEY='manse.complaint.draft.v1',fields=['name','phone','date','period','time','route','stop','destination','address','email','job','day','origin-text','departure','destination-text','deadline','eligible','preference'];
let stops=[],routes=[],loadVersion=0;
const newIntakeId=()=>window.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
// Keep one ID per active draft; starting a new complaint leaves the previous saved draft intact.
let activeIntakeId=(()=>{try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(/^[a-z0-9-]{8,40}$/.test(saved?.intakeId||''))return saved.intakeId;}catch{}return newIntakeId();})();
const value=k=>$('complaint-'+k)?.value||'';
const text=(tag,content)=>{const n=document.createElement(tag);n.textContent=content;return n;};
const say=message=>{$('complaint-save-state').textContent=message;};
const chosen=k=>stops.find(s=>String(s.sequence)===value(k));
let documentUI=null;
if(window.createManseDocumentDownload){
 const box=text('section','');box.className='document-download';box.id='complaint-document';box.append(text('h3','제출용 민원 문서'));
 function field(label,key,kind='input'){const wrap=text('label',label),input=document.createElement(kind);input.id='complaint-'+key;if(kind==='input')input.type='text';wrap.append(input);box.append(wrap);return input;}
 const template=field('문서 양식','template','select');for(const [key,label]of [['general','일반 교통불편 민원 · 국민신문고 작성 항목'],['ombudsman','화성시 시민옴부즈만 · 고충민원 공식 서식 항목']])option(template,label,key);
 const templateNote=text('p','');templateNote.className='document-template-note';box.append(templateNote);
 field('주소 (문서 작성 시 필요)','address');const email=field('전자우편 (선택)','email');email.type='email';field('민원제목 (비우면 기본 제목)','title');const recipient=field('처리 희망기관','recipient');recipient.value='화성특례시';
 const notification=field('결과 통지방식','notification','select');for(const label of ['문자메시지','전자우편','서면','제출 시 선택'])option(notification,label,label);
 field('첨부 예정 자료명 (선택)','attachments','textarea');
 const official=text('div','');box.append(official);
 function officialField(label,key,kind='input'){const wrap=text('label',label),input=document.createElement(kind);input.id='complaint-'+key;wrap.append(input);official.append(wrap);return input;}
 officialField('피신청인 (옴부즈만 신청 대상 기관·부서)','respondent');officialField('소송·다른 불복구제절차 신청 여부 (직접 작성)','appeal','textarea');
 const consent=officialField('옴부즈만 조사 목적 개인정보 수집·이용 선택','official-consent','select');for(const [key,label]of [['pending','미선택 · 제출 전 확인'],['agree','동의'],['decline','비동의']])option(consent,label,key);
 const source=document.createElement('a');source.target='_blank';source.rel='noopener';
 function templateChanged(){official.hidden=template.value!=='ombudsman';recipient.disabled=!official.hidden;if(!official.hidden)recipient.value='화성시 시민옴부즈만';else if(recipient.value==='화성시 시민옴부즈만')recipient.value='화성특례시';templateNote.textContent=official.hidden?'국민신문고 공식 작성 항목을 반영한 작성본입니다. 고정된 정부 종이서식은 아닙니다.':'일반 단순민원은 옴부즈만 적용 대상이 아닙니다. 공식 HWP 항목·순서를 재구성한 PDF이며, 원본 고지사항과 별도 동의·서명을 확인해 주세요.';source.href=official.hidden?'https://www.epeople.go.kr/nep/gdnc/PttnUtilGdncContent.npaid':'https://www.hscity.go.kr/www/simin/ctznOmbudsman/reqstMinwon/reqstMinwon01.jsp';source.textContent=official.hidden?'국민신문고 공식 작성 항목 확인':'화성시 공식 서식과 적용 대상 확인';}
 templateChanged();template.addEventListener('change',templateChanged);box.append(source);
 box.append(text('p','제출용 PDF 작성 시 성명·연락처·주소가 필요합니다. 문서 생성 시 신청인 정보와 수정한 본문을 현재 로컬 서버에서 PDF 생성에만 사용하며 파일로 저장하지 않습니다. 외부 AI에는 신청인 정보 입력란을 보내지 않습니다.'));
 $('agent-draft-box').append(box);$('agent-draft-download').textContent='초안 TXT 저장';
 documentUI=window.createManseDocumentDownload({host:box,kind:'complaint',body:()=>{
  let content=$('agent-draft').value.trim();const split=content.indexOf('\n\n');if(content.startsWith('민원 초안 (공식 접수 전)\n')&&split>=0)content=content.slice(split+2);
  return {complaint:{template:value('template'),name:value('name'),phone:value('phone'),address:value('address'),email:value('email'),title:value('title'),recipient:value('recipient'),notification:value('notification'),content,date:value('date'),time:value('time'),routeName:routes.find(r=>r.id===value('route'))?.name||value('route'),stopName:chosen('stop')?.name||'',destinationName:chosen('destination')?.name||'',attachments:value('attachments'),respondent:value('respondent'),appealStatus:value('appeal'),officialConsent:value('official-consent')}};
 }});
 box.addEventListener('input',()=>documentUI.invalidate());box.addEventListener('change',()=>documentUI.invalidate());form.addEventListener('input',()=>documentUI.invalidate());form.addEventListener('change',()=>documentUI.invalidate());$('agent-draft').addEventListener('input',()=>documentUI.invalidate());
}
function context(){const date=value('date'),day=date?new Date(date+'T12:00:00').getDay():null,origin=chosen('stop'),destination=chosen('destination');return Object.fromEntries(Object.entries({routeId:value('route'),routeName:routes.find(r=>r.id===value('route'))?.name,date,dayType:day===null?undefined:day===0?'sunday':day===6?'saturday':'weekday',originSequence:origin?.sequence,originId:origin?.id,destinationSequence:destination?.sequence,destinationId:destination?.id,complaintTime:value('time'),experience:$('agent-message').value.trim()}).filter(([,v])=>v!==undefined&&v!==''));}
function alternatives(){const box=$('complaint-alternatives');if(!box)return;box.replaceChildren();const origin=chosen('stop'),dest=chosen('destination'),data=window.H404_DATA?.connections;if(!origin){const empty=text('div','');empty.className='complaint-empty';const icon=text('span','⇄');icon.setAttribute('aria-hidden','true');empty.append(icon,text('h4','대체노선 후보 확인'),text('p','노선과 출발·도착 정류장을 선택해 대체노선 후보를 확인하세요.'),text('small','운행 여부와 이용 조건은 자료에 따라 달라질 수 있습니다.'));box.append(empty);return;}
 const source=data?.routes||[],passing=source.filter(r=>r.name!==routes.find(x=>x.id===value('route'))?.name&&r.stops[origin.id]);
 const direct=dest?passing.filter(r=>r.stops[origin.id].some(a=>(r.stops[dest.id]||[]).some(b=>a<b))):[];
 box.append(text('h4',dest?'같은 정류장을 연결하는 후보':'이용 정류장 경유 노선'));
 if(direct.length)box.append(text('p',direct.map(r=>r.name).join(' · ')));
 else if(passing.length){box.append(text('p',(dest?'직통 후보는 확인되지 않았습니다. 출발 정류장 경유 노선: ':'경유 노선: ')+passing.map(r=>r.name).join(' · ')));}
 else box.append(text('p','보유한 경유 자료에서 대체노선을 확인하지 못했습니다. 대체노선이 없다는 의미는 아닙니다.'));
 if(dest&&!direct.length){const arrival=source.filter(r=>r.stops[dest.id]);if(arrival.length)box.append(text('p','도착 정류장 경유 노선: '+arrival.map(r=>r.name).join(' · ')));}
 box.append(text('small','보관된 H404 정류장 경유 자료를 비교한 후보입니다. 운행 방향·시간표·당일 운행과 환승 가능 여부를 확인해 주세요.'));
 if(data?.sourceFile){const a=text('a','경유 자료 출처');a.href=new URL(data.sourceFile,new URL('../dashboard/',location.href)).href;a.target='_blank';a.rel='noopener';box.append(a);}
}
function option(select,label,value){const n=text('option',label);n.value=value;select.append(n);}
function fillStops(){for(const key of ['stop','destination']){const select=$('complaint-'+key);select.replaceChildren();option(select,key==='stop'?'이용 정류장을 선택해 주세요':'도착 정류장 선택 (선택 사항)','');for(const s of stops)option(select,`${s.name} · ${s.direction==='up'?'상행':s.direction==='down'||s.direction==='dn'?'하행':s.direction||'방향 확인'} · ${s.sequence}번`,String(s.sequence));select.disabled=!stops.length;}alternatives();}
async function loadStops(){const version=++loadVersion,id=value('route');stops=[];fillStops();if(!id)return;try{const res=await fetch('/api/stops?routeId='+encodeURIComponent(id));if(!res.ok)throw Error();const body=await res.json();if(version!==loadVersion)return;stops=(body.items||[]).filter(s=>s.boardable).map(s=>({id:s.stop_id,sequence:s.stop_sequence,name:s.name,direction:s.direction}));}catch{if(version!==loadVersion)return;stops=id===window.H404_DATA?.route.id?window.H404_DATA.route.stops.filter(s=>s.boardable):[];}fillStops();}
const previousNew=$('agent-new').onclick;
function clearDocumentInputs(){documentUI?.invalidate();if(!documentUI)return;for(const key of ['address','email','title','attachments','respondent','appeal'])$('complaint-'+key).value='';$('complaint-official-consent').value='pending';$('complaint-template').value='general';$('complaint-recipient').value='화성특례시';$('complaint-template').dispatchEvent(new Event('change'));}
$('agent-new').onclick=()=>{activeIntakeId=newIntakeId();clearDocumentInputs();previousNew();form.reset();resetPlan();if($('complaint-journey-box'))$('complaint-journey-box').hidden=true;$('complaint-consent').checked=false;updateCount();loadStops();say('새 민원을 작성해 주세요. 기존 저장본을 지우려면 ‘저장한 초안 삭제’를 누르세요.');};
$('complaint-delete').onclick=()=>{try{localStorage.removeItem(KEY);activeIntakeId=newIntakeId();clearDocumentInputs();form.reset();resetPlan();$('complaint-consent').checked=false;previousNew();updateCount();loadStops();say('이 브라우저에 저장한 성명·연락처와 민원 초안을 삭제했습니다.');}catch{say('브라우저 저장소에 접근할 수 없어 삭제하지 못했습니다.');}};
function updateCount(){$('complaint-count').textContent=$('agent-message').value.length+' / 3,000';}
function syncDay(){const select=$('complaint-day');if(!select)return;const date=value('date'),day=date?new Date(date+'T12:00:00').getDay():null;select.value=day===null?'':day===0?'sunday':day===6?'saturday':'weekday';$('complaint-date').setCustomValidity?.('');}
function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function resetPlan(){$('complaint-date').value=today();syncDay();syncConsent();for(const id of ['complaint-diagnosis-panel','complaint-alternatives-panel','complaint-classified'])if($(id))$(id).hidden=true;}
if($('complaint-day')){$('complaint-day').title='요일을 바꾸면 해당 요일의 발생 일자를 확인해 주세요.';$('complaint-day').addEventListener('change',()=>{const date=value('date'),day=date?new Date(date+'T12:00:00').getDay():null,actual=day===null?'':day===0?'sunday':day===6?'saturday':'weekday',mismatch=value('day')!==actual;$('complaint-date').setCustomValidity?.(mismatch?'선택한 요일에 해당하는 발생 일자를 입력해 주세요.':'');if(mismatch){const details=$('complaint-date').closest?.('details');if(details)details.open=true;$('complaint-date').focus();say('선택한 요일에 해당하는 발생 일자를 확인해 주세요.');}});}
$('complaint-date').addEventListener('change',syncDay);
$('complaint-time').addEventListener('change',()=>{if(value('time'))$('complaint-period').value=periodOf(value('time'));});
form.addEventListener('invalid',event=>{const details=event.target.closest?.('details');if(details)details.open=true;},true);
$('agent-message').addEventListener('input',updateCount);
// 이름·연락처는 선택사항: 입력했을 때만 개인정보 동의를 보여주고 요구한다.
function syncConsent(){const section=$('complaint-consent-section');if(!section)return;const need=Boolean(value('name').trim()||value('phone').trim());section.hidden=!need;if(need){const details=section.closest?.('details.complaint-person-panel');if(details)details.open=true;}if(!need)$('complaint-consent').checked=false;}
for(const k of ['name','phone'])$('complaint-'+k).addEventListener('input',syncConsent);
// 노선·정류장을 고르지 않은 민원은 본문만 규칙 기반으로 분류해 유형·요약을 보여준다.
function renderTextResult(r){const box=$('agent-answer');box.replaceChildren();const card=text('div','');card.className='complaint-text-result';card.append(text('h3','자동 1차 분류: '+(r.label||'기타')),text('p',r.summary||''));if(r.location?.label&&r.location.precision!=='none')card.append(text('p','추정 위치: '+r.location.label+(r.location.precision==='stop'?'':' (본문에서 추정)')));card.append(text('small','민원 내용을 자동 분류한 결과로, 담당자 승인 전입니다. 아래 초안을 확인한 뒤 국민신문고·경기도 콜센터(120)·화성시 누리집에 직접 접수해 주세요.'));box.append(card);$('agent-result-state').textContent='민원 내용 확인 완료';$('agent-case').textContent=r.saved_id?'사례 '+r.saved_id:'새 사례';}
// 길찾기는 선택사항: 원할 때만 상위 화면의 길찾기를 연다. 같은 문서 안에서 이동해 작성 중인 내용을 유지한다.
const wantJourney=$('complaint-want-journey');if(wantJourney){wantJourney.addEventListener('change',()=>{$('complaint-journey-box').hidden=!wantJourney.checked;});}
const journeyOpen=$('complaint-journey-open');if(journeyOpen)journeyOpen.addEventListener('click',event=>{try{if(window.top!==window&&window.top.ManseAudience){event.preventDefault();window.top.location.hash='#workspace';}}catch{}});
$('complaint-route').addEventListener('change',()=>{previousNew();loadStops();});
for(const k of ['stop','destination'])$('complaint-'+k).addEventListener('change',alternatives);
form.onsubmit=async e=>{e.preventDefault();documentUI?.invalidate();if(!form.reportValidity())return;
 if(value('time'))$('complaint-period').value=periodOf(value('time'));
 const name=value('name').trim(),phone=value('phone').trim(),digits=phone.replace(/\D/g,'');
 if(phone&&(digits.length<9||digits.length>11)){say('연락 가능한 전화번호를 확인해 주세요.');$('complaint-phone').focus();return;}
 if((name||phone)&&!$('complaint-consent').checked){syncConsent();say('이름·연락처를 입력하셨다면 개인정보 수집·이용 동의가 필요합니다. 동의하지 않으시면 이름·연락처를 비워 주세요.');$('complaint-consent').focus?.();return;}
 for(const id of ['complaint-diagnosis-panel'])if($(id))$(id).hidden=false;
 if($('complaint-classified')){$('complaint-classified').replaceChildren();$('complaint-classified').hidden=true;}
 const draft={version:1,savedAt:new Date().toISOString(),consentedAt:new Date().toISOString(),...Object.fromEntries(fields.map(k=>[k,value(k).trim()])),message:$('agent-message').value.trim(),caseId:null,intakeId:activeIntakeId};
 try{localStorage.setItem(KEY,JSON.stringify(draft));}catch{say('브라우저 저장 공간에 초안을 저장하지 못했습니다. 저장 설정을 확인해 주세요.');return;}
 previousNew();alternatives();
 const headerLines=[['성명',name],['연락처',phone],['작성일',draft.date],['시간대',draft.period?($('complaint-period').selectedOptions[0]?.textContent||draft.period):''],['발생 시각',draft.time],['노선',draft.route?(routes.find(r=>r.id===draft.route)?.name||draft.route):''],['정류장',chosen('stop')?.name||''],['도착 정류장',chosen('destination')?.name||'']].filter(([,v])=>v).map(([k,v])=>k+': '+v);
 const draftText=`민원 초안 (공식 접수 전)\n${headerLines.join('\n')}\n\n${draft.message}`;
 $('agent-draft').value=draftText;
 const planLines=[['직업','job'],['출발지','origin-text'],['출발시간','departure'],['목적지','destination-text'],['희망 도착시간','deadline'],['행복택시 자격 (본인 입력·실제 자격 미검증)','eligible'],['추천 기준 (기록용)','preference']].filter(([,key])=>value(key)).map(([label,key])=>{const input=$('complaint-'+key);return label+': '+(input?.selectedOptions?.[0]?.textContent||value(key));});
 if(planLines.length)$('agent-draft').value+='\n\n[이동 계획 및 선택 조건]\n'+planLines.join('\n');
 $('agent-draft-box').hidden=false;
 say((name||phone?'성명·연락처와 동의 기록, ':'')+'민원 초안을 이 브라우저에 저장했습니다. 공식 민원 접수는 완료되지 않았습니다.');
 // Applicant identity stays in the browser. The server classifies complaint text without an external model.
 const c=context(),periods={early:[0,6],morning:[6,9],day:[9,12],afternoon:[12,18],evening:[18,21],night:[21,24]},hours=periods[draft.period],args={routeId:c.routeId,date:c.date,sequence:c.originSequence,...(hours?{startHour:hours[0],endHour:hours[1]}:{})};
 const controls=[...form.querySelectorAll('input,select,textarea'),$('complaint-delete')],priorDisabled=controls.map(n=>n.disabled);controls.forEach(n=>{n.disabled=true;});
 $('agent-submit').disabled=true;$('agent-new').disabled=true;$('agent-cancel').hidden=false;
 $('agent-result-state').textContent='민원 내용과 운행 자료를 확인하고 있습니다.';
 const controller=new AbortController();$('agent-cancel').onclick=()=>controller.abort();
 let latestDraftText=$('agent-draft').value;const rememberDraft=()=>{latestDraftText=$('agent-draft').value;};$('agent-draft').addEventListener('input',rememberDraft);
 // 제출 시점에 서버가 분류해 기관 민원 대장에 등록한다. 이름은 여기서 지우고 전화번호·전자우편은 서버가 한 번 더 지운다.
  const intakeText=name.length>=2?draft.message.split(name).join('○○○'):draft.message;
  try{const linked=Boolean(c.routeId&&c.originSequence!=null);const res=await fetch(linked?'/api/complaints/diagnose':'/api/complaints/classify',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({...(linked?{...args,time:draft.time,routeName:c.routeName,stopId:c.originId}:{date:draft.date,useModel:false}),text:intakeText,intake:true,intakeId:draft.intakeId})});if(!res.ok)throw Error('HTTP '+res.status);const body=await res.json();rememberDraft();if(linked)window.ManseAgentUI.render(body.answer);else renderTextResult(body);showClassification(body);$('agent-draft').value=latestDraftText;$('agent-draft-box').hidden=false;draft.caseId=body.saved_id||null;if(body.intake?.registered)say('민원을 '+(body.label||'')+' 유형으로 자동 1차 분류해 기관의 「새 민원 확인」에 미확인 상태로 '+(body.intake.created?'등록':'다시 반영')+'했습니다. 담당자가 검토·수정한 뒤 최종 승인합니다. 국민신문고 등 공식 접수는 아닙니다.');else if(body.intake?.locked)say('이미 담당자가 검토·승인한 민원이라 대장 내용은 바꾸지 않았습니다.');try{localStorage.setItem(KEY,JSON.stringify(draft));}catch{say('초안은 저장했지만 분석 사례 연결 정보는 저장하지 못했습니다.');}
 }catch(error){$('agent-result-state').textContent=error.name==='AbortError'?'근거 조회를 중단했습니다. 초안은 저장되어 있습니다.':'초안은 저장했습니다. 운행 자료를 불러오지 못했으니 연결 상태를 확인한 뒤 다시 시도해 주세요.';}
 finally{$('agent-draft').removeEventListener?.('input',rememberDraft);$('agent-draft').value=latestDraftText;$('agent-draft-box').hidden=false;controls.forEach((n,i)=>{n.disabled=priorDisabled[i];});$('agent-submit').disabled=false;$('agent-new').disabled=false;$('agent-cancel').hidden=true;}
};
// Residents need storage transparency, not an institutional reply template.
function showClassification(r){
 let box=$('complaint-classified');if(!r.saved_id){if(box)box.hidden=true;return;}
 if(!box){box=document.createElement('section');box.id='complaint-classified';box.className='complaint-storage';$('agent-draft-box').after(box);}
 const details=text('details','');details.append(text('summary','민원 지도에 저장된 정보'),text('p','민원 지도에는 자동 1차 분류 유형·요약·선택 정류장을 저장합니다. 기관 대장 등록에 성공하면 식별정보를 지운 민원 본문도 담당자 검토를 위해 서버에 저장합니다.'));
 box.replaceChildren(details);box.hidden=false;
}
const journeyLink=$('complaint-journey-link');
if(journeyLink)journeyLink.addEventListener('click',()=>{const c=context();try{sessionStorage.setItem('manse.journey.context.v1',JSON.stringify({routeId:c.routeId,date:c.date,complaintTime:c.complaintTime,originId:c.originId,destinationId:c.destinationId}));}catch{}});
window.ComplaintUI={context,alternatives};
const ready=(async()=>{try{const res=await fetch('/api/routes');if(!res.ok)throw Error();routes=(await res.json()).items.map(r=>({id:r.route_id,name:r.name}));}catch{routes=window.H404_DATA?[{id:window.H404_DATA.route.id,name:window.H404_DATA.route.name}]:[];}
 const select=$('complaint-route');select.replaceChildren();option(select,'노선번호를 선택해 주세요','');for(const r of routes)option(select,r.name,r.id);
 let saved;try{saved=JSON.parse(localStorage.getItem(KEY)||'null');}catch{}
 if(saved?.version===1){for(const k of fields)if(!['stop','destination'].includes(k)&&typeof saved[k]==='string'&&$('complaint-'+k))$('complaint-'+k).value=saved[k];await loadStops();for(const k of ['stop','destination'])$('complaint-'+k).value=saved[k]||'';$('agent-message').value=saved.message||'';$('complaint-consent').checked=false;say(value('name').trim()||value('phone').trim()?'저장한 초안을 불러왔습니다. 다시 저장하려면 개인정보 수집·이용에 동의해 주세요.':'저장한 초안을 불러왔습니다.');}
 if(!value('date'))$('complaint-date').value=today();
 syncDay();syncConsent();updateCount();alternatives();
})();
// 취약지도 격자·길찾기 경로에서 넘어온 조건(complaint-bridge.js)을 양식에 채운다. 성명·연락처·동의는 사용자가 직접 입력한다.
const BRIDGE_KEY='manse.complaint.context.v1';let lastIncoming=null;
function periodOf(time){const h=Number(String(time).slice(0,2));if(!Number.isInteger(h))return '';return h<6?'early':h<9?'morning':h<12?'day':h<18?'afternoon':h<21?'evening':'night';}
async function applyIncoming(ctx){
 if(!ctx||typeof ctx!=='object'||!ctx.id||ctx.id===lastIncoming)return;lastIncoming=ctx.id;await ready;documentUI?.invalidate();
 let lines=[];
 if(ctx.source==='journey'){
  const select=$('complaint-route');if(ctx.routeId&&[...select.options].some(o=>o.value===ctx.routeId)){select.value=ctx.routeId;await loadStops();}
  const pick=(key,id,seq)=>{const s=stops.find(x=>x.id===String(id)&&(seq==null||x.sequence===seq))||stops.find(x=>x.id===String(id));if(s)$('complaint-'+key).value=String(s.sequence);};
  pick('stop',ctx.originId,ctx.originSequence);pick('destination',ctx.destinationId,ctx.destinationSequence);
  if(/^\d{4}-\d{2}-\d{2}$/.test(ctx.date||''))$('complaint-date').value=ctx.date;if(/^\d{2}:\d{2}$/.test(ctx.time||'')){$('complaint-time').value=ctx.time;$('complaint-period').value=periodOf(ctx.time);}
  lines=['[길찾기 연계] '+(ctx.date||'')+' '+(ctx.time||'')+' '+(ctx.from||'출발지')+' → '+(ctx.to||'목적지')+' 이동',ctx.summary?'안내 경로: '+ctx.summary:''];
 }else if(ctx.source==='grid'){
  lines=['[취약지도 연계] '+(ctx.town?ctx.town+' ':'')+'격자 '+(ctx.gridId||''),ctx.summary?'판정: '+ctx.summary:'',...(ctx.reasons||[]).map(r=>'- '+r)];
 }else if(ctx.source==='buddy'){
  if(ctx.routeName){const select=$('complaint-route'),o=[...select.options].find(o=>o.textContent.trim().split(/\s/)[0]===ctx.routeName);if(o){select.value=o.value;await loadStops();}}
  if(/^\d{4}-\d{2}-\d{2}$/.test(ctx.date||''))$('complaint-date').value=ctx.date;if(/^\d{2}:\d{2}$/.test(ctx.time||'')){$('complaint-time').value=ctx.time;$('complaint-period').value=periodOf(ctx.time);}
  lines=['[버디 상담 연계] '+[ctx.date,ctx.time,ctx.routeName,ctx.from&&ctx.to?ctx.from+' → '+ctx.to:ctx.from].filter(Boolean).join(' '),...String(ctx.summary||'').split('\n').slice(1)];
 }else return;
 const block=lines.filter(Boolean).join('\n'),box=$('agent-message');if(!box.value.includes(lines[0]))box.value=(box.value.trim()?box.value.trim()+'\n\n':'')+block;
 if($('complaint-origin-text')&&ctx.from)$('complaint-origin-text').value=ctx.from;if($('complaint-destination-text')&&ctx.to)$('complaint-destination-text').value=ctx.to;if($('complaint-departure')&&ctx.time)$('complaint-departure').value=ctx.time;
 syncDay();box.focus?.();box.setSelectionRange?.(box.value.length,box.value.length);updateCount();alternatives();say(ctx.source==='journey'?'길찾기 경로의 노선·정류장·시각을 가져왔습니다. 불편 내용을 확인해 주세요.':'선택한 정보를 가져왔습니다. 민원 내용을 확인해 주세요.');
 try{if(typeof sessionStorage!=='undefined')sessionStorage.removeItem(BRIDGE_KEY);}catch{}
}
window.addEventListener?.('message',event=>{if(event.origin!==location.origin&&location.origin!=='null')return;if(event.data?.type==='manse.complaint.context')applyIncoming(event.data.context);});
try{const stored=typeof sessionStorage==='undefined'?null:JSON.parse(sessionStorage.getItem(BRIDGE_KEY)||'null');if(stored)applyIncoming(stored);}catch{}
window.ComplaintUI.applyIncoming=applyIncoming;
})();
