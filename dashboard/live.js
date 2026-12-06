(() => {
  'use strict';
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  function start(){
    const evidence=document.getElementById('evidence');if(!evidence)return;
    const card=node('section',null,'card evidence-card');card.id='route-live-service';card.append(node('h3','공통 노선 DB와 실시간 도착예측'));
    const message=node('p','로컬 서비스 상태를 확인합니다.','meta'),status=node('p',null,'meta'),fields=node('div',null,'fields');card.append(message,status,fields);
    const route=node('select'),stop=node('select'),date=node('input');date.type='date';date.value='2026-11-24';
    for(const [label,input] of [['노선',route],['정류장·경유 순번',stop],['과거 관측 운행일',date]]){const l=node('label',label);l.append(input);fields.append(l);}
    const actions=node('div',null,'actions'),query=node('button','지금 도착예측 조회'),history=node('button','과거 관측 조회');query.type=history.type='button';const auto=node('input');auto.type='checkbox';auto.checked=false;auto.id='live-auto-refresh';const autoLabel=node('label','60초 자동 갱신(이 탭 표시 중)');autoLabel.prepend(auto);actions.append(query,history,autoLabel);card.append(actions);
    const result=node('div');result.setAttribute('aria-live','polite');card.append(result,node('p','도착예측은 조회 버튼 또는 선택한 60초 자동 갱신으로 수집합니다. 기본 자동 갱신은 꺼져 있습니다. 같은 정류장·노선·순번은 최소 30초 간격, 수집 후 60초 유효기간을 적용합니다. 과거 출발 기록과 예측을 구분하며, 예측 없음은 미운행 확정이 아닙니다.','meta'));
    const source=node('a','GBIS 도착정보 공식 매뉴얼');source.href='https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival';source.target='_blank';source.rel='noopener noreferrer';card.append(source);evidence.append(card);
    let snapshot=null;
    const errorLabels={missing_api_key:'서버 API 키 미설정',local_daily_limit:'로컬 일일 호출 한도 도달',upstream_non_json:'제공 API가 JSON 형식으로 응답하지 않았습니다.',network_EACCES:'이 실행환경에서 외부 API 네트워크 접근이 거부되었습니다(EACCES).',network_or_timeout:'네트워크 오류 또는 응답 시간 초과'};
    async function api(url,options){const response=await fetch(url,options);if(!response.ok)throw new Error('service');return response.json();}
    function table(headers,rows){const wrap=node('div',null,'table-wrap'),t=node('table'),thead=node('thead'),tr=node('tr');headers.forEach(h=>tr.append(node('th',h)));thead.append(tr);const body=node('tbody');for(const cells of rows){const line=node('tr');cells.forEach(c=>line.append(node('td',c==null?'미확인':String(c))));body.append(line);}t.append(thead,body);wrap.append(t);return wrap;}
    function url(){const option=stop.selectedOptions[0];return '/api/live?routeId='+encodeURIComponent(route.value)+'&stationId='+encodeURIComponent(option?.dataset.station||'')+'&sequence='+encodeURIComponent(stop.value);}
    function drawLive(){if(!snapshot)return;result.replaceChildren();const stale=!snapshot.expires_at||Date.parse(snapshot.expires_at)<Date.now();const labels={ready:'도착예측 수신',no_prediction:'도착예측 없음',not_collected:'아직 조회하지 않음',error:'조회 실패',unavailable:'조회 불가'};
      result.append(node('p',(labels[snapshot.status]||snapshot.status)+(stale&&snapshot.status==='ready'?' · 유효기간 경과(오래된 예측)':''),stale?'notice warning':'notice'));
      if(snapshot.error_code)result.append(node('p',errorLabels[snapshot.error_code]||'제공 API 결과: '+snapshot.error_code,'meta'));
      if(snapshot.rate_limited)result.append(node('p','재조회 제한: '+snapshot.retry_after_seconds+'초 후 다시 조회할 수 있습니다.','meta'));
      for(const [label,value] of [['제공처 정보요청 시각',snapshot.generated_at],['서버 수집 시각',snapshot.collected_at],['예측 유효 시각',snapshot.expires_at]])result.append(node('p',label+' · '+(value||'미확인'),'meta'));
      if(snapshot.items?.length&&snapshot.status!=='ready')result.append(node('p','마지막 성공 시점의 오래된 예측입니다. 현재 도착예측으로 사용하지 마세요.','notice warning'));
      if(snapshot.items?.length)result.append(table(['노선','방향 종점','첫 버스(분 후)','다음 버스(분 후)','첫 버스 잔여석','다음 버스 잔여석','첫 버스 혼잡도','다음 버스 혼잡도'],snapshot.items.map(i=>[i.route_name||i.route_id,i.destination||'미확인',i.first_minutes,i.second_minutes,i.first_remaining_seats,i.second_remaining_seats,({1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'})[i.first_crowding],({1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'})[i.second_crowding]])));
      result.append(node('p','잔여석·혼잡도는 제공 대상 차량의 조회 시점 정보입니다. 정류장 도착 시의 좌석이나 승차를 보장하지 않습니다. 정류장 대기인원은 미확인입니다.','meta'));
      result.append(node('p','화면 표시 갱신 '+new Date().toLocaleTimeString('ko-KR')+' · 도착예측은 실제 대기시간 관측값이 아닙니다.','meta'));
    }
    async function loadStops(){snapshot=null;result.replaceChildren();const data=await api('/api/stops?routeId='+encodeURIComponent(route.value));stop.replaceChildren();for(const s of data.items.filter(s=>s.boardable)){const o=node('option',s.stop_sequence+' · '+s.name+' · '+s.direction);o.value=s.stop_sequence;o.dataset.station=s.stop_id;stop.append(o);}query.disabled=history.disabled=!stop.options.length;}
    route.addEventListener('change',()=>loadStops().catch(()=>message.textContent='정류장 자료 조회에 실패했습니다.'));
    stop.addEventListener('change',()=>{snapshot=null;result.replaceChildren();});
    query.onclick=async()=>{query.disabled=true;result.replaceChildren(node('p','공식 API 응답을 기다립니다.'));try{snapshot=await api(url(),{method:'POST'});drawLive();}catch{result.replaceChildren(node('p','로컬 서비스에 연결할 수 없습니다. 서버 실행 상태를 확인해 주세요.','notice warning'));}finally{query.disabled=false;}};
    history.onclick=async()=>{history.disabled=true;snapshot=null;try{const data=await api('/api/observations?routeId='+encodeURIComponent(route.value)+'&sequence='+encodeURIComponent(stop.value)+'&date='+encodeURIComponent(date.value));result.replaceChildren(node('p','과거 관측 '+data.total+'건 · 조회 상태 '+(data.coverage.map(c=>c.status).join(', ')||'별도 조회 상태 미확보')+' · 화면은 최대 50건 표시'));if(data.items.length)result.append(table(['운행일','순번','실제 도착','실제 출발'],data.items.slice(0,50).map(i=>[i.service_date,i.stop_sequence,i.arrival_time,i.departure_time])));result.append(node('p',data.note,'meta'));}catch{result.replaceChildren(node('p','과거 관측 조회에 실패했습니다.','notice warning'));}finally{history.disabled=false;}};
    async function initialize(){query.disabled=history.disabled=true;
      if(location.protocol==='file:'){message.textContent='실시간·공통 DB는 로컬 서버에서 사용합니다. 저장소 루트에서 node dashboard/service/server.cjs를 실행한 뒤 http://127.0.0.1:8765/dashboard/에 접속해 주세요. 정적 분석 탭은 파일에서도 사용할 수 있습니다.';return;}
      try{const s=await api('/api/status');message.textContent='공통 DB: 노선 '+s.counts.routes+'개 · 경유 순번 '+s.counts.route_stops+'개 · 관측 이벤트 '+s.counts.observations.toLocaleString('ko-KR')+'건';status.textContent='DB 생성 '+s.built_at+' · 자료 버전 '+s.version.slice(0,12)+' · 실시간 인증키 '+(s.live.configured?'설정됨':'미설정')+' · 과거 자료는 자동으로 최신화되지 않습니다.';const data=await api('/api/routes');route.replaceChildren();for(const r of data.items){const o=node('option',r.name+' · '+r.route_id);o.value=r.route_id;route.append(o);}route.value='233000378';await loadStops();}catch{message.textContent='현재 서버는 공통 DB API를 제공하지 않습니다. node dashboard/service/server.cjs로 실행해 주세요.';}
    }
    initialize();setInterval(()=>{if(snapshot)drawLive();},5000);let failures=0;auto.onchange=()=>{failures=0;};setInterval(async()=>{if(!auto.checked||document.hidden||evidence.hidden||query.disabled||!stop.options.length)return;await query.onclick();if(snapshot?.status==='error'||snapshot?.status==='unavailable')failures++;else failures=0;if(failures>=3){auto.checked=false;message.textContent='3회 연속 조회 실패로 자동 갱신을 중지했습니다. 연결 상태를 확인한 뒤 다시 선택해 주세요.';}},60000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
