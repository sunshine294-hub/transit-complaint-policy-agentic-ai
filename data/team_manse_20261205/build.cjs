'use strict';
// 팀원 공유 분석(MANSE_20261205_팀원공유.zip의 02_분석결과)을 민원 처리 화면용 작은 자료로 바꾼다.
//   입력: data/team_manse_20261205/raw/*.csv (zip에서 꺼낸 원본, 저장소에는 넣지 않음)
//   출력: vulnerability_map/output/seat_burden.js (window.MANSE_SEAT_BURDEN)
// 팀원 CSV의 정류소번호(5자리 모바일 번호)는 transit.sqlite의 stationId(9자리)와 다르다.
// 같은 노선의 경유 순서(route_stops)에서 정류장 이름을 순서대로 맞춰 stationId를 붙인다(경유 전용 정류장은 건너뜀).
// 사용: node data/team_manse_20261205/build.cjs [출력 경로]
const fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const ROOT = path.resolve(__dirname, '../..'), RAW = path.join(__dirname, 'raw');
const OUT = process.argv[2] || path.join(ROOT, 'vulnerability_map', 'output', 'seat_burden.js');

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
const DAY = { 평일: 'weekday', 토요일: 'saturday', 일요일: 'sunday' };
const n1 = v => { const x = Number(v); return Number.isFinite(x) && String(v).trim() !== '' ? Math.round(x * 10) / 10 : null; };
const n2 = v => { const x = Number(v); return Number.isFinite(x) && String(v).trim() !== '' ? Math.round(x * 100) / 100 : null; };
const norm = s => String(s || '').replace(/\s+/g, '').replace(/[.·]/g, '').replace(/\(경유\)$/, '');

const burdenRows = read('MANSE_12노선_정류장별_좌석공급부담_분석.csv');
const altRows = read('MANSE_취약지점별_대체노선_요약.csv');
const reRows = read('MANSE_90기준_노선별_재배분_결과.csv');

// ---- 정류소번호 → stationId (노선·방향별 이름 순서 맞추기) ----
const db = new DatabaseSync(path.join(ROOT, 'dashboard', 'service', 'transit.sqlite'), { readOnly: true });
const routeId = name => db.prepare('SELECT route_id FROM routes WHERE name=?').all(name).map(r => r.route_id);
const seqOf = id => db.prepare('SELECT rs.stop_sequence seq, rs.stop_id, rs.direction dir, rs.boardable, s.name FROM route_stops rs JOIN stops s USING(stop_id) WHERE route_id=? ORDER BY stop_sequence').all(id);
const groups = new Map(); // 노선|방향 → [{ars,name,seq}]
for (const r of burdenRows) { const k = r.노선 + '|' + r.방향; if (!groups.has(k)) groups.set(k, new Map()); const g = groups.get(k); if (!g.has(r.정류소번호 + '#' + r.분석순번)) g.set(r.정류소번호 + '#' + r.분석순번, { ars: r.정류소번호, name: r.정류소명, seq: Number(r.분석순번) }); }
const arsMap = new Map(); // 노선|방향|ars → stationId
const matchReport = [];
for (const [k, g] of groups) {
  const [route, dir] = k.split('|'), want = [...g.values()].sort((a, b) => a.seq - b.seq);
  let best = null;
  for (const id of routeId(route)) {
    const seq = seqOf(id);
    for (const d of [...new Set(seq.map(s => s.dir))]) {
      // 방향 안에서 이름을 순서대로 맞춘다. 회차 지점을 넘어 이어지는 경우를 위해 전체 순서에서 그 방향 구간부터 시작
      const list = seq.filter(s => s.dir === d && s.boardable !== 0);
      let p = 0; const got = [];
      for (const w of want) {
        const a = norm(w.name), same = s => norm(s.name) === a, near = s => { const b = norm(s.name); return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)); };
        // 이름이 같은 정류장을 먼저 찾고, 없으면 이름이 바뀐 정류장(예: 화성종합경기타운 → 만세구청.화성종합경기타운)을 포함 관계로 찾는다
        let j = list.findIndex((s, i) => i >= p && same(s)); if (j < 0) j = list.findIndex((s, i) => i >= p && near(s));
        if (j >= 0) { got.push([w, list[j]]); p = j + 1; }
      }
      if (!best || got.length > best.got.length) best = { id, d, got };
    }
  }
  for (const [w, s] of best?.got || []) arsMap.set(k + '|' + w.ars, s.stop_id);
  matchReport.push({ group: k, stops: want.length, matched: best?.got.length || 0, direction: best?.d || null, unmatched: want.filter(w => !(best?.got || []).some(([x]) => x === w)).map(w => w.name) });
}
db.close();

