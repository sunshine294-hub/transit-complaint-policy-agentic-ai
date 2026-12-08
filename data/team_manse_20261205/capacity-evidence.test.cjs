'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { auditLedgers, loadLedgerAudit } = require('./capacity-evidence.cjs');
const { parseCsv, checkedRow, loadGenerated, buildCapacity } = require('./build_capacity.cjs');
const root = path.resolve(__dirname, '../..');
test('stored destination allocations reconcile to a joint route allocation without claiming independent optimization', () => {
  const base = { threshold_pct:'90', scenario:'baseline', condition_id:'1', alternative_route:'8156', alternative_direction:'서울행' };
  const paths = [{...base,destination_rank:'1',allocated_ph:'1'}, {...base,destination_rank:'2',allocated_ph:'2'}];
  const joint = [{...base,allocated_ph:'3',demand_ph:'4',share_of_condition_target_pct:'75'}];
  const result = auditLedgers({directRows:[],pathRows:paths,jointRows:joint});
  assert.equal(result.arithmeticVerified,true); assert.equal(result.independentOptimizationVerified,false);
  assert.throws(()=>auditLedgers({directRows:[],pathRows:paths,jointRows:[{...joint[0],allocated_ph:'4'}]}),/disagreement/);
  assert.throws(()=>auditLedgers({directRows:[],pathRows:[...paths,paths[0]],jointRows:joint}),/Duplicate/);
});
test('real 07, 12 and 21 ledgers reconcile, while unknown segment capacities stay unknown', () => {
  const audit = loadLedgerAudit(root,parseCsv);
  assert.equal(audit.pathRows,776); assert.equal(audit.jointRows,599);
  assert.equal(audit.directCandidateRows,1052); assert.equal(audit.directSegmentValidated,222); assert.equal(audit.directSegmentUnknown,830);
  assert.equal(audit.inputs.length,3); assert.ok(audit.inputs.every(i=>/^[a-f0-9]{64}$/.test(i.sha256)));
});
test('all 298 saved conditions retain every scenario and unknown is never promoted to zero', () => {
  const source=parseCsv(fs.readFileSync(path.join(root,'teams/광역버스 대체노선 및 수용가능여부.csv'),'utf8'));
  const output=loadGenerated(path.join(root,'vulnerability_map/output/metro_capacity.js'),'MANSE_METRO_CAPACITY');
  assert.equal(output.conditions.length,298);assert.equal(output.excluded.length,0);
  assert.equal(output.meta.recoveredMappings,16);
  for(const raw of source){const saved=checkedRow(raw),result=output.conditions.find(r=>r.id===saved.id);assert.ok(result,saved.id);assert.deepEqual(JSON.parse(JSON.stringify(result.scenarios)),saved.scenarios);assert.match(result.stopId,/^\d{9}$/);}
  assert.equal(output.conditions.filter(r=>r.verifiedDestinationCount===0).length,200);
});
test('new recovery requires current route membership and matching saved destination evidence', () => {
  const { DatabaseSync }=require('node:sqlite'),db=new DatabaseSync(path.join(root,'dashboard/service/transit.sqlite'),{readOnly:true});
  const routeIdsByName={},currentMembership=new Set();
  try{for(const r of db.prepare('SELECT name,route_id FROM routes').all())(routeIdsByName[r.name]||=[]).push(String(r.route_id));for(const r of db.prepare('SELECT r.name,rs.stop_id FROM route_stops rs JOIN routes r USING(route_id) WHERE rs.boardable IS NOT 0').all())currentMembership.add(r.name+'|'+r.stop_id);}finally{db.close();}
  const opts={sourceText:fs.readFileSync(path.join(root,'teams/광역버스 대체노선 및 수용가능여부.csv'),'utf8'),registryText:fs.readFileSync(path.join(root,'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'),'utf8'),
    seatData:loadGenerated(path.join(root,'vulnerability_map/output/seat_burden.js'),'MANSE_SEAT_BURDEN'),destData:loadGenerated(path.join(root,'vulnerability_map/output/dest_range.js'),'MANSE_DEST_RANGE'),
    riskData:loadGenerated(path.join(root,'vulnerability_map/output/risk_score.js'),'MANSE_RISK_SCORE'),routeIdsByName,currentMembership,
    savedScenarioRows:parseCsv(fs.readFileSync(path.join(__dirname,'raw/ui_20261207/04_stop_alternative_scenarios.csv'),'utf8'))};
  assert.equal(buildCapacity({...opts,currentMembership:new Set()}).conditions.length,282);
  const absentDestinations=buildCapacity({...opts,savedScenarioRows:[]});
  assert.ok(absentDestinations.excluded.some(r=>r.id==='203'&&r.reason==='destination_evidence_missing'));
  assert.equal(buildCapacity(opts).conditions.length,298);
});
