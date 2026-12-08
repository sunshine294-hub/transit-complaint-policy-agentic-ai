'use strict';
// 팀 「ui구현을 위한 데이터.zip」(2026-12-07)을 화면용 자료로 바꾼다.
//   입력: data/team_manse_20261205/raw/ui_20261207/*.csv (zip에서 꺼낸 원본, 저장소에 넣지 않음)
//   출력: vulnerability_map/output/risk_score.js (window.MANSE_RISK_SCORE)
// 값은 다시 계산하지 않고 원본 그대로 옮긴다(반올림만). 빈 셀은 null(미판정)이며 0으로 바꾸지 않는다.
// 정류소번호(5자리)는 이름·경유 순서로 9자리 stationId에 붙이고, 미연결 위치만 03_Routing의 검증된 명시적 대조표로 보완한다.
// 사용: node data/team_manse_20261205/build_risk.cjs [출력 경로]
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const ROOT = path.resolve(__dirname, '../..'), RAW = path.join(__dirname, 'raw', 'ui_20261207');
const ZIP = path.join(ROOT, 'teams', 'ui구현을 위한 데이터.zip');
const CROSSWALK = path.join(__dirname, 'raw', 'routing_20261207', 'stop_id_crosswalk.csv');
const OUT = process.argv[2] || path.join(ROOT, 'vulnerability_map', 'output', 'risk_score.js');

function parseCsv(text) {
  text = text.replace(/^\u{FEFF}/u, '');
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur.replace(/\r$/, '')); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}
const read = f => parseCsv(fs.readFileSync(path.join(RAW, f), 'utf8'));
const DAY = { 평일: 'weekday', 토요일: 'saturday', 일요일: 'sunday', 전체: 'all' };
const num = (v, d = 1) => { if (v == null || String(v).trim() === '') return null; const x = Number(v); if (!Number.isFinite(x)) return null; const m = 10 ** d; return Math.round(x * m) / m; };
const bool = v => v === 'True' ? 1 : v === 'False' ? 0 : null;
const norm = s => String(s || '').replace(/\s+/g, '').replace(/[.·]/g, '').replace(/\(경유\)$/, '');

const diag = read('01_stop_hour_diagnosis.csv'), stopSum = read('02_stop_summary.csv'), routeSum = read('03_route_summary.csv'), routeHour = read('03b_route_hour_profile.csv');
const global = read('10_policy_global_summary.csv'), moves = read('11_policy_donor_recipient_impacts.csv'), recon = read('15_policy_reconstruction_check.csv');
const stopAlt = read('04_stop_alternative_scenarios.csv'), altCards = read('08_alternative_route_cards.csv');
const altCmp = read('20_policy_selected_condition_comparison.csv'), altAlloc = read('12_policy_path_allocations.csv'), routeHourImpact = read('13_policy_route_hour_impacts.csv');
const incr = read('16_increment_supply_only_sensitivity.csv'), complaint = read('18_known_complaint_case.csv'), validation = read('19_validation_summary.csv'), catalog = read('22_scenario_catalog.csv');