// ---- ① 좌석 공급 부담(비교 가능 행만) ----
const dirs = [...new Set(burdenRows.map(r => r.방향))], days = ['weekday', 'saturday', 'sunday'];
const burden = {}; let kept = 0, dropped = 0;
for (const r of burdenRows) {
  if (r.비교가능후보 !== 'True' || r.노선 === '8471') continue;
  const sid = arsMap.get(r.노선 + '|' + r.방향 + '|' + r.정류소번호); if (!sid) { dropped++; continue; }
  const key = r.노선 + '|' + sid; (burden[key] ||= { name: r.정류소명, ars: r.정류소번호, rows: [] }).rows.push([dirs.indexOf(r.방향), days.indexOf(DAY[r.요일]), Number(r.시간대), n1(r.공급대비승차직전부담_퍼센트), n1(r.공급대비승차후부담_퍼센트), n1(r.승차_일평균), n2(r.대상기록일비율), n1(r.가정시간당공급석)]);
  kept++;
}

// ---- ② 취약 조건별 대체노선 후보(가장 나은 1개) ----
const alts = {}; let altKept = 0;
for (const r of altRows) {
  const sid = arsMap.get(r.기존노선 + '|' + r.기존방향 + '|' + r.정류소번호); if (!sid) continue;
  (alts[r.기존노선 + '|' + sid] ||= []).push({ dir: r.기존방향, day: DAY[r.요일], hour: Number(r.시간대), before: n1(r.기존부담률), alt: r.대체노선 || '', altDir: r.대체방향 || '', to: r.공통하차정류소명 || '', toStopId: arsMap.get(r.대체노선 + '|' + r.대체방향 + '|' + r.공통하차정류소번호) || null, baseToStopId: arsMap.get(r.기존노선 + '|' + r.기존방향 + '|' + r.공통하차정류소번호) || null, common: Number(r.공통후행정류소수) || 0, altBefore: n1(r.대체승차전부담률), altAfter: n1(r.대체승차후부담률), drop: n1(r.부담감소폭_pp), spare: n1(r.대체승차후여유석_h), verdict: r.판정 });
  altKept++;
}

// ---- ③ 90% 기준 배차 재배분(검토할 만한 판정만) ----
const SKIP = /미확인|자료 부족|공급가정 제외/;
const realloc = reRows.filter(r => !SKIP.test(r.최종판정)).map(r => ({
  route: r.노선, dir: r.방향, day: DAY[r.요일], seatsPerHour: n1(r.시간당공급석), moved: Number(r.이동편수) || 0,
  addHours: String(r.아침추가시 || '').split('+').filter(Boolean).map(Number), cutHours: String(r.저녁감소시 || '').split('+').filter(Boolean).map(Number),
  morningBefore: n1(r.아침최대_기존), morningAfter: n1(r.아침최대_변경),
  eveningStop: r.저녁최대증가_정류장 || '', eveningHour: n1(r.저녁최대증가_시간), eveningBefore: n1(r.저녁최대증가_기존), eveningAfter: n1(r.저녁최대증가_변경),
  over90Before: n1(r.전일비교행90이상_기존), over90After: n1(r.전일비교행90이상_변경),
  residualMax: n1(r.전일비교행최대_변경), residualStop: r.전일비교행최대_정류장 || '', residualHour: n1(r.전일비교행최대_시간),
  verdict: r.최종판정, caution: r.저녁최대증가_비고 || ''
}));

