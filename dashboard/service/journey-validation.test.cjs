'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Readable} = require('node:stream');
const {createJourneyValidation, assess, wilson, timestamp} = require('./journey-validation.cjs');
function fixture(t) {
  const parent = path.resolve(__dirname, '../../tmp'); fs.mkdirSync(parent, {recursive: true});
  const dir = fs.mkdtempSync(path.join(parent, 'journey-validation-test-'));
  t.after(() => { assert.equal(path.dirname(dir), parent); fs.rmSync(dir, {recursive: true, force: true}); });
  let time = Date.parse('2026-12-07T08:00:00+09:00');
  const file = path.join(dir, 'records.json');
  const now = () => time;
  return {file, now, setNow(value) { time = Date.parse(value); }, store: createJourneyValidation({file, now})};
}
function input(extra = {}) {
  return {origin: {stopId: '233000297', name: '출발 정류장'}, destination: '수원역', routeLabel: 'H404', departureAt: '2026-12-07T09:00', criteria: {arriveBy: '2026-12-07T10:00', maxWaitMinutes: 20}, prediction: {probability: 0.7, modelVersion: 'time-model-v1', kind: 'prospective', evidenceBasis: '출발 전 고정한 구간시간 모형 가설'}, ...extra};
}
function outcome(extra = {}) {
  return {source: 'user_report', completed: true, arrivedAt: '2026-12-07T09:55', firstWaitMinutes: 5, capacityDenied: false, missedTransfer: false, ...extra};
}
test('empty store has no manufactured outcomes, probability or rate', t => {
  const {store, file} = fixture(t); const value = store.list();
  assert.equal(fs.existsSync(file), false); assert.equal(value.records.length, 0);
  assert.equal(value.summary.total, 0); assert.equal(value.summary.calibration.brierScore, null);
  assert.deepEqual(value.summary.groups, []); assert.deepEqual(value.summary.calibration.bins, []);
});

test('none mode cannot persist a numeric probability supplied through the API', t => {
  const {store}=fixture(t);
  assert.throws(()=>store.createPrediction(input({prediction:{mode:'none',kind:'prospective',probability:.9}})),error=>error.status===400);
  const record=store.createPrediction(input({prediction:{mode:'none',kind:'prospective',probability:null}}));
  assert.equal(record.prediction.probability,null);
});