// ---- 정류소번호 → stationId (build.cjs와 같은 규칙) ----
const db = new DatabaseSync(path.join(ROOT, 'dashboard', 'service', 'transit.sqlite'), { readOnly: true });
const routeIds = name => db.prepare('SELECT route_id FROM routes WHERE name=?').all(name).map(r => r.route_id);
const seqOf = id => db.prepare('SELECT rs.stop_sequence seq, rs.stop_id, rs.direction dir, rs.boardable, s.name, s.lon, s.lat FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id=? ORDER BY stop_sequence').all(id);
const groups = new Map();
for (const r of diag) { const k = r.route + '|' + r.direction; if (!groups.has(k)) groups.set(k, new Map()); const g = groups.get(k), p = r.stop_seq + '#' + r.stop_id; if (!g.has(p)) g.set(p, { ars: r.stop_id, name: r.stop_name, seq: Number(r.stop_seq) }); }
const posMap = new Map(), match = [];
for (const [k, g] of groups) {
  const [route] = k.split('|'), want = [...g.values()].sort((a, b) => a.seq - b.seq);
  let best = null;
  for (const id of routeIds(route)) {
    const seq = seqOf(id);
    for (const d of [...new Set(seq.map(s => s.dir))]) {
      const list = seq.filter(s => s.dir === d && s.boardable !== 0);
      let p = 0; const got = [];
      for (const w of want) {
        const a = norm(w.name), same = s => norm(s.name) === a, near = s => { const b = norm(s.name); return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)); };
        let j = list.findIndex((s, i) => i >= p && same(s)); if (j < 0) j = list.findIndex((s, i) => i >= p && near(s));
        if (j >= 0) { got.push([w, list[j]]); p = j + 1; }
      }
      if (!best || got.length > best.got.length) best = { got };
    }
  }
  for (const [w, s] of best?.got || []) posMap.set(k + '|' + w.seq + '|' + w.ars, s);
  match.push({ group: k, stops: want.length, matched: best?.got.length || 0 });
}
// 이름·순서로 연결하지 못한 개명·회차점만 팀의 명시적 ID 대조표로 보완한다.
// 기존 연결을 덮어쓰지 않으며, 원본 조건과 키가 정확히 같고 같은 노선의
// 승하차 가능한 원장 위치가 하나뿐인 ID만 허용한다. 방향 경계의 회차점은
// 원장 up/down 명칭 대신 같은 분석 방향의 앞뒤 연결 순서를 확인한다.
const crosswalk = { source: fs.existsSync(CROSSWALK) ? path.relative(ROOT, CROSSWALK).replaceAll('\\', '/') : null, sha256: null, rows: 0, recovered: [], rejected: [], existingConflicts: [] };
if (crosswalk.source) {
  const bytes = fs.readFileSync(CROSSWALK); crosswalk.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const rows = parseCsv(bytes.toString('utf8')), byKey = new Map(); crosswalk.rows = rows.length;
  for (const r of rows) { const k = [r.route, r.direction, r.stop_seq, r.stop_id].join('|'); (byKey.get(k) || (byKey.set(k, []), byKey.get(k))).push(r); }
  for (const [group, values] of groups) {
    const [route] = group.split('|'), ids = routeIds(route);
    // A route name shared by several registered route IDs is ambiguous.
    const registry = ids.length === 1 ? seqOf(ids[0]).filter(s => s.boardable !== 0) : [];
    for (const w of [...values.values()].sort((a, b) => a.seq - b.seq)) {
      const key = group + '|' + w.seq + '|' + w.ars, found = byKey.get(key) || [];
      if (found.length !== 1) { if (!posMap.has(key)) crosswalk.rejected.push({ key, reason: found.length ? 'duplicate_key' : 'missing_key' }); continue; }
      const r = found[0], sid = r.station_id;
      if (posMap.has(key)) { if (sid && posMap.get(key).stop_id !== sid) crosswalk.existingConflicts.push({ key, existing: posMap.get(key).stop_id, stationId: sid }); continue; }
      const candidates = registry.filter(s => s.stop_id === sid);
      const peers = [...posMap.entries()].filter(([k]) => k.startsWith(group + '|')).map(([k, s]) => ({ analysisSeq: Number(k.split('|')[2]), registrySeq: s.seq }));
      const before = peers.filter(p => p.analysisSeq < w.seq).sort((a, b) => b.analysisSeq - a.analysisSeq)[0], after = peers.filter(p => p.analysisSeq > w.seq).sort((a, b) => a.analysisSeq - b.analysisSeq)[0];
      const exactKey = r.stop_key === key;
      const orderConflict = candidates.length === 1 && ((before && candidates[0].seq <= before.registrySeq) || (after && candidates[0].seq >= after.registrySeq));
      const reason = !sid ? 'unmatched_source' : !/^\d{9}$/.test(sid) || !exactKey ? 'invalid_key_or_id' : ids.length !== 1 ? 'ambiguous_route' : candidates.length !== 1 ? 'missing_or_ambiguous_registry_position' : orderConflict ? 'registry_order_conflict' : null;
      if (reason) { crosswalk.rejected.push({ key, reason }); continue; }
      posMap.set(key, candidates[0]); crosswalk.recovered.push({ key, stationId: sid, matchSource: r.match_source, registrySequence: candidates[0].seq });
    }
  }
  for (const m of match) m.matched = [...posMap.keys()].filter(k => k.startsWith(m.group + '|')).length;
}
db.close();

