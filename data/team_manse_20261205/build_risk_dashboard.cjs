'use strict';
/* 지도 대시보드·기관 정책 화면용 보조 자료. 팀 자료를 다시 계산하지 않고 필요한 열만 옮긴다.
   입력: teams/MANSE_Alternative_Wide_Data/02_stop_hour_display.csv (근거 등급·승하차 기록·직결 후보 수)
         raw/ui_20261207/09_policy_condition_results.csv (298개 조건의 저장 시나리오별 수용률)
   출력: vulnerability_map/output/risk_dashboard.js */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..');
const WIDE = path.join(ROOT, 'teams/MANSE_Alternative_Wide_Data/02_stop_hour_display.csv');
const POLICY = path.join(__dirname, 'raw/ui_20261207/09_policy_condition_results.csv');
const OUT = path.join(ROOT, 'vulnerability_map/output/risk_dashboard.js');
const DAYS = ['weekday', 'saturday', 'sunday'], DAY_KO = { 평일: 0, 토요일: 1, 일요일: 2 };
const BOM = String.fromCharCode(0xFEFF);
function parseCsv(text) {
  if (text.startsWith(BOM)) text = text.slice(1);
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c; continue; }
    if (c === '"') quoted = true; else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); field = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const num = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const cells = {}, pairs = {};
for (const r of parseCsv(fs.readFileSync(WIDE, 'utf8'))) {
  const d = DAY_KO[r.day_type], h = Number(r.hour);
  if (d == null || !(h >= 0 && h <= 23)) throw Error('unexpected day/hour ' + r.stop_key + ' ' + r.day_type + ' ' + r.hour);
  const days = cells[r.stop_key] ||= DAYS.map(() => ({ q: Array(24).fill('D'), board: Array(24).fill(null), alight: Array(24).fill(null), days: Array(24).fill(0), cand: Array(24).fill(0) }));
  const c = days[d];
  c.q[h] = r.quality || 'D';
  c.board[h] = num(r.board_ph); c.alight[h] = num(r.alight_ph); c.days[h] = Number(r.record_days) || 0; c.cand[h] = Number(r.candidate_paths) || 0;
  const pair = r.display_basis + ' → ' + (r.quality || 'D'); pairs[pair] = (pairs[pair] || 0) + 1;
}
for (const k of Object.keys(cells)) cells[k] = cells[k].map(c => [c.q.join(''), c.board, c.alight, c.days, c.cand]);
const policy = {}, SC = ['baseline', 'strict', 'moderate'];
for (const r of parseCsv(fs.readFileSync(POLICY, 'utf8'))) {
  const [route, dir, seq, ars, dayKo, hour] = r.condition_key.split('|');
  const key = [route, dir, seq, ars, DAYS[DAY_KO[dayKo]], hour].join('|');
  const p = policy[key] ||= { 90: [null, null, null], 100: [null, null, null] };
  const i = SC.indexOf(r.scenario); if (i < 0 || !p[r.threshold_pct]) continue;
  p[r.threshold_pct][i] = num(r.acceptance_pct);
}
const data = {
  schemaVersion: 1,
  meta: { builtAt: new Date().toISOString().slice(0, 10), sources: { wide02: { file: 'teams/MANSE_Alternative_Wide_Data/02_stop_hour_display.csv', sha256: sha(WIDE) }, policy09: { file: 'data/team_manse_20261205/raw/ui_20261207/09_policy_condition_results.csv', sha256: sha(POLICY) } },
    note: '근거 등급(A 기존 산출·B 완화 추정·C 저확보율 참고·D 판단 불가), 승하차 기록(시간당 평균, 기록일수), 직결 대체 후보 경로 수, 298개 조건 저장 수용률. 다시 계산하지 않은 원값입니다.',
    stopKeys: Object.keys(cells).length, policyConditions: Object.keys(policy).length, basisToQuality: pairs },
  days: DAYS, fields: ['quality', 'board_ph', 'alight_ph', 'record_days', 'candidate_paths'], cells, policy, policyScenarios: SC
};
fs.writeFileSync(OUT, '// 자동 생성: data/team_manse_20261205/build_risk_dashboard.cjs (직접 고치지 마세요)\nwindow.MANSE_RISK_DASHBOARD = ' + JSON.stringify(data) + ';\n');
console.log(JSON.stringify({ out: path.relative(ROOT, OUT), bytes: fs.statSync(OUT).size, stopKeys: data.meta.stopKeys, policyConditions: data.meta.policyConditions, pairs }, null, 1));
