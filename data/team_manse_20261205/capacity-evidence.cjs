'use strict';
// Stored evidence is audited without changing the saved policy allocations.
const fs = require('node:fs'), crypto = require('node:crypto'), path = require('node:path');
function auditLedgers({ directRows, pathRows, jointRows }) {
  const grouped = new Map(), pathKeys = new Set(), jointKeys = new Set();
  for (const r of pathRows) {
    const key = [r.threshold_pct, r.scenario, r.condition_id, r.alternative_route, r.alternative_direction].join('|');
    const full = key + '|' + r.destination_rank;
    if (pathKeys.has(full)) throw Error('Duplicate stored path allocation: ' + full);
    pathKeys.add(full);
    const n = Number(r.allocated_ph); if (!Number.isFinite(n) || n < 0) throw Error('Invalid stored path allocation');
    grouped.set(key, (grouped.get(key) || 0) + n);
  }
  let maximumAllocationDifference = 0, maximumShareDifference = 0;
  for (const r of jointRows) {
    const key = [r.threshold_pct, r.scenario, r.condition_id, r.alternative_route, r.alternative_direction].join('|');
    if (jointKeys.has(key)) throw Error('Duplicate joint allocation: ' + key);
    jointKeys.add(key);
    const allocation = Number(r.allocated_ph), demand = Number(r.demand_ph), share = Number(r.share_of_condition_target_pct);
    if (![allocation, demand, share].every(Number.isFinite) || demand <= 0 || allocation < 0 || allocation > demand + .000003) throw Error('Invalid joint allocation bounds');
    const difference = Math.abs((grouped.get(key) || 0) - allocation);
    maximumAllocationDifference = Math.max(maximumAllocationDifference, difference);
    maximumShareDifference = Math.max(maximumShareDifference, Math.abs(100 * allocation / demand - share));
    if (difference > .000004 || Math.abs(100 * allocation / demand - share) > .00001) throw Error('Stored ledger disagreement: ' + key);
  }
  if ([...grouped.keys()].some(k => !jointKeys.has(k))) throw Error('Path allocation missing from joint ledger');
  return { pathRows: pathRows.length, jointRows: jointRows.length, directCandidateRows: directRows.length,
    directSegmentValidated: directRows.filter(r => r.segment_validation === '충족').length,
    directSegmentUnknown: directRows.filter(r => r.segment_validation !== '충족').length,
    arithmeticVerified: true, maximumAllocationDifference, maximumShareDifference,
    independentOptimizationVerified: false, actualBoardingVerified: false,
    note: '12의 목적지별 배정 합과 21의 노선별 배정·비율을 대조했습니다. 경로 여력은 합산하지 않았으며 최적화를 재실행하지 않았습니다.' };
}
function loadLedgerAudit(root, parseCsv) {
  const base = 'data/team_manse_20261205/raw/ui_20261207/';
  const files = ['07_direct_candidate_capacity.csv', '12_policy_path_allocations.csv', '21_joint_alternative_route_allocation.csv'];
  const blobs = files.map(file => fs.readFileSync(path.join(root, base, file)));
  return { ...auditLedgers({ directRows: parseCsv(blobs[0].toString('utf8')), pathRows: parseCsv(blobs[1].toString('utf8')), jointRows: parseCsv(blobs[2].toString('utf8')) }),
    inputs: files.map((file, i) => ({ path: base + file, sha256: crypto.createHash('sha256').update(blobs[i]).digest('hex') })) };
}
module.exports = { auditLedgers, loadLedgerAudit };