test('automatic probability is recomputed by the server, frozen, and calibrated only against operation replay', t => {
  const f = fixture(t); let calls = 0;
  const store = createJourneyValidation({file: f.file, now: f.now, automaticPredict(request) {
    calls++; assert.equal(request.criteria.maxWaitMinutes, 20);
    return {status: 'ready', probability: .8, modelVersion: 'automatic-fixture-v1', scope: 'operation_time_only', evidenceBasis: 'matched real endpoint replay', training: {sampleDays: 3}};
  }});
  const auto = input({requestKey: 'automatic_retry_key', prediction: {mode: 'automatic', probability: .99, modelVersion: 'untrusted-client', kind: 'prospective'}});
  const record = store.createPrediction(auto);
  assert.equal(record.prediction.probability, .8); assert.equal(record.prediction.modelVersion, 'automatic-fixture-v1');
  assert.equal(record.prediction.scope, 'operation_time_only'); assert.equal(record.prediction.modelSnapshot.training.sampleDays, 3);
  assert.equal(store.createPrediction(auto).id, record.id); assert.equal(calls, 1, 'retry must reuse the original frozen model');
  f.setNow('2026-12-07T11:00+09:00');
  store.addOutcome(record.id, outcome({source: 'operation_replay'}));
  const group = store.list().summary.groups[0];
  assert.equal(group.calibration.eligibleCount, 0); assert.equal(group.operationCalibration.eligibleCount, 1);
  assert(Math.abs(group.operationCalibration.brierScore - .04) < 1e-12);
  const another = store.createPrediction(input({prediction: {mode: 'automatic', kind: 'prospective'}}));
  store.addOutcome(another.id, outcome({source: 'user_report'}));
  assert.equal(store.list().summary.calibration.eligibleCount, 0, 'time-only model is not whole passenger success calibration');
});
test('prediction locks criteria, uses server time and survives reload without shared references', t => {
  const f = fixture(t), original = input(), record = f.store.createPrediction(original);
  assert.equal(record.prediction.kind, 'prospective'); assert.equal(record.predictedAt, '2026-12-06T23:00:00.000Z');
  original.criteria.maxWaitMinutes = 0; record.criteria.maxWaitMinutes = 1;
  const reloaded = createJourneyValidation({file: f.file, now: f.now}).list();
  assert.equal(reloaded.records[0].criteria.maxWaitMinutes, 20);
  assert.equal(reloaded.records[0].criteria.version, 'journey-success-v1');
  reloaded.records[0].criteria.maxWaitMinutes = 2; assert.equal(f.store.list().records[0].criteria.maxWaitMinutes, 20);
});
test('request keys make prediction retries idempotent across reload and reject changed payloads', t => {
  const f = fixture(t), body = input({requestKey: 'request-test-0001'});
  const record = f.store.createPrediction(body);
  f.setNow('2026-12-07T11:00+09:00');
  const reloaded = createJourneyValidation({file: f.file, now: f.now});
  assert.equal(reloaded.createPrediction(body).id, record.id);
  assert.equal(reloaded.list().records.length, 1);
  assert.throws(() => reloaded.createPrediction({...body, destination: '다른 목적지'}), error => error.status === 409);
  assert.throws(() => reloaded.createPrediction({...body, requestKey: '../bad'}));
});
test('strict timestamp validation treats local input as KST and rejects normalized impossible dates', () => {
  assert.equal(timestamp('2026-12-07T09:00', '시험'), '2026-12-07T00:00:00.000Z');
  assert.equal(timestamp('2026-12-07T09:00:00.125+09:00', '시험'), '2026-12-07T00:00:00.125Z');
  for (const value of ['2026-02-30T09:00', '2026-13-01T09:00', '2026-12-07T24:00', '2026-12-07T09:00+14:30', '2026-12-07', 'invalid']) assert.throws(() => timestamp(value, '시험'));
});
test('postdeparture prediction is forcibly retrospective; future result and result bundled with prediction are rejected', t => {
  const f = fixture(t), r = f.store.createPrediction(input());
  assert.throws(() => f.store.addOutcome(r.id, outcome()), /출발 전/);
  f.setNow('2026-12-07T09:00+09:00');
  const late = f.store.createPrediction(input()); assert.equal(late.prediction.kind, 'retrospective');
  f.setNow('2026-12-07T09:50+09:00');
  assert.throws(() => f.store.addOutcome(r.id, outcome()), /현재보다/);
  assert.throws(() => f.store.createPrediction({...input(), outcome: outcome()}), /별도로/);
});
test('success at deadline and wait limit includes recovered capacity denial and missed transfer as reasons', t => {
  const f = fixture(t), r = f.store.createPrediction(input()); f.setNow('2026-12-07T11:00+09:00');
  const saved = f.store.addOutcome(r.id, outcome({arrivedAt: '2026-12-07T10:00', firstWaitMinutes: 20, capacityDenied: true, missedTransfer: true}));
  assert.equal(saved.outcome.verdict, 'success'); assert.deepEqual(saved.outcome.reasons, ['capacity_denied', 'missed_transfer']);
  assert.throws(() => f.store.addOutcome(r.id, outcome()), error => error.status === 409);
  assert.equal(createJourneyValidation({file: f.file, now: f.now}).list().records[0].outcome.verdict, 'success');
});
test('confirmed lateness and excess waiting fail even when another result field is missing', () => {
  const c = {arriveBy: '2026-12-07T10:00:00+09:00', maxWaitMinutes: 20};
  assert.equal(assess(c, outcome({arrivedAt: '2026-12-07T10:00:01+09:00', firstWaitMinutes: null})).verdict, 'failure');
  assert.equal(assess(c, outcome({completed: null, arrivedAt: null, firstWaitMinutes: 20.01})).verdict, 'failure');
  assert.equal(assess(c, outcome({arrivedAt: null, firstWaitMinutes: null})).verdict, 'unknown');
  assert.equal(assess(c, outcome({firstWaitMinutes: null})).verdict, 'unknown');
  assert.equal(assess({...c, maxWaitMinutes: null}, outcome({firstWaitMinutes: null})).verdict, 'success');
});
test('personal cancellation is excluded, transport abandonment fails, unexplained noncompletion stays unknown', t => {
  const f = fixture(t);
  const records = [f.store.createPrediction(input()), f.store.createPrediction(input()), f.store.createPrediction(input())];
  f.setNow('2026-12-07T11:00+09:00');
  const a = f.store.addOutcome(records[0].id, outcome({completed: false, arrivedAt: null, abandonedReason: 'personal'}));
  const b = f.store.addOutcome(records[1].id, outcome({completed: false, arrivedAt: null, abandonedReason: 'transport'}));
  const c = f.store.addOutcome(records[2].id, outcome({completed: false, arrivedAt: null}));
  assert.equal(a.outcome.verdict, 'excluded'); assert.equal(b.outcome.verdict, 'failure'); assert.equal(c.outcome.verdict, 'unknown');
  const group = f.store.list().summary.groups[0];
  assert.equal(group.evaluable, 1); assert.equal(group.excluded, 1); assert.equal(group.unknown, 1); assert.equal(group.successRate, 0);
});
test('7 successes in 10 independent labels yield 70 percent, Brier .21 and a broad Wilson interval', t => {
  const f = fixture(t), records = Array.from({length: 10}, () => f.store.createPrediction(input()));
  f.setNow('2026-12-07T11:00+09:00');
  for (let i = 0; i < records.length; i++) f.store.addOutcome(records[i].id, outcome(i < 7 ? {} : {arrivedAt: '2026-12-07T10:10'}));
  const summary = f.store.list().summary, group = summary.groups[0];
  assert.equal(group.total, 10); assert.equal(group.successRate, 0.7); assert.equal(group.calibration.eligibleCount, 10);
  assert(Math.abs(group.calibration.brierScore - 0.21) < 1e-12);
  assert(Math.abs(group.calibration.bins[0].meanProbability - 0.7) < 1e-12);
  assert.equal(group.calibration.bins[0].successRate, 0.7);
  assert(group.wilson.lower > 0.396 && group.wilson.lower < 0.398);
  assert(group.wilson.upper > 0.891 && group.wilson.upper < 0.893);
  assert.equal(summary.calibration.cohorts.length, 1); assert.equal(summary.calibration.pooled, true);
});
test('replay, retrospective, null probability and unknown labels never enter calibration', t => {
  const f = fixture(t);
  const replay = f.store.createPrediction(input());
  const retrospective = f.store.createPrediction(input({prediction: {...input().prediction, kind: 'retrospective'}}));
  const noP = f.store.createPrediction(input({prediction: {kind: 'prospective', probability: null}}));
  const unknown = f.store.createPrediction(input());
  f.setNow('2026-12-07T11:00+09:00');
  f.store.addOutcome(replay.id, outcome({source: 'operation_replay'})); f.store.addOutcome(retrospective.id, outcome());
  f.store.addOutcome(noP.id, outcome()); f.store.addOutcome(unknown.id, outcome({arrivedAt: null}));
  const summary = f.store.list().summary;
  assert.equal(summary.calibration.eligibleCount, 0); assert.equal(summary.calibration.brierScore, null);
  assert(summary.groups.some(g => g.sourceScope === 'operation_replay'));
  assert(summary.groups.some(g => g.kind === 'retrospective'));
});
test('different model versions, waiting limits and travel budgets remain separate cohorts across equivalent dates', t => {
  const f = fixture(t);
  const records = [input(), input({prediction: {...input().prediction, modelVersion: 'v2'}}), input({criteria: {arriveBy: '2026-12-07T10:00', maxWaitMinutes: null}}), input({criteria: {arriveBy: '2026-12-07T10:10', maxWaitMinutes: 20}})].map(i => f.store.createPrediction(i));
  const day2 = f.store.createPrediction(input({departureAt: '2026-12-08T09:00', criteria: {arriveBy: '2026-12-08T10:00', maxWaitMinutes: 20}}));
  f.setNow('2026-12-08T11:00+09:00');
  for (const record of records) f.store.addOutcome(record.id, outcome());
  f.store.addOutcome(day2.id, outcome({arrivedAt: '2026-12-08T09:55'}));
  const groups = f.store.list().summary.groups;
  assert.equal(groups.length, 4); assert.equal(groups.filter(g => g.total === 2).length, 1);
});
test('route endpoints, labels, ordered bus routes, KST weekday type and clock hour define separate cohorts', t => {
  const f = fixture(t);
  const variants = [input(), input({origin: {stopId: '233000298'}}), input({destination: '다른 목적지'}), input({routeLabel: '400'}), input({departureAt: '2026-12-07T10:00', criteria: {arriveBy: '2026-12-07T11:00', maxWaitMinutes: 20}}), input({departureAt: '2026-12-12T09:00', criteria: {arriveBy: '2026-12-12T10:00', maxWaitMinutes: 20}}), input({journeySnapshot: {journey: {legs: [{type: 'bus', routeId: 'h404'}, {type: 'bus', routeId: '400'}]}}}), input({journeySnapshot: {journey: {legs: [{type: 'bus', routeId: '400'}, {type: 'bus', routeId: 'h404'}]}}})];
  const records = variants.map(i => f.store.createPrediction(i));
  const alias = f.store.createPrediction(input({origin: {stopId: '233000297', name: '다른 표시 이름'}, routeLabel: ' H404 '}));
  f.setNow('2026-12-12T12:00+09:00');
  for (const record of [...records, alias]) {
    const local = new Date(Date.parse(record.departureAt) + 55 * 60000).toISOString();
    f.store.addOutcome(record.id, outcome({arrivedAt: local}));
  }
  const summary = f.store.list().summary;
  assert.equal(summary.groups.length, 8); assert.equal(summary.groups.filter(g => g.total === 2).length, 1);
  assert(summary.groups.some(g => g.dayType === 'saturday' && g.clockHour === 9));
  assert(summary.groups.some(g => g.dayType === 'weekday' && g.clockHour === 10));
  assert(summary.calibration.cohorts.every(g => g.routeContext && g.routeLabel && Number.isInteger(g.clockHour)));
});
test('unknown result can be completed once with append-only history and unchanged prediction; final results remain locked', t => {
  const f = fixture(t), record = f.store.createPrediction(input()); f.setNow('2026-12-07T11:00+09:00');
  const first = f.store.addOutcome(record.id, outcome({firstWaitMinutes: null, note: '대기시간 확인 전'}));
  assert.equal(first.outcome.verdict, 'unknown'); assert.equal(first.outcomeHistory.length, 1);
  assert.throws(() => f.store.addOutcome(record.id, outcome({firstWaitMinutes: null})), error => error.status === 409);
  f.setNow('2026-12-07T12:00+09:00');
  const completed = f.store.addOutcome(record.id, outcome({note: '기록으로 대기시간 확인'}));
  assert.equal(completed.outcome.verdict, 'success'); assert.equal(completed.outcomeHistory.length, 2);
  assert.deepEqual(completed.outcomeHistory[0], first.outcome); assert.deepEqual(completed.outcomeHistory[1], completed.outcome);
  assert.deepEqual(completed.criteria, record.criteria); assert.deepEqual(completed.prediction, record.prediction);
  assert.equal(f.store.list().summary.calibration.eligibleCount, 1);
  assert.throws(() => f.store.addOutcome(record.id, outcome({arrivedAt: '2026-12-07T10:10'})), error => error.status === 409);
  const reloaded = createJourneyValidation({file: f.file, now: f.now}).list().records[0];
  assert.equal(reloaded.outcomeHistory.length, 2); assert.equal(reloaded.outcomeHistory[0].verdict, 'unknown');
});
test('invalid probability, evidence, coordinates, temporal contradictions and booleans are rejected', t => {
  const f = fixture(t);
  for (const probability of [-0.01, 1.01, NaN, '0.7', '']) assert.throws(() => f.store.createPrediction(input({prediction: {...input().prediction, probability}})));
  assert.throws(() => f.store.createPrediction(input({prediction: {...input().prediction, evidenceBasis: ''}})));
  assert.throws(() => f.store.createPrediction(input({origin: {lat: 91, lon: 127}})));
  assert.throws(() => f.store.createPrediction(input({criteria: {arriveBy: '2026-12-07T08:00', maxWaitMinutes: 20}})));
  f.store.createPrediction(input({journeySnapshot: {journey: {legs: [null, false, 'unknown']}}}));
  assert.equal(f.store.list().summary.total, 1);
  const record = f.store.createPrediction(input()); f.setNow('2026-12-07T11:00+09:00');
  for (const invalid of [{completed: 'true'}, {source: 'api_missing'}, {completed: false}, {abandonedReason: 'personal'}, {firstWaitMinutes: 1000}, {arrivedAt: '2026-12-07T08:00'}]) assert.throws(() => f.store.addOutcome(record.id, outcome(invalid)));
  assert.equal(f.store.list().records.find(row => row.id === record.id).outcome, null);
});
test('probability 0 and 1 use bounded bins and Wilson zero-sample state is null', t => {
  const f = fixture(t);
  const records = [0, 1].map(probability => f.store.createPrediction(input({prediction: {...input().prediction, probability}})));
  f.setNow('2026-12-07T11:00+09:00');
  for (const record of records) f.store.addOutcome(record.id, outcome());
  const bins = f.store.list().summary.calibration.bins;
  assert.equal(bins.length, 2); assert.equal(bins[0].lower, 0); assert.equal(bins[1].upper, 1);
  assert.equal(wilson(0, 0), null); assert.equal(wilson(0, 1).lower, 0); assert.equal(wilson(1, 1).upper, 1);
});
test('HTTP contract covers successful persistence, method/content validation, body limits and missing record', async t => {
  const f = fixture(t);
  async function request(pathname, method = 'GET', body, headers = {'content-type': 'application/json'}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]); req.method = method; req.headers = headers;
    let response;
    const handled = await f.store.handle(req, {}, new URL(pathname, 'http://localhost'), (_, status, data) => { response = {status, data}; });
    return {handled, ...response};
  }
  assert.equal((await request('/api/unrelated')).handled, false);
  assert.equal((await request('/api/journey-validation')).status, 200);
  const created = await request('/api/journey-validation/predictions', 'POST', input()); assert.equal(created.status, 201);
  assert.equal((await request('/api/journey-validation', 'POST')).status, 405);
  assert.equal((await request('/api/journey-validation/predictions', 'POST', input(), {})).status, 415);
  assert.equal((await request('/api/journey-validation/predictions', 'POST', '{')).status, 400);
  assert.equal((await request('/api/journey-validation/predictions', 'POST', ' '.repeat(65537))).status, 413);
  f.setNow('2026-12-07T11:00+09:00');
  assert.equal((await request('/api/journey-validation/' + created.data.record.id + '/outcome', 'POST', outcome())).status, 201);
  assert.equal((await request('/api/journey-validation/' + created.data.record.id + '/outcome', 'POST', outcome())).status, 409);
  assert.equal((await request('/api/journey-validation/00000000-0000-0000-0000-000000000000/outcome', 'POST', outcome())).status, 404);
});
