'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { parseCsv, checkedRow, buildCapacity, loadGenerated } = require('./build_capacity.cjs');
const ROOT = path.resolve(__dirname, '../..');
const sourceText = fs.readFileSync(path.join(ROOT, 'teams/광역버스 대체노선 및 수용가능여부.csv'), 'utf8'), source = parseCsv(sourceText);
const registryText = fs.readFileSync(path.join(ROOT, 'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'), 'utf8');
const seatData = loadGenerated(path.join(ROOT, 'vulnerability_map/output/seat_burden.js'), 'MANSE_SEAT_BURDEN');
const destData = loadGenerated(path.join(ROOT, 'vulnerability_map/output/dest_range.js'), 'MANSE_DEST_RANGE');
const csv = rows => { const keys = Object.keys(rows[0]), q = s => '"' + String(s).replace(/"/g, '""') + '"'; return [keys, ...rows.map(r => keys.map(k => r[k]))].map(r => r.map(q).join(',')).join('\n'); };
const build = (rows, extra = {}) => buildCapacity({ sourceText: csv(rows), registryText, seatData, destData, builtAt: 'test-fixture', ...extra });

test('all 298 source conditions validate six distinct scenarios; strict identity leaves 282 connected', () => {
  const result = buildCapacity({ sourceText, registryText, seatData, destData, builtAt: 'test-fixture' });
  assert.equal(result.meta.sourceRows, 298); assert.equal(result.conditions.length, 282); assert.equal(result.excluded.length, 16);
  assert.equal(result.meta.scope, 'condition_aggregate'); assert.equal(result.meta.ledgerVerified, false); assert.match(result.meta.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.meta.exclusionCounts, { registry_identity_missing: 6, no_exact_generated_mapping: 10 });
  assert.deepEqual(result.meta.statusCounts, { partial: 57, unknown: 191, full: 25, zero: 9 });
  assert.equal(new Set(result.conditions.map(r => r.key)).size, 282);
  for (const c of result.conditions) {
    assert.match(c.stopId, /^\d{9}$/); assert.equal(Object.keys(c.scenarios).length, 6);
    for (const scenario of Object.values(c.scenarios)) {
      if (scenario.status === 'unknown') { assert.equal(scenario.allocated, null); assert.equal(scenario.rate, null); assert.equal(scenario.unallocated, null); }
      else { assert(scenario.demand > 0); assert(scenario.allocated >= 0); assert(scenario.unallocated >= 0); }
    }
  }
});
test('status is computed from each checked scenario, never copied from English 100 percent scenario labels', () => {
  const r = { ...source[0], capacity_90_status: '전량 수용', capacity_100_status: '전량 수용' }, c = checkedRow(r);
  assert.equal(c.scenarios['90:25'].status, 'partial'); assert.equal(c.scenarios['90:100'].status, 'partial');
  assert.equal(c.scenarios['90:25'].demand, Number(r['90기준_25전환_대상명h']));
  assert.equal(c.scenarios['90:25'].allocated, Number(r['90기준_25전환_수용명h']));
  assert.notEqual(c.scenarios['90:25'].allocated, c.scenarios['90:100'].allocated);
  assert.equal(c.scenarios['90:25'].unallocated, Number((c.scenarios['90:25'].demand - c.scenarios['90:25'].allocated).toFixed(6)));
});
test('unverified zero values remain unknown; verified zero and partial destination coverage remain explicit', () => {
  const unknown = source.find(r => r.직결자료검증목적지수 === '0'), zero = source.find(r => r.직결자료검증목적지수 !== '0' && Number(r['90기준_100전환_수용명h']) === 0);
  assert.equal(checkedRow(unknown).scenarios['90:100'].status, 'unknown');
  assert.equal(checkedRow(zero).scenarios['90:100'].status, 'zero');
  assert(checkedRow(source[0]).verifiedDestinationCount < checkedRow(source[0]).representativeCount);
});
test('invalid arithmetic, nonfinite values, duplicate condition IDs and duplicate source keys fail closed', () => {
  for (const patch of [{ '90기준_25전환_수용명h': 'NaN' }, { '90기준_25전환_수용명h': '-1' }, { '90기준_25전환_대상명h': '100' }, { '90기준_25전환_수용률_pct': '100' }, { '90기준_25전환_전량수용': 'True' }, { 'verified_od_pct': '100' }, { hour: '5' }, { 대표목적지목록: '다른 목적지' }]) assert.throws(() => checkedRow({ ...source[0], ...patch }));
  assert.throws(() => build([source[0], source[0]]), /duplicate\/empty condition id/);
  assert.throws(() => build([source[0], { ...source[0], 조건ID: 'other-id' }]), /duplicate\/invalid source condition key/);
  assert.throws(() => parseCsv('a,a\n1,2'), /duplicate CSV headers/);
  assert.throws(() => parseCsv('a,b\n1'), /column count/);
  assert.throws(() => parseCsv('a\n"unterminated'), /Unclosed CSV quote/);
});
test('mapping cannot borrow a different direction, unknown mobile number, conflicting station identity or unrelated route', () => {
  const base = build([source[0]]); assert.equal(base.conditions.length, 1); const id = base.conditions[0].stopId;
  const wrongDirection = build([{ ...source[0], direction: '잘못된방향', 기존방향: '잘못된방향' }]);
  assert.equal(wrongDirection.excluded[0].reason, 'no_exact_generated_mapping');
  const ambiguousRegistry = registryText + '\n' + ['fake', 0, 0, '', '', 1, '999999999', source[0].출발정류소명, source[0].출발정류소번호, 127, 37, 1, 'N', '', ''].join(',');
  assert.equal(build([source[0]], { registryText: ambiguousRegistry }).excluded[0].reason, 'ambiguous_registry_identity');
  assert.equal(build([source[0]], { routeIdsByName: { [source[0].기존노선]: ['wrong-route'] } }).excluded[0].reason, 'registry_route_membership_missing');
  const opposite = structuredClone(destData), target = opposite.stops[source[0].기존노선 + '|' + id];
  const row = target.rows.find(r => opposite.dirs[r[0]] === source[0].기존방향 && opposite.days[r[1]] === 'weekday' && r[2] === Number(source[0].출발시간대));
  opposite.dirs.push('가짜반대방향'); target.rows.push([opposite.dirs.length - 1, ...row.slice(1)]);
  assert.equal(build([source[0]], { destData: opposite }).excluded[0].reason, 'ambiguous_destination_direction');
  const mismatchedDest = structuredClone(destData); mismatchedDest.names[row[5][0][0]][0] = '원문과 다른 목적지';
  assert.equal(build([source[0]], { destData: mismatchedDest }).excluded[0].reason, 'representative_destinations_conflict');
});
