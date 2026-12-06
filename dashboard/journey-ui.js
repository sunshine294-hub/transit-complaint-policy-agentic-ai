(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const days = { weekday: '평일', saturday: '토요일', sunday: '일요일', holiday: '공휴일' };
  const minute = n => Number.isFinite(n) ? `${Math.round(n * 10) / 10}분` : '미확인';
  const clock = n => Number.isFinite(n) ? `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}` : '미확인';
  const value = (n, unit) => Number.isFinite(n) ? `${n.toLocaleString('ko-KR')}${unit}` : '미확인';
  const statuses = { ok: '경로 확인', ready: '경로 확인', unknown: '자료 부족으로 미판정', no_path: '확보된 자료에서 경로 없음', no_journey: '확보된 자료에서 경로 없음', unavailable: '자료 미확보' };
  let options = { stops: [], routes: [], dates: [] }, lastRequest = null, lastResult = null, refreshLive = () => {}, revision = 0;
  function invalidate() {
    revision++; lastRequest = lastResult = null; refreshLive = () => {};
    $('jp-copy').disabled = $('jp-agent').disabled = true; $('jp-context').value = ''; $('jp-copy-status').textContent = '';
    $('jp-results').replaceChildren(node('p', '이동 조건이 변경되었습니다. 경로와 요일 비교를 다시 눌러 주세요.', 'notice warning'));
    $('jp-comparison').replaceChildren(node('p', '변경된 조건으로 다시 조회해 주세요.', 'empty'));
    $('jp-map').replaceChildren(); $('jp-nearby').replaceChildren(); $('jp-map-key').textContent = '변경된 조건으로 다시 조회하면 도달 정류장을 표시합니다.';
    $('jp-live').replaceChildren(node('p', '변경된 접근 정류장으로 다시 조회해 주세요.', 'empty'));
    $('jp-supplement')?.replaceChildren(node('p', '변경된 조건으로 다시 조회해 주세요.', 'empty'));
  }
  function table(headers, rows) {
    const wrap = node('div', null, 'table-wrap'), t = node('table');
    const head = t.createTHead().insertRow();
    headers.forEach(label => { const cell = node('th', label); cell.scope = 'col'; head.append(cell); });
    const body = t.createTBody();
    rows.forEach(cells => { const row = body.insertRow(); cells.forEach(text => row.append(node('td', text ?? '미확인'))); });
    wrap.append(t); return wrap;
  }
  function kstNow() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16); }
  async function api(url, init) {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(120000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 400 ? (body.message || '입력 조건을 확인해 주세요.') : '경로 서비스 요청에 실패했습니다.');
    return body;
  }
  function stopName(id) { return options.stops.find(s => s.stop_id === id)?.name || id || '선택 위치'; }
  function setPoint(side, s) { if (!s) return; $(`jp-${side}-lat`).value = s.lat; $(`jp-${side}-lon`).value = s.lon; }
  function request() {
    const coordinate = side => {
      const lat = $(`jp-${side}-lat`).value, lon = $(`jp-${side}-lon`).value;
      if (!lat || !lon) throw new Error('출발지와 목적지 좌표를 입력해 주세요.');
      return { lat: Number(lat), lon: Number(lon) };
    };
    return { origin: coordinate('origin'), destination: coordinate('destination'), departureAt: $('jp-departure').value, walkMinutes: Number($('jp-walk').value), maxTransfers: Number($('jp-transfers').value), routeId: $('jp-route').value || null };
  }
  function gaps(values, limitations = []) {
    const box = $('jp-gaps'); box.replaceChildren();
    const list = node('ul'); [...new Set([...values, ...limitations])].forEach(text => list.append(node('li', text))); box.append(list);
  }
  function drawMap(result, input) {
    const svg = $('jp-map'); svg.replaceChildren();
    const nearby = result.nearbyStops || [], limit = $('jp-reach-limit').value;
    const reachable = (result.reachableStops || []).filter(s => limit === 'all' || (Number.isFinite(s.totalMinutes) && s.totalMinutes <= Number(limit)));
    const origin = { ...input.origin, label: '출발지' }, destination = { ...input.destination, label: '목적지' };
    const points = [origin, destination, ...nearby, ...reachable].filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!points.length) return;
    const minX = Math.min(...points.map(p => p.lon)), maxX = Math.max(...points.map(p => p.lon));
    const minY = Math.min(...points.map(p => p.lat)), maxY = Math.max(...points.map(p => p.lat));
    const project = p => [40 + ((p.lon - minX) / (maxX - minX || .001)) * 560, 335 - ((p.lat - minY) / (maxY - minY || .001)) * 285];
    function item(tag, attrs, text) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; svg.append(e); return e; }
    function stopCircle(p, attributes, label) {
      const circle = item('circle', { ...attributes, role: 'button', tabindex: '0', 'aria-label': `${label} · 출발지로 선택` });
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title'); title.textContent = label; circle.append(title);
      const choose = () => { setPoint('origin', p); $('jp-origin-stop').value = p.stop_id; invalidate(); $('jp-location-status').textContent = `${p.name} 정류장을 출발지로 선택했습니다. 경로와 요일 비교를 다시 눌러 주세요.`; };
      circle.addEventListener('click', choose); circle.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    }
    for (const p of reachable) { const [cx, cy] = project(p); stopCircle(p, { cx, cy, r: 3, fill: '#73a1cf' }, `${p.name} · 총 ${minute(p.totalMinutes)}`); }
    for (const p of nearby) { const [cx, cy] = project(p); stopCircle(p, { cx, cy, r: 5, fill: '#138569', stroke: '#fff', 'stroke-width': 1 }, `${p.name} · 도보 추정 ${minute(p.walkMinutes)}`); }
    for (const p of [origin, destination]) { const [cx, cy] = project(p); item('circle', { cx, cy, r: 8, fill: p === origin ? '#1853bf' : '#bf5c18', stroke: '#fff', 'stroke-width': 2 }); item('text', { x: Math.min(cx + 11, 570), y: Math.max(cy - 12, 20) }, p.label); }
    $('jp-map-key').textContent = `파랑: 출발지 · 주황: 목적지 · 초록: 도보 ${input.walkMinutes}분 이내 추정 ${nearby.length}개 · 연파랑: ${limit === 'all' ? '확보된 전체' : `총 ${limit}분 이내`} 관측 경로 도달 ${reachable.length}개 정류장${result.reachabilityScope === 'all_routes' ? ' · 전체 노선 대안 포함' : ''}. 도식 가로·세로 축척은 다릅니다.`;
    const details = node('details'), summary = node('summary', `접근 가능한 정류장 ${nearby.length}개 보기`); details.append(summary);
    details.append(table(['정류장', '도보 추정', '거리', '경유 노선'], nearby.map(s => [s.name, minute(s.walkMinutes), value(Math.round(s.distanceMeters), 'm'), (s.routes || []).map(r => r.name).join(', ') || '미확인'])));
    const reachDetails = node('details'); reachDetails.append(node('summary', `대중교통 도달 정류장 ${reachable.length}개 보기`));
    reachDetails.append(table(['정류장', '도착 시각', '총이동', '탑승 횟수'], reachable.map(s => [s.name, clock(s.arrivalSeconds), minute(s.totalMinutes), s.boardings])));
    $('jp-nearby').replaceChildren(details, reachDetails);
  }
  function renderComparison(comparison, routeId) {
    const box = $('jp-comparison'); box.replaceChildren();
    if (!comparison?.days?.length) { box.append(node('p', '비교 가능한 평일·주말 관측 자료가 부족합니다.', 'notice warning')); return; }
    const routeName = options.routes.find(r => r.route_id === routeId)?.name || routeId;
    box.append(node('p', `${routeId ? `선택 노선 ${routeName}` : '전체 노선'}의 동일 좌표·출발 시각을 비교한 과거 관측일 재생입니다. 요일 전체의 평균이나 현재 운행 보장은 아닙니다.`, 'meta'));
    box.append(node('p', `차이의 평일 기준일: ${comparison.baselineDate || '미확인'} · ${comparison.baselinePolicy || '비교 가능한 평일 관측'}. 추가 날짜는 H404만 수집된 날이 있어 날짜별 관측 범위가 다릅니다.`, 'meta'));
    box.append(table(['구분', '관측일', '관측 노선', '자료 판정', '총이동', '대기'], comparison.days.map(d => [days[d.dayType] || d.dayType, d.serviceDate || '미확인', value(d.observedRouteCount, '개'), statuses[d.status] || d.status, minute(d.totalMinutes), minute(d.waitMinutes)])));
    const weekday = comparison.days.find(d => d.serviceDate === comparison.baselineDate) || comparison.days.find(d => d.dayType === 'weekday');
    for (const d of comparison.days.filter(d => ['saturday', 'sunday'].includes(d.dayType))) {
      if (Number.isFinite(weekday?.totalMinutes) && Number.isFinite(d.totalMinutes)) {
        const total = d.totalMinutes - weekday.totalMinutes, wait = Number.isFinite(d.waitMinutes) && Number.isFinite(weekday.waitMinutes) ? d.waitMinutes - weekday.waitMinutes : null;
        box.append(node('p', `${d.serviceDate} ${days[d.dayType]} − ${weekday.serviceDate} 평일: 총이동 ${total >= 0 ? '+' : '−'}${minute(Math.abs(total))} · 대기 ${wait == null ? '미확인' : `${wait >= 0 ? '+' : '−'}${minute(Math.abs(wait))}`}`));
      }
    }
    if (!comparison.days.some(d => d.dayType === 'sunday')) box.append(node('p', '일요일은 비교할 관측 자료가 없어 미판정입니다.', 'meta'));
  }
  function renderLive(rows) {
    const box = $('jp-live'); box.replaceChildren();
    refreshLive = () => {};
    if (!rows?.length) { box.append(node('p', '현재 도착예측 대상 정류장이 없습니다.', 'empty')); return; }
    const select = node('select'); select.setAttribute('aria-label', '현재 도착예측 정류장과 노선');
    rows.forEach((r, i) => { const o = node('option', `${r.stop_name} · ${r.route_name} · 순번 ${r.stop_sequence}`); o.value = i; select.append(o); });
    const output = node('div'), button = node('button', '공식 예측 1회 조회', 'secondary'); button.type = 'button';
    const info = node('p', null, 'meta');
    function show() {
      const r = rows[Number(select.value) || 0];
      const stale = r.stale || !r.expires_at || Date.parse(r.expires_at) < Date.now();
      const state = { ready: '예측 수신', not_collected: '미수집', error: '조회 실패', no_prediction: '예측 없음', unavailable: '조회 불가' }[r.status] || r.status || '미수집';
      output.replaceChildren(node('p', `${r.stop_name} · ${r.route_name} · ${state}${stale && r.items?.length ? ' · 유효기간 경과: 현재 예측으로 사용할 수 없음' : ''}`, stale ? 'notice warning' : 'notice'));
      if (r.items?.length) output.append(table(['첫 버스(분 후)', '다음 버스(분 후)', '첫 버스 잔여석', '다음 버스 잔여석', '첫 버스 혼잡도', '다음 버스 혼잡도'], r.items.map(i => [value(i.first_minutes, '분'), value(i.second_minutes, '분'), value(i.first_remaining_seats, '석'), value(i.second_remaining_seats, '석'), ({1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'})[i.first_crowding] || '미확인', ({1:'여유',2:'보통',3:'혼잡',4:'매우혼잡'})[i.second_crowding] || '미확인'])));
      info.textContent = `수집 시각: ${r.collected_at || '미확인'} · 유효 시각: ${r.expires_at || '미확인'} · 조회 시점의 차량 정보이며 도착 시 좌석·승차를 보장하지 않습니다. 정류장 대기인원은 미확인입니다.`;
      if (r.error_code) output.append(node('p', '조회 상태: ' + r.error_code, 'meta'));
      if (r.rate_limited) output.append(node('p', `${r.retry_after_seconds || 30}초 후 다시 조회할 수 있습니다.`, 'meta'));
    }
    select.onchange = show;
    button.onclick = async () => {
      const index = Number(select.value) || 0, r = rows[index]; button.disabled = true;
      try { rows[index] = { ...r, ...await api(`/api/live?routeId=${encodeURIComponent(r.route_id)}&stationId=${encodeURIComponent(r.stop_id)}&sequence=${encodeURIComponent(r.stop_sequence)}`, { method: 'POST' }) }; show(); }
      catch { output.replaceChildren(node('p', '공식 도착예측 조회에 실패했습니다. 현재 대기시간은 미확인입니다.', 'notice warning')); }
      finally { button.disabled = false; }
    };
    box.append(select, output, info, button); refreshLive = show; show();
  }
  function importContext(auto = false) {
    let context;
    try { context = JSON.parse(sessionStorage.getItem('manse.journey.context.v1') || 'null'); } catch { context = null; }
    if (!context && !auto) {
      const originId = $('origin')?.value, destinationId = $('destination')?.value;
      context = { originId, destinationId, complaintTime: $('complaint-time')?.value || $('departure')?.value };
    }
    if (!context) return false;
    let count = 0;
    for (const side of ['origin', 'destination']) {
      const s = options.stops.find(s => s.stop_id === context[side + 'Id']);
      if (s) { setPoint(side, s); $(`jp-${side}-stop`).value = s.stop_id; count++; }
    }
    if (context.routeId) $('jp-route').value = context.routeId;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(context.date || '') ? context.date : $('jp-departure').value.slice(0, 10);
    const time = /^\d{2}:\d{2}/.test(context.complaintTime || '') ? context.complaintTime.slice(0, 5) : $('jp-departure').value.slice(11);
    $('jp-departure').value = `${date}T${time}`;
    invalidate();
    if (!auto || count) $('jp-location-status').textContent = count ? `민원 이동조건의 위치 ${count}개와 시각을 가져왔습니다. 좌표와 날짜를 확인한 뒤 조회해 주세요.` : '민원 정류장을 현재 정류장 목록에 연결하지 못했습니다. 좌표를 직접 입력해 주세요.';
    return Boolean(count);
  }
  function fareText(fare) {
    if (Number.isFinite(fare?.lowerKrw) && Number.isFinite(fare?.upperKrw)) return `${value(fare.lowerKrw, '원')}~${value(fare.upperKrw, '원')} · 조건부 참고`;
    return Number.isFinite(fare?.baseFareKrw) ? `기본 ${value(fare.baseFareKrw, '원')} · 최종요금 미확인` : '환승·최종요금 미확인';
  }
  function renderSupplemental(evidence) {
    const box = $('jp-supplement'); if (!box) return; box.replaceChildren();
    if (!evidence) { box.append(node('p', '연결된 추가 자료가 없습니다.', 'empty')); return; }
    box.append(node('p', evidence.fareAssumption, 'meta'));
    if (evidence.demandCoverage) box.append(node('p', `수요 대체자료 ${value(evidence.demandCoverage.rowCount, '행')} · ${value(evidence.demandCoverage.stationCount, '개 정류장')} · 관측일 ${(evidence.demandCoverage.serviceDates || []).join(', ')}. 날짜·정류장 ID·시간대가 일치하는 경우만 아래에 연결하며 실제 대기인원으로 사용하지 않습니다.`, 'meta'));
    for (const reference of evidence.journeys || []) {
      const details = node('details'); details.append(node('summary', `${reference.index + 1}안 · ${fareText(reference.fare)}`));
      details.append(node('p', (reference.fare.conditions || []).join(' · '), 'meta'));
      if (reference.fare.legBaseFares?.length) details.append(table(['노선', '기본요금', '과금방식', '확인일'], reference.fare.legBaseFares.map(f => [f.routeName, value(f.baseFareKrw, '원'), f.chargingMode === 'unknown' ? '미확인' : f.chargingMode, f.checkedDate])));
      for (const leg of reference.legs || []) {
        details.append(node('h4', `${stopName(leg.fromStopId)} · ${leg.fromSequence}번 순번`));
        const capacity = leg.historicalCapacity;
        if (capacity?.status === 'historical_observation') {
          details.append(node('p', `${capacity.serviceDate} ${capacity.clockHour}시대 과거 제공값 · 좌석 표본 ${capacity.seatSampleCount}건 · 범위 ${value(capacity.seatMinimum, '석')}~${value(capacity.seatMaximum, '석')}. 탑승할 개별 차량의 현재 좌석이 아닙니다.`, 'meta'));
          if (capacity.crowdingDistribution?.length) details.append(table(['과거 혼잡범주', '관측 이벤트'], capacity.crowdingDistribution.map(c => [c.label, value(c.eventCount, '건')])));
        } else details.append(node('p', '해당 날짜·승차 정류장·시간대의 과거 좌석/혼잡 표본은 없습니다.', 'meta'));
        const duration = leg.durationReference;
        if (duration?.segments?.length) {
          details.append(node('p', duration.scope, 'meta'));
          details.append(table(['직접 관측 구간', 'P10', '중앙값', 'P90', '표본일'], duration.segments.map(s => [`${s.fromName || s.fromSequence} → ${s.toName || s.toSequence}`, minute(s.p10Minutes), minute(s.p50Minutes), minute(s.p90Minutes), value(s.sampleDays, '일')])));
        }
        const demand = leg.demandReference;
        if (demand?.rows?.length) {
          details.append(node('p', demand.scope, 'meta'));
          details.append(table(['전체노선 시간당 승차', '기록 출발', '균등 가정 15분량', '실제 대기인원'], demand.rows.map(r => [value(r.observedHourBoardings, '명'), value(r.recordedDepartures, '건'), value(r.uniform15MinuteScenario, '명'), '미확인'])));
        }
      }
      box.append(details);
    }
    const snapshots = [...(evidence.collectedSnapshots || []), ...(evidence.routeLocationSnapshots || [])];
    box.append(node('h4', '수집 시점 좌석·혼잡 스냅샷'));
    box.append(node('p', '아래 값은 보관된 조회 당시의 제공값입니다. 현재 잔여석·대기인원이나 도착 후 승차 보장으로 사용하지 않습니다.', 'notice warning'));
    if (snapshots.length) box.append(table(['노선·정류장', '수집 시각', '당시 잔여석', '당시 혼잡', '상태'], snapshots.map(s => [
      `${s.routeName || s.routeId} · ${s.stationId ? stopName(s.stationId) : '차량 위치 조회'} · ${s.stopSequence ?? '?'}번 · ${s.kind === 'station_candidate' ? `예측후보 ${s.candidateIndex ?? '?'}` : '차량위치 표본'}`,
      s.capturedAt || '미확인', value(s.remainingSeats, '석'), s.crowdingLabel || '미확인',
      s.status === 'expired_snapshot' ? '유효기간 경과 · 현재 사용 불가' : '보관 표본 · 경로 판단 미사용'
    ])));
    else box.append(node('p', '선택 노선의 검증된 좌석·혼잡 스냅샷은 없습니다.', 'empty'));
    box.append(node('p', (evidence.limitations || []).join(' '), 'meta'));
    const sources = node('details'); sources.append(node('summary', '자료 출처와 해시'));
    sources.append(table(['자료', 'SHA-256'], (evidence.sources || []).map(s => [s.path, s.sha256]))); box.append(sources);
  }
  function render(result, input) {
    lastRequest = input; lastResult = result;
    const box = $('jp-results'); box.replaceChildren();
    const basis = result.mode === 'current_service_unknown' ? '선택 날짜 자료 부족 · 현재 경로 미판정' : '과거 관측 기반 경로 재생';
    box.append(node('p', `${statuses[result.status] || result.status} · ${result.serviceDate || input.departureAt.slice(0, 10)} · ${basis}`, result.status === 'unknown' ? 'notice warning' : 'notice'));
    if (result.reason) box.append(node('p', result.reason, 'meta'));
    if (input.routeId && result.selectedRouteStatus === 'unknown' && result.journeys?.length) box.append(node('p', '선택 노선의 경로는 관측자료에서 확인하지 못했습니다. 다른 노선을 이용한 대체 경로를 표시합니다. 요일 비교는 선택 노선 기준입니다.', 'notice warning'));
    box.append(node('p', '현재 시각의 공식 도착예측·차량별 좌석·대기인원은 이 경로 계산에 결합되지 않았습니다. 아래 시간은 해당 관측일의 기록으로 계산한 값입니다.', 'meta'));
    if (!result.journeys?.length) box.append(node('p', '현재 확보된 자료와 선택 조건으로 안내할 수 있는 경로가 없습니다. 실제 미운행이나 이동 불가능으로 확정하지 않습니다.', 'empty'));
    for (const [index, j] of (result.journeys || []).entries()) {
      const path = node('article', null, 'jp-path'); path.append(node('h3', `${index + 1}안${j.alternative ? ' · 대체 경로' : ''} · ${clock(j.arrivalSeconds)} 도착 · 총 ${minute(j.totalMinutes)}`));
      const metrics = node('div', null, 'jp-metrics');
      for (const text of [`대기 ${minute(j.waitMinutes)}`, `탑승 ${minute(j.rideMinutes)}`, `도보 추정 ${minute(j.walkMinutes)}`, `환승 ${value(j.transfers, '회')}`, `요금 ${value(j.fare, '원')}`, `잔여좌석 ${value(j.remainingSeats, '석')}`, `정류장 대기인원 ${value(j.waitingPeople, '명')}`]) metrics.append(node('span', text));
      const quote = result.supplementalEvidence?.journeys?.find(r => r.index === index)?.fare;
      if (quote) metrics.append(node('span', fareText(quote)));
      path.append(metrics); const list = node('ol');
      for (const leg of j.legs || []) list.append(node('li', leg.type === 'bus' ? `${leg.routeName || leg.routeId} · ${stopName(leg.fromStopId)} → ${stopName(leg.toStopId)} · ${clock(leg.departureSeconds)}–${clock(leg.arrivalSeconds)} · 탑승 ${minute(leg.minutes)} · 대기 ${minute(leg.waitMinutes)}` : `도보 추정 · ${stopName(leg.fromStopId)} → ${stopName(leg.toStopId)} · ${minute(leg.minutes)}`));
      path.append(list); box.append(path);
    }
    renderComparison(result.comparison, result.comparisonRouteId ?? input.routeId); drawMap(result, input); renderLive(result.liveArrivals); renderSupplemental(result.supplementalEvidence); gaps(result.dataGaps || [], result.limitations || []);
    const route = options.routes.find(r => r.route_id === input.routeId);
    const lines = [`민원 검토 시점: ${input.departureAt.replace('T', ' ')} (한국 시각)`, `출발 위치: ${input.origin.lat}, ${input.origin.lon} / 목적지: ${input.destination.lat}, ${input.destination.lon}`, `대상 노선: ${route?.name || input.routeId || '전체 노선'} / 도보 한도: ${input.walkMinutes}분`, `자료: 과거 관측 재생 / 조회일: ${result.serviceDate || '미확인'} / 현재 운행과 실시간 혼잡은 미확인`];
    for (const d of result.comparison?.days || []) lines.push(`${days[d.dayType] || d.dayType} ${d.serviceDate || ''}: 총이동 ${minute(d.totalMinutes)}, 대기 ${minute(d.waitMinutes)} (${statuses[d.status] || d.status})`);
    for (const reference of result.supplementalEvidence?.journeys || []) lines.push(`${reference.index + 1}안 요금 참고: ${fareText(reference.fare)} (성인 교통카드·표준조건, 확정 견적 아님)`);
    lines.push('확정요금·현재 잔여좌석·정류장 대기인원: 미확인. 보관 스냅샷은 현재 만석 회피 판단에 쓰지 않습니다.');
    $('jp-context').value = lines.join('\n'); $('jp-copy').disabled = $('jp-agent').disabled = false;
  }
  async function run(event) {
    event?.preventDefault(); if (!$('jp-form').reportValidity()) return;
    invalidate(); const requestedRevision = revision;
    const controls = [...$('jp-form').querySelectorAll('input, select, button')].map(control => [control, control.disabled]);
    controls.forEach(([control]) => { control.disabled = true; }); $('jp-results').replaceChildren(node('p', '접근 정류장과 경로·요일 비교를 계산하고 있습니다.', 'notice'));
    try { const input = request(); const result = await api('/api/journeys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }); if (revision === requestedRevision) render(result, input); }
    catch (e) { lastRequest = lastResult = null; $('jp-copy').disabled = $('jp-agent').disabled = true; $('jp-results').replaceChildren(node('p', e.message, 'notice warning')); }
    finally { controls.forEach(([control, disabled]) => { control.disabled = disabled; }); }
  }
  async function start() {
    if (!$('jp-form')) return;
    $('jp-departure').value = kstNow();
    $('jp-now').onclick = () => { $('jp-departure').value = kstNow(); $('jp-observed-date').value = ''; invalidate(); };
    $('jp-reach-limit').onchange = () => { if (lastResult && lastRequest) drawMap(lastResult, lastRequest); };
    setInterval(() => { if (!document.hidden && !$('journey-planner').hidden) refreshLive(); }, 5000);
    $('jp-import').onclick = () => importContext();
    $('jp-location').onclick = () => {
      if (!navigator.geolocation) { $('jp-location-status').textContent = '이 브라우저에서는 위치 기능을 사용할 수 없습니다. 좌표를 직접 입력해 주세요.'; return; }
      $('jp-location').disabled = true; $('jp-location-status').textContent = '위치 권한과 현재 위치를 확인하고 있습니다.';
      navigator.geolocation.getCurrentPosition(p => { setPoint('origin', { lat: p.coords.latitude, lon: p.coords.longitude }); $('jp-origin-stop').value = ''; invalidate(); $('jp-location-status').textContent = `현위치 입력 완료 · 정확도 약 ${Math.round(p.coords.accuracy)}m · 위치 측정 시각 ${new Date(p.timestamp).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}`; $('jp-location').disabled = false; }, () => { $('jp-location-status').textContent = '위치를 가져오지 못했습니다. 브라우저 권한을 확인하거나 좌표를 직접 입력해 주세요.'; $('jp-location').disabled = false; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    };
    for (const side of ['origin', 'destination']) {
      $(`jp-${side}-stop`).onchange = () => setPoint(side, options.stops.find(s => s.stop_id === $(`jp-${side}-stop`).value));
      for (const axis of ['lat', 'lon']) $(`jp-${side}-${axis}`).addEventListener('input', () => { $(`jp-${side}-stop`).value = ''; });
    }
    $('jp-observed-date').onchange = () => { if ($('jp-observed-date').value) $('jp-departure').value = `${$('jp-observed-date').value}T${$('jp-departure').value.slice(11) || '14:00'}`; };
    $('jp-form').addEventListener('submit', run);
    $('jp-form').addEventListener('input', invalidate);
    $('jp-form').addEventListener('change', invalidate);
    $('jp-copy').onclick = async () => { try { await navigator.clipboard.writeText($('jp-context').value); $('jp-copy-status').textContent = '복사했습니다.'; } catch { $('jp-context').focus(); $('jp-context').select(); $('jp-copy-status').textContent = '텍스트를 선택했습니다. 직접 복사해 주세요.'; } };
    $('jp-agent').onclick = () => { const helper = $('agent-message').closest?.('details'); if (helper) helper.open = true; $('agent-message').value = `${$('jp-context').value}\n이 조건의 이용 불편과 필요한 추가 근거를 검토해 주세요.`; $('agent-message').focus(); $('jp-copy-status').textContent = '도우미 입력에 넣었습니다. 내용을 확인한 뒤 분석을 요청해 주세요.'; $('agent-message').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    $('jp-demo').disabled = true;
    $('jp-demo').onclick = async () => {
      const routeStops = globalThis.H404_DATA?.route?.stops || [];
      const first = routeStops.find(s => s.sequence === 1), turn = routeStops.find(s => s.sequence === globalThis.H404_DATA?.route?.turnSequence);
      if (!first || !turn) return;
      setPoint('origin', first); setPoint('destination', turn); $('jp-origin-stop').value = first.id; $('jp-destination-stop').value = turn.id;
      $('jp-departure').value = `${options.dates.filter(d => d.dayType === 'saturday').at(-1)?.date || options.dates.at(-1)?.date}T14:00`; $('jp-route').value = '233000378'; await run();
    };
    if (location.protocol === 'file:') { $('jp-service').textContent = '경로 기능은 공통 DB 서버에서 사용할 수 있습니다. node dashboard/service/server.cjs를 실행한 뒤 http://127.0.0.1:8765/dashboard/#journey-planner 에 접속해 주세요.'; $('jp-submit').disabled = true; gaps(['경로 DB 연결이 필요합니다.']); return; }
    try {
      options = await api('/api/journey-options');
      for (const side of ['origin', 'destination']) for (const s of options.stops || []) { const o = node('option', `${s.name} · ${s.stop_id}`); o.value = s.stop_id; $(`jp-${side}-stop`).append(o); }
      for (const r of options.routes || []) { const o = node('option', `${r.name} · ${r.route_id}`); o.value = r.route_id; $('jp-route').append(o); }
      for (const d of options.dates || []) { const o = node('option', `${d.date} · ${days[d.dayType] || d.dayType} · ${d.routeCount}개 노선 관측`); o.value = d.date; $('jp-observed-date').append(o); }
      $('jp-service').textContent = `정류장 ${options.stops.length.toLocaleString('ko-KR')}개 · 노선 ${options.routes.length}개 · 관측일 ${options.dates.length}일. 추가 수집일은 H404 관측이며 날짜별 관측 노선 수를 확인해 주세요. 현재 날짜의 완전한 정류장 시간표가 없으면 현재 경로는 미판정입니다.`;
      $('jp-demo').disabled = !options.dates.length; gaps(options.dataGaps || []); importContext(true);
    } catch { $('jp-service').textContent = '경로 API에 연결하지 못했습니다. 공통 DB 서버를 최신 코드로 실행해 주세요.'; $('jp-submit').disabled = true; gaps(['경로 API 연결이 필요합니다.']); }
  }
  globalThis.ManseJourneyUI = { render, minute, clock, request, context: () => ({ input: lastRequest, result: lastResult }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
