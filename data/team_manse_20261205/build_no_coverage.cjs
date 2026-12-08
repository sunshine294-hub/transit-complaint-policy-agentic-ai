'use strict';
/* 팀 「MANSE_No_Coverage_Filter.zip」(2026-12-08, 기록 확보율 제한 제거 재분석)을 지도 대시보드용 자료로 옮긴다.
   입력: data/team_manse_20261205/raw/no_coverage_20261208/01_all_50400.csv, 02_route_summary.csv (zip에서 꺼낸 원본, 저장소에 넣지 않음)
   출력: vulnerability_map/output/no_coverage.js (window.MANSE_NO_COVERAGE)
   값은 다시 계산하지 않는다(반올림만). 빈 값은 null(산출 불가)이며 0으로 바꾸지 않는다.
   결합 키: 노선(문자열)+방향+분석순번+정류소번호 = 연속 표시 자료(continuous_hourly_display.js)의 stop_key, 요일·시간대는 칸 위치.
   사용: node data/team_manse_20261205/build_no_coverage.cjs */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');
const ROOT = path.resolve(__dirname, '../..'), RAW = path.join(__dirname, 'raw', 'no_coverage_20261208');
const ZIP = path.join(ROOT, 'teams', 'MANSE_No_Coverage_Filter.zip');
const SRC = path.join(RAW, '01_all_50400.csv'), SUM = path.join(RAW, '02_route_summary.csv');
const DISPLAY = path.join(ROOT, 'vulnerability_map', 'output', 'continuous_hourly_display.js');
const OUT = path.join(ROOT, 'vulnerability_map', 'output', 'no_coverage.js');
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift();
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const num = (v, d = 2) => { if (v == null || String(v).trim() === '') return null; const x = Number(v); if (!Number.isFinite(x)) return null; const m = 10 ** d; return Math.round(x * m) / m; };
const DAYS = ['weekday', 'saturday', 'sunday'], DAY_KO = { 평일: 0, 토요일: 1, 일요일: 2 };
const CLS = { 고위험: 'H', 취약: 'V', '기준 미만': 'O', '산출 불가': 'U' };
const REASONS = ['기존 비교기준 충족', '직접 기록 포함 추정', '선행 관측 기반 추정', '해당 및 선행 관측 없음', '누적값 불일치', '공급량 없음'];
const classOf = v => v == null ? 'U' : v >= 100 ? 'H' : v >= 80 ? 'V' : 'O';