// ---- ④ 대표 목적지 상위 3~5곳 범위(조교 피드백 2026-12-05: 상위 3·5 결과 비교) ----
// 팀원 「광역버스 대체노선 및 수용가능여부.csv」의 규칙을 그대로 따른다(298건 재현 검증, 아래 verifyTeam).
//   대표 목적지 = 같은 노선·방향·요일, 출발 정류장보다 뒤 순번, 출발 시각~2시간 뒤(h..h+2) 하차_일평균 합 상위 N(정류소명 기준)
//   직결 후보 = 다른 노선이 같은 정류소번호를 지나고 그 뒤에 같은 이름 정류장이 있음(방향 무관, 운행 시각 미확인)
// 화면은 N=3과 N=5를 함께 보여 범위로 안내한다. 하차 비중은 후행 하차 전체 대비 %이며 실제 OD가 아니다.
const DEST_MAX = 5, DEST_HOURS = 2;
const coordOf = (() => { const g = new DatabaseSync(path.join(ROOT, 'dashboard', 'service', 'transit.sqlite'), { readOnly: true }); try { return new Map(g.prepare('SELECT stop_id, lon, lat FROM stops').all().filter(s => Number.isFinite(s.lon) && Number.isFinite(s.lat)).map(s => [String(s.stop_id), { lon: Math.round(s.lon * 1e6) / 1e6, lat: Math.round(s.lat * 1e6) / 1e6 }])); } finally { g.close(); } })();
const byRDD = new Map(); // 노선|방향|요일 → 행
for (const r of burdenRows) { const k = r.노선 + '|' + r.방향 + '|' + r.요일; if (!byRDD.has(k)) byRDD.set(k, []); byRDD.get(k).push(r); }
const lineOf = new Map(); // 노선|방향|요일 → 순번 순 정류장 [{seq,ars,name}]
for (const [k, rows] of byRDD) { const m = new Map(); for (const r of rows) m.set(Number(r.분석순번), { seq: Number(r.분석순번), ars: r.정류소번호, name: r.정류소명 }); lineOf.set(k, [...m.values()].sort((a, b) => a.seq - b.seq)); }
const recordAt = new Map(), routeHourAt = new Map(); // 노선|방향|요일|정류소번호|시간대 → 대상기록일수>0, 노선|방향|요일|시간대 → 어느 정류장이든 기록
for (const r of burdenRows) if (Number(r.대상기록일수) > 0) { recordAt.set([r.노선, r.방향, r.요일, r.정류소번호, r.시간대].join('|'), true); routeHourAt.set([r.노선, r.방향, r.요일, r.시간대].join('|'), true); }
// GBIS 노선 원장 첫차·막차(extract_route_times.py → route_times.csv). 상행 = 기점 출발, 하행 = 종점 출발.
// 팀 노선의 첫·끝 정류장 이름을 원장 기점·종점과 맞춰 방향을 정한다(같은 번호의 다른 지역 노선은 여기서 빠짐).
const TRAVEL_SLACK_MIN = 90; // 기점 출발 뒤 이 정류장까지 오는 시간 여유(정류장별 소요시간 자료 없음)
const routeTimes = (() => {
  const f = path.join(__dirname, 'route_times.csv'); if (!fs.existsSync(f)) return new Map();
  const norm = s => String(s || '').replace(/\(.*?\)|\s/g, ''), same = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
  const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const rows = parseCsv(fs.readFileSync(f, 'utf8')), out = new Map();
  for (const [k, line] of lineOf) {
    const [route, dir, day] = k.split('|'); if (day !== '평일') continue;
    const first = line[0]?.name, last = line.at(-1)?.name;
    for (const t of rows.filter(t => t.노선번호 === route)) {
      const up = same(first, t.기점) || same(last, t.종점), down = same(first, t.종점) || same(last, t.기점);
      if (up === down) continue;
      const F = toMin(up ? t.상행첫차 : t.하행첫차); let L = toMin(up ? t.상행막차 : t.하행막차); if (F == null || L == null) continue; if (L < F) L += 1440;
      const prev = out.get(route + '|' + dir);
      out.set(route + '|' + dir, { first: prev ? Math.min(prev.first, F) : F, last: prev ? Math.max(prev.last, L) : L, weekday: t.주중배차간격, weekend: t.주말배차간격, routeId: t.노선ID, side: up ? '상행' : '하행' });
    }
  }
  return out;
})();
const hhmm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
// 운행 시간 판정: 0 원장 없음, 1 첫차~막차(+여유) 안, 2 밖
function windowCode(route, dir, hour) {
  const t = routeTimes.get(route + '|' + dir); if (!t) return 0;
  const inside = h => h * 60 + 59 >= t.first && h * 60 <= t.last + TRAVEL_SLACK_MIN;
  return inside(hour) || inside(hour + 24) ? 1 : 2;
}
function directAlts(cond, destName) {
  const out = [];
  for (const [k, line] of lineOf) {
    const [route, dir, day] = k.split('|'); if (day !== cond.요일 || route === cond.노선) continue;
    const i = line.findIndex(s => s.ars === cond.정류소번호); if (i < 0) continue;
    if (!line.slice(i + 1).some(s => s.name === destName)) continue;
    const h = Number(cond.시간대), at = hh => !!recordAt.get([route, dir, day, cond.정류소번호, hh].join('|'));
    // 운행 근거: 2 그 정류장·그 시간대 기록, 1 그 정류장 앞뒤 1시간 기록 또는 그 시간대 노선 다른 정류장 기록, 0 기록 없음
    const tier = at(h) ? 2 : at(h - 1) || at(h + 1) || routeHourAt.get([route, dir, day, h].join('|')) ? 1 : 0;
    // 기록이 없으면 그 요일에 이 정류장(없으면 노선 전체)에서 기록이 있는 가장 가까운 앞·뒤 시간대(GBIS 첫차~막차만으로는 배차 공백·요일 차이를 모름)
    let prev = -1, next = -1;
    if (tier === 0) {
      const runs = hh => at(hh) || false, runsRoute = hh => !!routeHourAt.get([route, dir, day, hh].join('|'));
      for (const f of [runs, runsRoute]) { for (let hh = h - 1; hh >= 0 && prev < 0; hh--) if (f(hh)) prev = hh; for (let hh = h + 1; hh <= 23 && next < 0; hh++) if (f(hh)) next = hh; if (prev >= 0 || next >= 0) break; }
    }
    out.push({ route, dir, tier, win: windowCode(route, dir, h), prev, next });
  }
  return out;
}
function destinationsOf(cond) {
  const h0 = Number(cond.시간대), seq = Number(cond.분석순번), agg = new Map();
  for (const r of byRDD.get(cond.노선 + '|' + cond.방향 + '|' + cond.요일) || []) {
    const h = Number(r.시간대); if (Number(r.분석순번) <= seq || h < h0 || h > h0 + DEST_HOURS) continue;
    const a = agg.get(r.정류소명) || { name: r.정류소명, ars: r.정류소번호, w: 0 }; a.w += Number(r.하차_일평균) || 0; agg.set(r.정류소명, a);
  }
  const all = [...agg.values()].filter(a => a.w > 0).sort((a, b) => b.w - a.w), total = all.reduce((s, a) => s + a.w, 0);
  return { total, top: all.slice(0, DEST_MAX).map(a => ({ ...a, share: total ? a.w / total * 100 : 0 })) };
}
const destNames = [], destIdx = new Map(), altCodes = [], altIdx = new Map();
const nameId = d => { const key = d.name; if (!destIdx.has(key)) { destIdx.set(key, destNames.length); destNames.push([d.name, d.ars]); } return destIdx.get(key); };
const altId = a => { const key = a.route + '|' + a.dir; if (!altIdx.has(key)) { const t = routeTimes.get(key); altIdx.set(key, altCodes.length); altCodes.push(t ? [a.route, a.dir, t.weekday, t.weekend, hhmm(t.first), hhmm(t.last)] : [a.route, a.dir]); } return altIdx.get(key); };
const destRange = {}; let destKept = 0, destVuln = 0, destUnmatched = 0; const computed = new Map();
for (const r of burdenRows) {
  if (r.비교가능후보 !== 'True' || r.노선 === '8471' || !(Number(r.승차_일평균) >= 1)) continue;
  const d = destinationsOf(r), withAlts = d.top.map(x => ({ ...x, alts: directAlts(r, x.name) }));
  computed.set([r.노선, r.방향, r.요일, r.시간대, r.정류소번호].join('|'), withAlts.map(x => ({ name: x.name, share: x.share, direct: x.alts.length })));
  const sid = arsMap.get(r.노선 + '|' + r.방향 + '|' + r.정류소번호); if (!sid) { destUnmatched++; continue; }
  const dests = withAlts.map(x => [nameId(x), Math.round(x.share * 100) / 100, x.alts.map(a => a.tier ? altId(a) * 16 + a.tier * 4 + a.win : [altId(a) * 16 + a.win, a.prev, a.next])]);
  const before = n1(r.공급대비승차직전부담_퍼센트);
  (destRange[r.노선 + '|' + sid] ||= { name: r.정류소명, ars: r.정류소번호, ...(coordOf.get(sid) || {}), rows: [] }).rows.push([dirs.indexOf(r.방향), days.indexOf(DAY[r.요일]), Number(r.시간대), n1(r.승차_일평균), before, dests]);
  destKept++; if (before >= 80) destVuln++;
}
// 팀원 CSV(상위 3)와 대조: 대표 목적지 목록·포괄 비율·직결 후보 수
function verifyTeam() {
  const f = path.join(ROOT, 'teams', '광역버스 대체노선 및 수용가능여부.csv'); if (!fs.existsSync(f)) return { checked: 0, note: '팀원 CSV 없음' };
  const rows = parseCsv(fs.readFileSync(f, 'utf8')); let names = 0, cover = 0, direct = 0, missing = 0;
  for (const t of rows) {
    const got = computed.get([t.기존노선, t.기존방향, t.요일, t.출발시간대, t.출발정류소번호].join('|')); if (!got) { missing++; continue; }
    const top3 = got.slice(0, 3);
    if (top3.map(x => x.name).join(' | ') === t.대표목적지목록) names++;
    if (Math.abs(top3.reduce((s, x) => s + x.share, 0) - Number(t.대표목적지_관측하차포괄_pct)) < 0.01) cover++;
    if (top3.filter(x => x.direct > 0).length === Number(t.직결후보목적지수)) direct++;
  }
  return { checked: rows.length, names, cover, direct, missing };
}
const destCheck = verifyTeam();
if (destCheck.checked && (destCheck.names !== destCheck.checked || destCheck.cover !== destCheck.checked || destCheck.direct !== destCheck.checked)) console.error('경고: 팀원 CSV 상위 3 재현 불일치 ' + JSON.stringify(destCheck));
const destData = {
  meta: { builtAt: new Date().toISOString().slice(0, 10), source: '팀원 공유 MANSE_20261205 · 좌석공급부담 분석(2025-12 승하차)', rule: '출발 정류장 뒤, 출발 시각~2시간 뒤 관측 하차 상위 3~5곳(정류소명 기준). 직결 = 다른 노선이 같은 정류소번호를 지나고 그 뒤에 같은 이름 정류장이 있음.', note: '하차 비중은 후행 정류장 하차 합계 대비이며 실제 출발지-목적지(OD)가 아닙니다. 중간 정류장 승차자의 하차가 섞여 있습니다. 직결 노선의 좌석 여유·이동시간은 확인하지 않았습니다.', altCode: 'altIdx*16 + 운행근거*4 + 운행시간. 운행근거 2 = 그 정류장·그 시간대 승하차 기록, 1 = 그 정류장 앞뒤 1시간 기록 또는 그 시간대 같은 노선 다른 정류장 기록, 0 = 기록 없음(이때는 [code, 앞 운행 시간대, 뒤 운행 시간대], 없으면 -1). 운행시간 1 = GBIS 노선 원장 첫차~막차(+' + TRAVEL_SLACK_MIN + '분 이동 여유) 안, 2 = 밖, 0 = 원장 없음. 기록 없음 + 첫차~막차 안 = 그 요일 그 시간대에 노선 어느 정류장에도 한 달간 기록이 없는 운행 공백.', timetable: 'GBIS 노선 원장(GGD_RouteInfo_M.xlsx) 첫차·막차·배차간격, 요일 구분 없음', rows: destKept, vulnerable: destVuln, droppedUnmatched: destUnmatched, verify: destCheck },
  dirs, days, names: destNames, alts: altCodes, stops: destRange
};
const DEST_OUT = path.join(path.dirname(OUT === '-' ? path.join(ROOT, 'vulnerability_map', 'output', 'x') : OUT), 'dest_range.js');
if (OUT !== '-') { fs.writeFileSync(DEST_OUT, '// 자동 생성: data/team_manse_20261205/build.cjs (직접 고치지 마세요)\nwindow.MANSE_DEST_RANGE = ' + JSON.stringify(destData) + ';\n'); console.log('wrote ' + DEST_OUT); }
console.error(JSON.stringify({ destRows: destKept, destVulnerable: destVuln, teamCheck: destCheck }));