// ---- ① 정류장 위치별 위험점수(유효 6,149조건만) ----
const days = ['weekday', 'saturday', 'sunday'], filters = ['all', 'weekday', 'saturday', 'sunday'];
const stops = {}; let riskRows = 0, unmappedRisk = 0;
const posOf = r => posMap.get(r.route + '|' + r.direction + '|' + r.stop_seq + '|' + r.stop_id);
const entry = (r, s) => { const key = r.route + '|' + s.stop_id; const list = (stops[key] ||= []); let e = list.find(x => x.dir === r.direction && x.seq === Number(r.stop_seq)); if (!e) { e = { dir: r.direction, seq: Number(r.stop_seq), ars: r.stop_id, name: r.stop_name, lon: num(s.lon, 6), lat: num(s.lat, 6), sum: {}, rows: [] }; list.push(e); } return e; };
for (const r of diag) {
  if (r.risk_valid !== 'True') continue;
  riskRows++;
  const s = posOf(r); if (!s) { unmappedRisk++; continue; }
  // [요일, 시, 위험점수, 승차직전부담%, 80%취약, 3개월지속(null=비교불가), 공급+20% 점수, 공급-20% 점수]
  entry(r, s).rows.push([days.indexOf(DAY[r.day_type]), Number(r.hour), num(r.risk_score), num(r.pre_burden), bool(r.vulnerable), r.three_month_comparable === 'True' ? bool(r.three_month_persistent) : null, num(r.risk_score_supply_plus20), num(r.risk_score_supply_minus20)]);
}
let mappedSummary = 0;
for (const r of stopSum) {
  const s = posMap.get(r.route + '|' + r.direction + '|' + r.stop_seq + '|' + r.stop_id); if (!s) continue;
  const e = entry({ route: r.route, direction: r.direction, stop_seq: r.stop_seq, stop_id: r.stop_id, stop_name: r.stop_name }, s);
  // [등급, 최대 점수, 가중 점수, 최대 승차직전부담%, 유효조건, 80%취약조건, 고위험조건, 지속조건, 최고 요일, 최고 시]
  e.sum[DAY[r.day_filter]] = [r.grade || 'unknown', num(r.max_risk_score), num(r.weighted_risk_score), num(r.max_pre_burden_pct), Number(r.valid_conditions) || 0, Number(r.vulnerable_conditions) || 0, Number(r.high_risk_conditions) || 0, Number(r.persistent_conditions) || 0, DAY[r.peak_day] || null, num(r.peak_hour, 0)];
  mappedSummary++;
}
// ---- ② 노선·방향 요약과 시간대 프로필 ----
const routes = {};
for (const r of routeSum) (routes[r.route + '|' + r.direction] ||= {})[DAY[r.day_filter]] = { total: Number(r.total_stop_positions), valid: Number(r.valid_stop_positions), vulnerable: Number(r.vulnerable_stop_positions), vulnerablePct: num(r.vulnerable_stop_pct), high: Number(r.high_risk_stop_positions), maxRisk: num(r.max_risk_score), maxPre: num(r.max_pre_burden_pct), vulnerableConditions: Number(r.vulnerable_conditions), refHeadway: num(r.reference_headway_min) };
const hours = {};
for (const r of routeHour) { const k = r.route + '|' + r.direction + '|' + DAY[r.day_filter]; (hours[k] ||= [])[Number(r.hour)] = [Number(r.valid_stop_positions) || 0, Number(r.vulnerable_stop_positions) || 0, Number(r.high_risk_stop_positions) || 0, num(r.max_risk_score), num(r.max_pre_burden_pct), num(r.max_segment_burden_pct)]; }
// ---- ③ 정책 저장 결과(전체 공동 모형) ----
const policy = {
  global: global.map(r => ({ threshold: Number(r.threshold_pct), scenario: r.scenario, conditions: Number(r.conditions), rate: num(r.rate_pct, 2), deltaRelative: num(r.delta_relative_pct, 1), positive: Number(r.positive_conditions), full: Number(r.full_conditions), moves: Number(r.moves), donorIncreasePp: num(r.max_donor_increase_pp, 2), donorHeadwayIncreaseMin: num(r.max_donor_headway_increase_min, 2) })),
  moves: moves.map(r => ({ threshold: Number(r.threshold_pct), scenario: r.scenario, route: r.route, dir: r.direction, day: DAY[r.day_type], addHour: Number(r.add_hour), removeHour: Number(r.remove_hour), added: Number(r.trips_added), removed: Number(r.trips_removed), recipientBefore: num(r.recipient_max_before_pct), recipientAfter: num(r.recipient_max_after_with_transfer_pct), donorBefore: num(r.donor_max_before_pct), donorAfter: num(r.donor_max_after_pct), donorIncreasePp: num(r.donor_increase_pp, 2), headwayBefore: num(r.donor_headway_before_min), headwayAfter: num(r.donor_headway_after_min), headwayIncrease: num(r.donor_headway_increase_min, 2) })),
  catalog: catalog.map(r => ({ scenario: r.scenario, label: r.label, status: r.status, recommendationAllowed: r.recommendation_allowed === 'True' })),
  reconstruction: { checks: recon.length, exact: recon.filter(r => Math.abs(Number(r.difference_pp)) < 1e-9).length, maxDiffPp: num(Math.max(...recon.map(r => Math.abs(Number(r.difference_pp)))), 2) },
  increment: {}
};
// 최소 증편 공급 단독 민감도: 노선|방향|요일|시 → {before, [[+편, 최대 부담, 90% 초과 구간, 100% 초과 구간]]}
for (const r of incr) { const k = r.route + '|' + r.direction + '|' + DAY[r.day_type] + '|' + r.hour, e = (policy.increment[k] ||= { before: num(r.max_burden_before_pct), steps: [] }); if (Number(r.added_trips_per_hour) > 0) e.steps.push([Number(r.added_trips_per_hour), num(r.max_burden_after_pct), Number(r.above90_segments) || 0, Number(r.above100_segments) || 0]); }
// 대체노선 영향(20·12·13, 재구성 참고): 원 노선|방향|요일 → 기준|시나리오 → 조건 시간대별로 실제 배정을 받은 대체노선만.
// 20의 before/after는 대체노선·시간대 전체 비교가능 구간의 최대값(선택 OD만의 값이 아님), 원 노선 전환 수요 차감 없음, full_scope_verified=False.
// 행: [원 시간, 대체노선, 방향, 대체 시간, 전 %, 후 %, 증가 %p, 배정 명/h, 미판정 여부(1), 신규 초과 구간, 기준 초과 구간]
const allocSum = new Map();
for (const a of altAlloc) { const k = [a.threshold_pct, a.scenario, a.condition_id, a.alternative_route, a.alternative_direction].join('|'); allocSum.set(k, (allocSum.get(k) || 0) + Number(a.allocated_ph || 0)); }
const rhi = new Map(routeHourImpact.map(r => [[r.threshold_pct, r.scenario, r.route, r.direction, r.day_type, r.hour].join('|'), r]));
const altImpact = {}, altSeen = new Map();
for (const r of altCmp) {
  const [sr, sd] = r.condition_key.split('|'), srcHour = Number(r.condition_key.split('|').at(-1)), srcDay = DAY[r.condition_key.split('|').at(-2)];
  const bucket = ((altImpact[sr + '|' + sd + '|' + srcDay] ||= {})[r.threshold_pct + '|' + r.scenario] ||= { conditions: [], candidates: 0, rows: [] });
  if (r.role === 'source') { if (!bucket.conditions.includes(srcHour)) bucket.conditions.push(srcHour); continue; }
  bucket.candidates++;
  const alloc = allocSum.get([r.threshold_pct, r.scenario, r.condition_id, r.route, r.direction].join('|')) || 0;
  if (!(alloc > 0)) continue;
  const key = [sr, sd, srcDay, r.threshold_pct, r.scenario, srcHour, r.route, r.direction, r.hour].join('|'), seen = altSeen.get(key);
  if (seen) { seen[7] = num(seen[7] + alloc, 3); continue; }
  const imp = rhi.get([r.threshold_pct, r.scenario, r.route, r.direction, r.day_type, r.hour].join('|'));
  const row = [srcHour, r.route, r.direction, Number(r.hour), num(r.max_postboard_burden_before_pct), num(r.max_postboard_burden_after_pct), num(r.max_increase_pp, 2), num(alloc, 3), r.status === '미판정' ? 1 : 0, imp ? Number(imp.new_threshold_exceed_segments) || 0 : null, imp ? Number(imp.above_threshold_after_segments) || 0 : null];
  altSeen.set(key, row); bucket.rows.push(row);
}
for (const byDay of Object.values(altImpact)) for (const b of Object.values(byDay)) b.conditions.sort((x, y) => x - y);
policy.altImpact = altImpact;
policy.altImpactNote = '저장 배정 776행을 노선 순번에 결합한 재구성 참고값입니다(13·14·20). 원래 노선에서 전환된 수요를 빼지 않았고 전체 영향 구간이 검증되지 않아 추천 근거가 아닙니다. 대체노선 값은 그 노선·시간대 비교 가능 구간 전체의 최대값입니다.';
// ---- ④ 검증·민원 사례 ----
const complaintCases = complaint.map(r => { const k = r.route + '|' + r.direction; const pos = [...posMap.entries()].find(([key]) => key.startsWith(k + '|') && key.endsWith('|' + r.stop_id)); return { route: r.route, dir: r.direction, ars: r.stop_id, stationId: pos ? pos[1].stop_id : null, day: DAY[r.day_type], hour: Number(r.hour), id: r.complaint_id, type: r.type, text: r.text, status: r.status }; });
const sha = fs.existsSync(ZIP) ? crypto.createHash('sha256').update(fs.readFileSync(ZIP)).digest('hex') : null;
const out = {
  schemaVersion: 1,
  meta: {
    builtAt: new Date().toISOString().slice(0, 10), source: 'teams/ui구현을 위한 데이터.zip', sha256: sha,
    basis: '2025년 12월 승하차(검증 9·10·12월) + 2026년 공개 배차 참고값 + 차량당 45석 가정. 실시간 자료가 아닙니다.',
    notes: ['위험점수는 포아송 기반 가정 점수이며 실제 미탑승 확률이 아닙니다. 낮은 점수가 안전을 보장하지 않습니다.', '80% 취약 조건(좌석 부담 탐색 기준)과 위험점수 등급은 별도 지표입니다.', '빈 값은 미판정이며 0이 아닙니다.', '가중 점수는 새 집계 지표로 별도 타당성 검증 전입니다.'],
    gradeRule: '최대 점수 90 이상 high, 기존 80% 취약 또는 최대 점수 50 이상 watch, 그 밖 low, 유효 자료 없으면 unknown',
    riskRows, unmappedRisk, stopSummaries: stopSum.length, mappedSummary, match, crosswalk
  },
  days, filters, stops, routes, hours, policy,
  validation: validation.map(r => ({ period: r.period, n: Number(r.n), auc: num(r.auc, 4), highN: Number(r.high_score_n), highHit: Number(r.high_score_hit), precision: num(r.high_score_precision_pct, 1), target: r.target })),
  complaintCases
};
// ---- ⑤ 정류장 상세 진단용(지연 로드): 시간대 전체 행·대체 가능성 ----
// hourly: 노선|방향|순번 → {name, ars, stationId, rows:[[요일, 시, 승차직전부담%, 위험점수(유효 조건만), 관측 승차(board_obs), 배차 참고(분), 시간당 공급석, 80%취약]]}
// 위험점수는 risk_valid인 조건만 넣고 나머지는 null(미판정). 값은 01 그대로(반올림만).
// headways: 요일별 원본 배차 참고값. 승하차 관측이 없는 시간대도 보존하며 서로 다른 값이 있으면 null.
const hourly = {};
const supplyRows = parseCsv(fs.readFileSync(path.join(__dirname, 'raw', 'MANSE_12노선_정류장별_좌석공급부담_분석.csv'), 'utf8'));
const supplyByCondition = new Map();
for (const r of supplyRows) {
  const key = [r.노선, r.방향, r.분석순번, r.정류소번호, r.요일, r.시간대].join('|');
  if (supplyByCondition.has(key)) throw Error('Duplicate supply condition: ' + key);
  supplyByCondition.set(key, r);
}
let restoredSupplyRows = 0, comparableSupplyRows = 0;
for (const r of diag) {
  const k = r.route + '|' + r.direction + '|' + r.stop_seq, s = posOf(r);
  const e = (hourly[k] ||= { name: r.stop_name, ars: r.stop_id, stationId: s ? s.stop_id : null, rows: [] });
  let pre = num(r.pre_burden);
  const original = supplyByCondition.get(r.condition_key), comparable = r.segment_valid === 'True';
  if (comparable) {
    if (!original || original.비교가능후보 !== 'True' || r.route === '8471') throw Error('Supply eligibility mismatch: ' + r.condition_key);
    const sourcePre = num(original.공급대비승차직전부담_퍼센트);
    if (sourcePre == null || num(original.가정시간당공급석) !== num(r.supply_seats_ph)) throw Error('Supply source mismatch: ' + r.condition_key);
    if (pre != null && pre !== sourcePre) throw Error('Existing supply value changed: ' + r.condition_key);
    if (pre == null) { pre = sourcePre; restoredSupplyRows++; }
    comparableSupplyRows++;
  }
  const post = comparable ? num(original.공급대비승차후부담_퍼센트, 4) : null;
  const preExact = comparable ? num(original.공급대비승차직전부담_퍼센트, 4) : num(r.pre_burden, 4), supplyExact = num(r.supply_seats_ph, 6);
  const board = num(r.board_obs, 2), hw = num(r.reference_headway_min), sup = num(r.supply_seats_ph);
  // 배차 참고값은 승하차 관측 유무와 독립적인 원자료 값이다.
  // 시간대별로 같은 요일 값이 충돌하면 임의 선택하지 않고 null로 둔다.
  const headways = (e.headways ||= {}), day = DAY[r.day_type];
  if (hw != null) {
    if (!Object.hasOwn(headways, day)) headways[day] = hw;
    else if (headways[day] !== hw) headways[day] = null;
  }
  if (pre == null && board == null) continue;
  e.rows.push([days.indexOf(DAY[r.day_type]), Number(r.hour), pre, r.risk_valid === 'True' ? num(r.risk_score) : null, board, hw, sup, preExact == null ? null : Number(preExact >= 80), post, preExact, supplyExact, comparable ? 'comparable_supply' : 'risk_valid']);
}
// 대체 가능성(90% 기준): 노선|방향|순번|요일|시 → 04(전환 25·50·100%)와 08(노선별 개별 경로 여력). 04의 display_acceptance_pct는 검증 목적지 0이면 null.
const alternatives = {};
const condKey = ck => { const [route, dir, seq, , day, hour] = ck.split('|'); return route + '|' + dir + '|' + seq + '|' + days.indexOf(DAY[day]) + '|' + hour; };
for (const r of stopAlt) { if (r.threshold_pct !== '90') continue; const a = (alternatives[condKey(r.condition_key)] ||= { dests: r.destination_list.split(' | ').filter(Boolean), destCount: Number(r.destination_count) || 0, verified: Number(r.verified_destination_count) || 0, routeCoverage: num(r.route_coverage_pct), directCoverage: num(r.direct_coverage_pct), status: r.status, transfer: [], cards: [] }); a.transfer.push([Number(r.transfer_pct), num(r.demand_ph, 2), num(r.allocated_ph, 2), num(r.display_acceptance_pct), num(r.actual_achievement_pct)]); }
for (const r of altCards) { if (r.threshold_pct !== '90') continue; const a = alternatives[condKey(r.condition_key)]; if (!a) continue; a.cards.push([r.alternative_route, r.alternative_direction, Number(r.candidate_destinations) || 0, Number(r.verified_destinations) || 0, Number(r.positive_capacity_destinations) || 0, num(r.max_single_path_spare_ph, 2), r.status]); }
out.meta.supplyGraph = { comparableRows: comparableSupplyRows, restoredRows: restoredSupplyRows, riskRowsUnchanged: riskRows, source: 'MANSE_12노선_정류장별_좌석공급부담_분석.csv', sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'raw', 'MANSE_12노선_정류장별_좌석공급부담_분석.csv'))).digest('hex') };
const detailOut = path.join(path.dirname(OUT), 'risk_stop_detail.js');
fs.writeFileSync(detailOut, '// 자동 생성: data/team_manse_20261205/build_risk.cjs (직접 고치지 마세요)\nwindow.MANSE_RISK_DETAIL = ' + JSON.stringify({ schemaVersion: 1, sha256: crypto.createHash('sha256').update(fs.existsSync(ZIP) ? fs.readFileSync(ZIP) : '').digest('hex'), days, hourly, alternatives, notes: ['관측 승차(board_obs)·배차 참고값·공급석은 01 자료 그대로입니다.', '요일별 headways는 승하차 관측이 없는 시간대에도 원본 배차 참고값을 보존합니다. 요일 안에서 값이 다르면 null입니다.', '대체 가능성은 90% 기준 저장 결과(04·08)입니다. 08은 개별 경로 최대 여력이며 합산하거나 노선 공동 수용률로 읽을 수 없습니다.', '최대 배차 공백과 미탑승 인원은 이 자료에 없어 미확인입니다.'] }) + ';\n');
fs.writeFileSync(OUT, '// 자동 생성: data/team_manse_20261205/build_risk.cjs (직접 고치지 마세요)\nwindow.MANSE_RISK_SCORE = ' + JSON.stringify(out) + ';\n');
console.log(JSON.stringify({ out: path.relative(ROOT, OUT), bytes: fs.statSync(OUT).size, riskRows, unmappedRisk, mappedSummary, stopKeys: Object.keys(stops).length, match: match.filter(m => m.matched < m.stops).map(m => m.group + ' ' + m.matched + '/' + m.stops) }));