const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(DISPLAY, 'utf8'), ctx);
const displayKeys = new Set(Object.keys(ctx.window.MANSE_CONTINUOUS_DISPLAY.stops));
const rows = parseCsv(fs.readFileSync(SRC, 'utf8'));
if (rows.length !== 50400) throw Error('expected 50,400 rows, got ' + rows.length);
const cells = {}, seen = new Set(), unmatched = new Set();
const check = { classMismatch: 0, oldComparableDiff: 0, negDisplayed: 0, judged: 0 };
const blank = () => ({ pre: Array(24).fill(null), post: Array(24).fill(null), spare: Array(24).fill(null), cls: Array(24).fill('U'), tot: Array(24).fill('U'), why: Array(24).fill(3), neg: Array(24).fill(0), old: Array(24).fill(0) });
for (const r of rows) {
  const key = [r.노선, r.방향, r.분석순번, r.정류소번호].join('|'), d = DAY_KO[r.요일], h = Number(r.시간대);
  if (d == null || !(h >= 0 && h <= 23)) throw Error('unexpected day/hour ' + key + ' ' + r.요일 + ' ' + r.시간대);
  const ck = key + '|' + d + '|' + h; if (seen.has(ck)) throw Error('duplicate condition ' + ck); seen.add(ck);
  if (!displayKeys.has(key)) { unmatched.add(key); continue; }
  const c = ((cells[key] ||= DAYS.map(blank)))[d];
  const valid = r.기록확보율제한제거_판정가능 === 'True';
  if (valid !== (r.재분석_승차직전부담_pct !== '')) throw Error('validity mismatch ' + ck);
  c.pre[h] = valid ? num(r.재분석_승차직전부담_pct) : null; c.post[h] = valid ? num(r.재분석_승차직후부담_pct) : null;
  c.spare[h] = valid ? num(r['재분석_90pct_지점추가여력_명h']) : null;
  const pc = CLS[r.재분석_승차직전분류], tc = CLS[r.재분석_종합분류];
  if (!pc || !tc) throw Error('unknown class ' + ck);
  c.cls[h] = pc; c.tot[h] = tc;
  // 분류는 원본 열 그대로 쓰고, 기준(80·100%)과 어긋나는지만 센다.
  const rawPre = valid ? Number(r.재분석_승차직전부담_pct) : null, rawMax = valid ? Math.max(rawPre, Number(r.재분석_승차직후부담_pct)) : null;
  if (classOf(rawPre) !== pc || classOf(rawMax) !== tc) check.classMismatch++;
  const why = REASONS.indexOf(r.재분석_근거); if (why < 0) throw Error('unknown reason ' + r.재분석_근거); c.why[h] = why;
  c.neg[h] = r.선행포함_음수발생 === 'True' ? 1 : 0; c.old[h] = r.비교가능후보 === 'True' ? 1 : 0;
  if (valid) { check.judged++; if (c.neg[h]) check.negDisplayed++; }
  if (c.old[h] && valid && Math.abs(Number(r.재분석_승차직전부담_pct) - Number(r.공급대비승차직전부담_퍼센트)) > 0.01) check.oldComparableDiff++;
}
if (unmatched.size) throw Error('stop_key not in continuous display: ' + [...unmatched].slice(0, 5).join(', ') + ' (' + unmatched.size + ')');
if (Object.keys(cells).length !== displayKeys.size) throw Error('display keys without rows: ' + (displayKeys.size - Object.keys(cells).length));
// 02 노선·방향 요약을 01에서 다시 세어 일치하는지 확인한다(값 보정 없음).
const sums = parseCsv(fs.readFileSync(SUM, 'utf8'));
const tally = {};
for (const r of rows) { const t = (tally[r.노선 + '|' + r.방향] ||= { 전체: 0, 재분석_판정: 0, 직전_고위험: 0, 직전_취약: 0, 종합_고위험: 0, 종합_취약: 0 }); t.전체++; if (r.기록확보율제한제거_판정가능 === 'True') t.재분석_판정++; if (r.재분석_승차직전분류 === '고위험') t.직전_고위험++; if (r.재분석_승차직전분류 === '취약') t.직전_취약++; if (r.재분석_종합분류 === '고위험') t.종합_고위험++; if (r.재분석_종합분류 === '취약') t.종합_취약++; }
for (const s of sums) { const t = tally[s.노선 + '|' + s.방향]; if (!t) throw Error('summary group missing ' + s.노선 + s.방향); for (const k of Object.keys(t)) if (Number(s[k]) !== t[k]) throw Error('summary mismatch ' + s.노선 + ' ' + s.방향 + ' ' + k + ' ' + s[k] + '≠' + t[k]); }
const pack = c => [c.pre, c.post, c.spare, c.cls.join(''), c.tot.join(''), c.why.join(''), c.neg.join(''), c.old.join('')];
const data = {
  schemaVersion: 1,
  meta: { builtAt: new Date().toISOString().slice(0, 10), source: { zip: 'teams/MANSE_No_Coverage_Filter.zip', zipSha256: fs.existsSync(ZIP) ? sha(ZIP) : null, csv: '01_all_50400.csv', csvSha256: sha(SRC) },
    rows: rows.length, stopKeys: Object.keys(cells).length, judged: check.judged, negDisplayed: check.negDisplayed, conservativeJudged: check.judged - check.negDisplayed, classMismatch: check.classMismatch, oldComparableDiff: check.oldComparableDiff, summaryVerified: sums.length,
    note: '기록 확보율 최소 임계값을 없앤 팀 재분석. 2025-12 승하차·2026 공개 배차·45석 가정의 공급 대비 누적 순승차이며 실제 재차 인원·만차가 아닙니다. 지도 등급은 재분석_승차직전분류, 종합(직전·직후 최대)은 별도. 기존 위험점수와 합치지 않습니다. 선행 구간 음수 후 회복(neg=1)은 참고 추정입니다.' },
  days: DAYS, reasons: REASONS, classes: { H: '고위험', V: '취약', O: '기준 미만', U: '산출 불가' },
  fields: ['pre_pct', 'post_pct', 'spare90_ph', 'pre_class', 'total_class', 'reason', 'upstream_negative', 'old_comparable'],
  cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v.map(pack)]))
};
fs.writeFileSync(OUT, '// 자동 생성: data/team_manse_20261205/build_no_coverage.cjs (직접 고치지 마세요)\nwindow.MANSE_NO_COVERAGE = ' + JSON.stringify(data) + ';\n');
console.log(JSON.stringify({ out: path.relative(ROOT, OUT), bytes: fs.statSync(OUT).size, ...data.meta, note: undefined }, null, 1));