const data = {
  meta: {
    builtAt: new Date().toISOString().slice(0, 10), source: '팀원 공유 MANSE_20261205 · 02_분석결과',
    basis: '2025년 12월 광역버스 승하차 + 2026년 공개 배차 + 차량당 45석 가정',
    note: '공급부담률 = 같은 시간대 누적 순승차 근사량 ÷ 시간당 추정 공급석. 실제 차내 재차인원·만차 확률·미탑승 수요가 아닙니다. 100% 초과는 공급 가정 검증 신호입니다. 90%는 연구상 정책 목표이며 공식 기준이 아닙니다.',
    altNote: '대체노선 후보는 같은 정류장에서 탈 수 있고 하차 가능 정류장이 겹치는 노선입니다. 실제 목적지·이동시간·환승은 검증하지 않았습니다.',
    reallocNote: '같은 노선·방향·요일 안에서 저녁 운행 1~2편을 오전으로 옮긴 모형 계산입니다(총 운행 유지). 실제 시간표·회차·운전원 배치는 검증하지 않았습니다.',
    rows: kept, droppedUnmatched: dropped, alternatives: altKept, match: matchReport
  },
  dirs, days, burden, alts, realloc
};
const js = '// 자동 생성: data/team_manse_20261205/build.cjs (직접 고치지 마세요)\nwindow.MANSE_SEAT_BURDEN = ' + JSON.stringify(data) + ';\n';
try { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, js); console.log('wrote ' + OUT + ' (' + js.length + ' bytes)'); }
catch (e) { if (OUT !== '-') console.error('write failed: ' + e.message); }
if (process.argv[2] === '-') process.stdout.write(js);
const bad = matchReport.filter(m => m.matched < m.stops);
console.error(JSON.stringify({ rows: kept, droppedUnmatched: dropped, alternatives: altKept, realloc: realloc.length, groups: matchReport.length, partial: bad.map(m => m.group + ' ' + m.matched + '/' + m.stops + ' ' + m.unmatched.slice(0, 4).join(',')) }, null, 1));
