'use strict';
// 민원 API: 새 민원 자동 분류(POST /api/complaints/classify), 접수 기록(GET /api/complaints/local),
// 공개 게시판 주기 수집·재분류(MANSE_COMPLAINT_AUTO_REFRESH=0 으로 끔).
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), { execFile } = require('node:child_process');
const T = require('../../vulnerability_map/complaint-types.js');
const { classify, createLocator } = require('./complaint-classifier.cjs');
const { createComplaintAnswer } = require('./complaint-answer.cjs');

function createComplaintService({ db, root, buddy, deskStore = null, log = (...a) => console.log(...a) }) {
  const answer=createComplaintAnswer({db});
  db.exec('CREATE TABLE IF NOT EXISTS complaint_reports(id INTEGER PRIMARY KEY,created_at TEXT,occurred_date TEXT,type TEXT,engine TEXT,summary TEXT,route TEXT,stop_id TEXT,stop_name TEXT,lat REAL,lon REAL,precision TEXT)');
  let locate = null;
  function locator() {
    if (locate) return locate;
    const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(root, 'vulnerability_map', 'output', 'data.js'), 'utf8'), ctx);
    const map = ctx.window.MANSE_MAP, sums = new Map();
    for (const f of map.cells.features) { const p = f.properties; if (!p.town || !Number.isFinite(p.centre_lat)) continue; const s = sums.get(p.town) || { lat: 0, lon: 0, n: 0 }; s.lat += p.centre_lat; s.lon += p.centre_lon; s.n++; sums.set(p.town, s); }
    locate = createLocator(db, new Set(map.stops.features.map(f => String(f.properties.stop_id))), new Map([...sums].map(([k, s]) => [k, { lat: s.lat / s.n, lon: s.lon / s.n }])));
    return locate;
  }
  async function readJson(req, limit = 16384) {
    const chunks = []; let bytes = 0;
    for await (const c of req) { bytes += c.length; if (bytes > limit) throw Object.assign(Error('body_too_large'), { status: 413 }); chunks.push(c); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  async function classifyOne(body) {
    const text = String(body.text || '').slice(0, 3000).trim(), title = String(body.title || '').slice(0, 200);
    if (!text && !title) throw Object.assign(Error('text_required'), { status: 400 });
    const route = String(body.routeName || '').slice(0, 20);
    const got = (await classify([{ id: 'new', title, text, category: '', route }], { llm: buddy, useModel: body.useModel !== false })).get('new');
    let location;
    const stop = body.stopId && db.prepare('SELECT stop_id,name,lat,lon FROM stops WHERE stop_id=?').get(String(body.stopId));
    if (stop?.lat) location = { precision: 'stop', label: stop.name, stop_id: String(stop.stop_id), lat: stop.lat, lon: stop.lon, basis: '작성자가 선택한 정류장' };
    else location = locator()({ route, stops: got.stops, places: got.places, text: title + '\n' + text });
    const type = T.BY_ID.get(got.type);
    if(!got.summary)got.summary=(route ? route+' · ' : '')+type.label+' 관련 문의';
    const result = { type: got.type, label: type.label, group: type.group, engine: got.engine, summary: got.summary, location,
      template: T.template(got.type, { route, place: location.precision === 'stop' ? location.label : '', when: body.date || '', summary: got.summary }) };
    if (body.intake !== true && body.save !== false && location.lat) {
      // 성명·연락처·본문은 저장하지 않는다(유형·요약·위치만)
      const r = db.prepare('INSERT INTO complaint_reports(created_at,occurred_date,type,engine,summary,route,stop_id,stop_name,lat,lon,precision) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(new Date().toISOString(), /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : null, got.type, got.engine, got.summary, route, location.stop_id || null, location.label, location.lat, location.lon, location.precision);
      result.saved_id = Number(r.lastInsertRowid);
    }
    if (body.intake === true) result.intake = intake(body, text, got, location);
    return result;
  }
  // 이용자가 민원 작성 화면에서 제출한 순간 분류 결과와 함께 기관 민원 대장(desk_store)에 등록한다.
  // 이름은 화면에서, 전화번호·전자우편은 여기서 한 번 더 지운다. 같은 초안을 다시 제출하면 같은 건을 갱신한다.
  const kstDate = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const redact = s => String(s || '').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '(전자우편 삭제)').replace(/(?:\+?82[-\s]?)?0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g, '(연락처 삭제)');
  function intake(body, text, got, location) {
    if (!deskStore) return { registered: false, reason: 'no_desk_store' };
    const intakeId = String(body.intakeId || '');
    if (!/^[a-z0-9-]{8,40}$/.test(intakeId)) return { registered: false, reason: 'bad_intake_id' };
    const stop = location?.precision === 'stop' ? { stopId: String(location.stop_id || ''), stopName: location.label || '' } : {};
    const item = { id: 'web-' + intakeId, receivedDate: kstDate(), ...(/^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? { occurredDate: body.date } : {}), route: String(body.routeName || '').slice(0, 20), ...stop,
      location: mapLocation(location), type: got.type, suggestedType: got.type, classificationStatus: 'pending', typeBy: got.engine === 'rule' || !got.engine ? '자동(규칙)' : '자동(AI)', summary: redact(text).slice(0, 1000), originalText: redact(text), autoSummary: redact(got.summary), status: '접수', source: '민원 작성 화면', submittedAt: new Date().toISOString() };
    try { const r = deskStore.upsertCase(item); return { registered: r.updated, created: r.created, id: item.id, type: got.type, classificationStatus: r.updated ? 'pending' : undefined, locked: !r.updated }; }
    catch (e) { log('민원 대장 등록 실패', e?.message || e); return { registered: false, reason: 'store_error' }; }
  }
  // 지도는 기관이 최종 승인한 분류만 읽는다. 위치 미상은 임의의 중심점으로 대체하지 않는다.
  function mapLocation(value) {
    const p = value || {}, point = Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
    const precision = ['stop', 'town', 'route'].includes(p.precision) && point ? p.precision : 'none';
    return { precision, label: redact(p.label || '위치 미상').slice(0, 100), basis: redact(p.basis || (precision === 'none' ? '확인된 위치 없음' : '작성 시 위치')).slice(0, 240),
      ...(precision !== 'none' ? { lat: p.lat, lon: p.lon } : {}), ...(precision === 'stop' && p.stop_id ? { stop_id: String(p.stop_id) } : {}), ...(typeof p.inside === 'boolean' ? { inside: p.inside } : {}) };
  }
  function approvedMapItems() {
    const snapshot = deskStore?.get(), cases = snapshot?.values?.cases || [];
    const items = cases.filter(c => c?.source === '민원 작성 화면' && c.classificationStatus === 'approved' && !!c.approvedAt && T.BY_ID.has(c.type)).map(c => {
      let location = mapLocation(c.location);
      // 위치 전체를 저장하기 전 접수된 민원은 공식 등록 정류장 ID만으로 복원한다.
      if (location.precision === 'none' && c.stopId) {
        const s = db.prepare('SELECT stop_id,name,lat,lon FROM stops WHERE stop_id=?').get(String(c.stopId));
        if (s) location = mapLocation({ precision: 'stop', label: s.name, stop_id: s.stop_id, lat: s.lat, lon: s.lon, basis: '민원에 저장된 정류장 ID와 공식 정류장 등록부 연결' });
      }
      return { id: c.id, source: '이용자 작성 · 담당자 최종 승인', date: c.occurredDate || c.receivedDate, type: c.type, summary: redact(c.summary || c.autoSummary).slice(0, 1000), route: String(c.route || '').slice(0, 20), engine: 'staff', classificationStatus: 'approved', approvedAt: c.approvedAt, location };
    });
    return { items, rev: snapshot?.revs?.cases || 0 };
  }
  async function handle(req, res, url, send) {
    if (url.pathname === '/api/complaints/approved') { if (req.method !== 'GET') { send(res, 405, { error: 'get_required' }); return true; } send(res, 200, approvedMapItems()); return true; }
    if (url.pathname === '/api/complaints/local') { send(res, 200, { items: db.prepare('SELECT * FROM complaint_reports ORDER BY id DESC').all(), refresh: refreshState }); return true; }
    if (['/api/complaints/classify','/api/complaints/diagnose'].includes(url.pathname)) {
      if (req.method !== 'POST') { send(res, 405, { error: 'post_required' }); return true; }
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) { send(res, 415, { error: 'json_required' }); return true; }
      try {
        const body=await readJson(req);
        if(url.pathname.endsWith('/diagnose')){
          // Validate route, boarding sequence and date before saving a classification.
          answer(body,{type:'other'});
          const routeName=db.prepare('SELECT name FROM routes WHERE route_id=?').get(String(body.routeId)).name;
          const result=await classifyOne({...body,routeName,useModel:false});
          result.answer=answer(body,result);
          send(res,200,result);
        }else send(res, 200, await classifyOne(body));
      }
      catch (e) { send(res, e.status || 400, { error: String(e.message || 'classify_error').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 60) }); }
      return true;
    }
    return false;
  }
  // 공개 게시판 최신 글 수집 → 새 글만 분류 → output/complaints.js 갱신
  const refreshState = { enabled: process.env.MANSE_COMPLAINT_AUTO_REFRESH !== '0', running: false, last: null, lastError: null };
  function refresh() {
    if (refreshState.running) return; refreshState.running = true;
    const opt = { cwd: root, timeout: 30 * 60000, windowsHide: true };
    execFile(process.env.PYTHON || 'python', ['-I', path.join(root, 'data', '민원', 'collect_gbus_board.py'), '--recent', '5'], opt, (e1) => {
      execFile(process.execPath, [path.join(root, 'vulnerability_map', 'build_complaints.cjs')], opt, (e2) => {
        refreshState.running = false; refreshState.last = new Date().toISOString(); refreshState.lastError = (e1 || e2) ? String((e1 || e2).message).slice(0, 200) : null;
        log('민원 자동 갱신 ' + (refreshState.lastError ? '실패: ' + refreshState.lastError : '완료'));
      });
    });
  }
  function startAutoRefresh(everyMs = 6 * 3600000) {
    if (!refreshState.enabled) return;
    setTimeout(refresh, 120000).unref?.();
    setInterval(refresh, everyMs).unref?.();
  }
  return { handle, classifyOne, approvedMapItems, refresh, startAutoRefresh, state: refreshState };
}
module.exports = { createComplaintService };
