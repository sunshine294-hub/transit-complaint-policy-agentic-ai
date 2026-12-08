'use strict';
// 팀 CSV의 조건별 합산 수송여력만 가져온다. 목적지별/대체노선별 할당을 추정하지 않는다.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');
const ROOT = path.resolve(__dirname, '../..');
const SOURCE = 'teams/광역버스 대체노선 및 수용가능여부.csv';
const REGISTRY = 'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv';
const DAY = { 평일: 'weekday', 토요일: 'saturday', 일요일: 'sunday' };
const SCENARIOS = [90, 100].flatMap(threshold => [25, 50, 100].map(conversion => ({ threshold, conversion })));
function parseCsv(text) {
  const rows = []; let row = [], value = '', quoted = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else quoted = false; } else value += c; }
    else if (c === '"') { if (value) throw Error('CSV quote inside unquoted field'); quoted = true; }
    else if (c === ',') { row.push(value); value = ''; }
    else if (c === '\n') { row.push(value.replace(/\r$/, '')); if (row.some(Boolean)) rows.push(row); row = []; value = ''; }
    else value += c;
  }
  if (quoted) throw Error('Unclosed CSV quote');
  if (value || row.length) { row.push(value.replace(/\r$/, '')); rows.push(row); }
  const headers = rows.shift() || []; if (!headers.length || new Set(headers).size !== headers.length) throw Error('Missing/duplicate CSV headers');
  return rows.map((r, i) => { if (r.length !== headers.length) throw Error('CSV column count at row ' + (i + 2)); return Object.fromEntries(headers.map((h, j) => [h, r[j]])); });
}
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const mobile = value => /^\d{1,5}$/.test(String(value || '').trim()) ? String(value).trim().padStart(5, '0') : null;
function n(row, name) { const text = row[name]; if (text == null || !/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim()) || !Number.isFinite(Number(text))) throw Error(row.조건ID + ': invalid number ' + name); return Number(text); }
function check(ok, label, row) { if (!ok) throw Error((row?.조건ID || '') + ': ' + label); }
function near(a, b, tolerance = 0.000002) { return Math.abs(a - b) <= tolerance; }
function checkedRow(row) {
  const hour = n(row, '출발시간대'), representativeCount = n(row, '대표목적지수'), verifiedDestinationCount = n(row, '직결자료검증목적지수'), structuralCount = n(row, '구조후보목적지수'), directCount = n(row, '직결후보목적지수');
  check(Object.hasOwn(DAY, row.요일) && Number.isInteger(hour) && hour >= 0 && hour <= 23, 'invalid day/hour', row);
  check(Number.isInteger(representativeCount) && representativeCount > 0 && Number.isInteger(verifiedDestinationCount) && verifiedDestinationCount >= 0 && verifiedDestinationCount <= representativeCount, 'invalid destination coverage', row);
  check(Number.isInteger(structuralCount) && structuralCount >= 0 && structuralCount <= representativeCount, 'invalid candidate count', row);
  check(Number.isInteger(directCount) && directCount >= verifiedDestinationCount && directCount <= structuralCount, 'invalid direct candidate count', row);
  for (const [left, right] of [['route', '기존노선'], ['direction', '기존방향'], ['day_type', '요일'], ['hour', '출발시간대'], ['stop_id', '출발정류소번호']]) check(row[left] === row[right], 'conflicting identity ' + left, row);
  const boarding = n(row, '관측승차_명h'), cover = n(row, '대표목적지포괄_pct');
  check(boarding > 0 && cover > 0 && cover <= 100, 'invalid modeled demand basis', row);
  check(near(n(row, 'verified_od_pct'), verifiedDestinationCount / representativeCount * 100, 0.000051), 'coverage percent mismatch', row);
  const destinations = String(row.대표목적지목록 || '').split(' | ').filter(Boolean);
  check(destinations.length === representativeCount && new Set(destinations).size === destinations.length, 'representative destination list mismatch', row);
  const scenarios = {};
  for (const { threshold, conversion } of SCENARIOS) {
    const prefix = threshold + '기준_' + conversion + '전환_', demand = n(row, prefix + '대상명h'), allocated = n(row, prefix + '수용명h'), rate = n(row, prefix + '수용률_pct');
    check(demand > 0 && allocated >= 0 && allocated <= demand + 0.000001 && rate >= 0 && rate <= 100, 'invalid scenario bounds ' + prefix, row);
    check(near(demand, boarding * cover / 100 * conversion / 100), 'scenario demand mismatch ' + prefix, row);
    const rateTolerance = 0.00000051 + 100 * 0.0000005 / demand + 100 * allocated * 0.0000005 / demand ** 2;
    check(near(rate, allocated / demand * 100, rateTolerance), 'scenario rate mismatch ' + prefix, row);
    check(['True', 'False'].includes(row[prefix + '전량수용']), 'invalid full flag ' + prefix, row);
    const full = demand > 0 && allocated >= demand - 0.000001;
    check((row[prefix + '전량수용'] === 'True') === full, 'scenario full flag mismatch ' + prefix, row);
    const status = verifiedDestinationCount === 0 ? 'unknown' : full ? 'full' : allocated > 0 ? 'partial' : 'zero';
    check(verifiedDestinationCount > 0 || allocated === 0, 'allocation without capacity-checked destination', row);
    scenarios[threshold + ':' + conversion] = { threshold, conversion, demand, allocated: status === 'unknown' ? null : allocated, rate: status === 'unknown' ? null : rate,
      unallocated: status === 'unknown' ? null : Math.max(0, Number((demand - allocated).toFixed(6))), status,
      reason: status === 'unknown' ? (structuralCount === 0 ? 'candidate_unconfirmed' : 'capacity_unverified') : null };
    if (conversion === 100) {
      const english = 'capacity_' + threshold + '_';
      check(near(n(row, english + 'allocated_ph'), allocated) && near(n(row, english + 'demand_ph'), demand) && near(n(row, english + 'rate_pct'), rate), 'duplicate aggregate mismatch ' + threshold, row);
      check(near(n(row, english + 'unallocated_ph'), Math.max(0, demand - allocated)), 'unallocated mismatch ' + threshold, row);
    }
  }
  for (const conversion of [25, 50, 100]) {
    const a = scenarios['90:' + conversion], b = scenarios['100:' + conversion];
    if (a.allocated != null) check(b.allocated >= a.allocated - 0.000001, 'threshold monotonicity', row);
  }
  for (const threshold of [90, 100]) for (const [a, b] of [[25, 50], [50, 100]]) {
    const left = scenarios[threshold + ':' + a], right = scenarios[threshold + ':' + b];
    if (left.allocated != null) check(right.allocated >= left.allocated - 0.000001, 'conversion monotonicity', row);
  }
  return { id: row.조건ID, route: row.기존노선, direction: row.기존방향, dayType: DAY[row.요일], hour, mobileNo: mobile(row.출발정류소번호), stopName: row.출발정류소명,
    destinations, representativeCount, verifiedDestinationCount, coveragePct: verifiedDestinationCount / representativeCount * 100, representativeBoardingCoveragePct: cover,
    observedBoardings: boarding, sourceBasis: row.추가수용_분석기준, scenarios };
}
function buildCapacity({ sourceText, seatData, destData, registryText, routeIdsByName = null, riskData = null, currentMembership = null, savedScenarioRows = [], ledgerAudit = null, sourceHash, registryHash, builtAt = new Date().toISOString(), sourceName = SOURCE }) {
  const input = parseCsv(sourceText), registry = parseCsv(registryText), byMobile = new Map(), conditions = [], excluded = [], ids = new Set(), sourceKeys = new Set(), conditionKeys = new Set();
  for (const r of registry) { const ars = mobile(r.mobileNo); if (!ars) continue; if (!byMobile.has(ars)) byMobile.set(ars, []); byMobile.get(ars).push(r); }
  for (const raw of input) {
    const row = checkedRow(raw), sourceKey = [row.route, row.direction, row.mobileNo, row.dayType, row.hour].join('|');
    check(row.id && !ids.has(row.id), 'duplicate/empty condition id', raw); ids.add(row.id);
    check(row.mobileNo && !sourceKeys.has(sourceKey), 'duplicate/invalid source condition key', raw); sourceKeys.add(sourceKey);
    const candidates = (data, field) => Object.entries(data?.[field] || {}).filter(([key, value]) => key.split('|')[0] === row.route && mobile(value.ars) === row.mobileNo &&
      value.rows.some(r => data.dirs[r[0]] === row.direction && data.days[r[1]] === row.dayType && r[2] === row.hour)).map(([key]) => key.split('|')[1]);
    const seatIds = new Set(candidates(seatData, 'burden')), destIds = new Set(candidates(destData, 'stops'));
    let mapped = [...seatIds].filter(id => destIds.has(id));
    const riskIds = new Set(Object.entries(riskData?.stops || {}).filter(([key, entries]) => key.split('|')[0] === row.route && entries.some(p => mobile(p.ars) === row.mobileNo && p.dir === row.direction && p.rows.some(r => riskData.days[r[0]] === row.dayType && r[1] === row.hour))).map(([key]) => key.split('|')[1]));
    const trustedCurrentId = riskIds.size === 1 && routeIdsByName?.[row.route]?.length === 1 && currentMembership?.has(row.route + '|' + [...riskIds][0]) ? [...riskIds][0] : null;
    let recoveredMapping = false;
    if (!mapped.length && trustedCurrentId) { mapped = [trustedCurrentId]; recoveredMapping = true; }
    let reason = mapped.length === 1 ? null : mapped.length ? 'ambiguous_generated_mapping' : 'no_exact_generated_mapping';
    const hits = byMobile.get(row.mobileNo) || [], registryIds = new Set(hits.map(r => r.stationId));
    if (!reason && registryIds.size !== 1 && !(registryIds.size === 0 && trustedCurrentId === mapped[0])) reason = registryIds.size ? 'ambiguous_registry_identity' : 'registry_identity_missing';
    if (!reason && registryIds.size && !registryIds.has(mapped[0])) reason = 'registry_station_id_conflict';
    if (!reason && !/^\d{9}$/.test(mapped[0])) reason = 'invalid_station_id';
    const routeIds = routeIdsByName?.[row.route];
    if (!reason && routeIdsByName && (!routeIds?.length || !hits.some(r => r.stationId === mapped[0] && routeIds.includes(r.route_id))) && trustedCurrentId !== mapped[0]) reason = 'registry_route_membership_missing';
    // 대표 목적지 자료도 그 시각의 방향과 상위 3개 목적지가 일치할 때만 연결한다.
    if (!reason) {
      const d = destData.stops[row.route + '|' + mapped[0]];
      const saved = savedScenarioRows.filter(r => r.condition_id === row.id && r.route === row.route && r.direction === row.direction && mobile(r.stop_id) === row.mobileNo && DAY[r.day_type] === row.dayType && Number(r.hour) === row.hour && r.threshold_pct === '90' && r.transfer_pct === '100');
      const savedExact = saved.length === 1 && JSON.stringify(saved[0].destination_list.split(' | ')) === JSON.stringify(row.destinations) && near(Number(saved[0].demand_ph), row.scenarios['90:100'].demand, 0.000003);
      if (!d && recoveredMapping && savedExact) { row.destinationEvidence = 'saved_scenario_exact_condition_and_destinations'; }
      else if (!d) reason = 'destination_evidence_missing';
      if (d) {
      const directions = new Set(d.rows.filter(r => destData.days[r[1]] === row.dayType && r[2] === row.hour).map(r => destData.dirs[r[0]]));
      if (directions.size !== 1 || !directions.has(row.direction)) reason = 'ambiguous_destination_direction';
      const exact = d.rows.filter(r => destData.days[r[1]] === row.dayType && r[2] === row.hour && destData.dirs[r[0]] === row.direction);
      if (!reason && exact.length !== 1) reason = 'ambiguous_destination_condition';
      if (!reason) {
        const top3 = exact[0][5].slice(0, 3), names = top3.map(d => destData.names[d[0]]?.[0]);
        if (JSON.stringify(names) !== JSON.stringify(row.destinations)) reason = 'representative_destinations_conflict';
        else if (!near(top3.reduce((sum, d) => sum + d[1], 0), row.representativeBoardingCoveragePct, top3.length * 0.005 + 0.000051)) reason = 'representative_coverage_conflict';
      }
      }
    }
    if (reason) { excluded.push({ id: row.id, route: row.route, direction: row.direction, dayType: row.dayType, hour: row.hour, mobileNo: row.mobileNo, reason }); continue; }
    row.stopId = mapped[0]; row.key = [row.route, row.direction, row.stopId, row.dayType, row.hour].join('|');
    row.mappingEvidence = recoveredMapping || !registryIds.size ? 'risk_condition_and_current_registered_route' : 'legacy_generated_and_registry';
    check(!conditionKeys.has(row.key), 'duplicate resolved condition key', raw); conditionKeys.add(row.key); conditions.push(row);
  }
  const exclusionCounts = {}; for (const r of excluded) exclusionCounts[r.reason] = (exclusionCounts[r.reason] || 0) + 1;
  const statusCounts = {}; for (const row of conditions) { const status = row.scenarios['90:100'].status; statusCounts[status] = (statusCounts[status] || 0) + 1; }
  return { schemaVersion: 1, meta: { source: sourceName, sourceName: path.basename(sourceName), sourceId: 'team-metro-capacity-20261205', sha256: sourceHash || sha256(sourceText), registry: REGISTRY, registrySha256: registryHash || sha256(registryText), builtAt,
    scope: 'condition_aggregate', ledgerVerified: false, ledgerAudit, recoveredMappings: conditions.filter(r => r.mappingEvidence === 'risk_condition_and_current_registered_route').length, basis: '2025-12 광역버스 승하차 + 2026년 공개 배차 + 차량당 45석 가정',
    sourceRows: input.length, matchedRows: conditions.length, excludedRows: excluded.length, exclusionCounts, statusCounts,
    mapping: '기존 좌석·대표목적지·GBIS 원장 연결을 우선합니다. 누락 조건은 risk_score의 같은 노선·방향·ARS·요일·시간의 유일한 ID와 현재 SQLite 노선 경유를 대조하고, 목적지 누락은 04의 정확한 조건·목록·수요로 검증합니다.',
    scenarioValidation: '6개 시나리오별 수요·배정량·수용률·잔여량·전량 판정·단조성 산술 검증. 최적화 재계산은 수행하지 않음.',
    limits: ['조건별 독립 수용률은 대표 목적지 전체의 합산 모형 결과입니다. 12·21의 공동 배정값을 특정 대체노선의 최대 수용률이나 실제 빈자리로 바꾸지 않습니다.',
      '07의 후보 경로·12의 목적지별 공동 배정·21의 노선별 공동 배정 장부가 있습니다. 입력 장부의 산술 대조와 공유구간 최적화의 독립 재현은 구분하며, 저장 정책값을 새 결과로 덮어쓰지 않습니다.',
      '직결자료 확인 목적지 비율은 실제 OD 검증률이 아닙니다. 미검증 목적지는 수용 여력 부족으로 판정하지 않습니다.',
      '조건과 6개 시나리오는 각각 독립입니다. 여러 조건의 수용 인원을 합산할 수 없습니다.',
      '실제 빈자리·현재 운행·탑승 가능 여부·미탑승 수요·이동시간·환승을 검증한 값이 아닙니다.',
      '90%는 연구상 정책 목표이고 100%도 차량별 만차 기준이 아닙니다. 일반·마을버스에는 적용하지 않습니다.'] },
    routes: [...new Set(input.map(r => r.기존노선))].sort(), conditions, excluded };
}
function loadGenerated(file, key) { const context = { window: {} }; vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file, timeout: 5000 }); if (!context.window[key]) throw Error('Missing ' + key); return context.window[key]; }
function main() {
  const source = fs.readFileSync(path.join(ROOT, SOURCE)), registry = fs.readFileSync(path.join(ROOT, REGISTRY));
  const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(path.join(ROOT, 'dashboard/service/transit.sqlite'), { readOnly: true }), routeIdsByName = {}, currentMembership = new Set();
  try {
    for (const r of db.prepare('SELECT name,route_id FROM routes').all()) (routeIdsByName[r.name] ||= []).push(String(r.route_id));
    for (const r of db.prepare('SELECT r.name,rs.stop_id FROM route_stops rs JOIN routes r USING(route_id) WHERE rs.boardable IS NOT 0').all()) currentMembership.add(r.name + '|' + r.stop_id);
  } finally { db.close(); }
  const riskData = loadGenerated(path.join(ROOT, 'vulnerability_map/output/risk_score.js'), 'MANSE_RISK_SCORE');
  const savedScenarioRows = parseCsv(fs.readFileSync(path.join(__dirname, 'raw/ui_20261207/04_stop_alternative_scenarios.csv'), 'utf8'));
  const ledgerAudit = require('./capacity-evidence.cjs').loadLedgerAudit(ROOT, parseCsv);
  const result = buildCapacity({ sourceText: source.toString('utf8'), sourceHash: sha256(source), registryText: registry.toString('utf8'), registryHash: sha256(registry), routeIdsByName, currentMembership, riskData, savedScenarioRows, ledgerAudit,
    seatData: loadGenerated(path.join(ROOT, 'vulnerability_map/output/seat_burden.js'), 'MANSE_SEAT_BURDEN'), destData: loadGenerated(path.join(ROOT, 'vulnerability_map/output/dest_range.js'), 'MANSE_DEST_RANGE') });
  result.meta.mappingInputHashes = Object.fromEntries(['vulnerability_map/output/seat_burden.js', 'vulnerability_map/output/dest_range.js', 'vulnerability_map/output/risk_score.js', 'data/team_manse_20261205/raw/ui_20261207/04_stop_alternative_scenarios.csv'].map(file => [file, sha256(fs.readFileSync(path.join(ROOT, file)))]));
  result.meta.currentMembershipSha256 = sha256(JSON.stringify([...currentMembership].sort()));
  const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'vulnerability_map/output/metro_capacity.js');
  fs.writeFileSync(output, '// 자동 생성: data/team_manse_20261205/build_capacity.cjs\nwindow.MANSE_METRO_CAPACITY = ' + JSON.stringify(result) + ';\n');
  console.log(JSON.stringify({ output, ...result.meta }, null, 2));
}
if (require.main === module) main();
module.exports = { parseCsv, checkedRow, buildCapacity, loadGenerated };
