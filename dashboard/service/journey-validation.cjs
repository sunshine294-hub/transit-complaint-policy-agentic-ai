'use strict';
// Predictions and independently supplied outcomes are locked separately. No
// routing score, near-arrival prediction, or missing API response is a truth label.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const VERSION = 'journey-success-v1';
const MAX_BODY = 65536;
const SOURCES = ['user_report', 'field_observation', 'operation_replay'];
const clone = value => JSON.parse(JSON.stringify(value));
function invalid(message, status = 400) { return Object.assign(new Error(message), {status}); }
function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(name + ' 형식을 확인해 주세요.');
  return value;
}
function text(value, name, max = 240, optional = false) {
  if (optional && (value === null || value === undefined || value === '')) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw invalid(name + ' 입력을 확인해 주세요.');
  return value.trim();
}
function numberOrNull(value, name, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) throw invalid(name + ' 범위를 확인해 주세요.');
  return value;
}
function boolOrNull(value, name) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') throw invalid(name + ' 값은 참·거짓·미확인이어야 합니다.');
  return value;
}
function timestamp(value, name) {
  if (typeof value !== 'string') throw invalid(name + ' 시각을 확인해 주세요.');
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/);
  if (!match) throw invalid(name + ' 시각을 확인해 주세요.');
  const [, ys, mos, ds, hs, mis, ss = '00', , zone] = match;
  const [year, month, day, hour, minute, second] = [ys, mos, ds, hs, mis, ss].map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (year < 2000 || year > 2100 || calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59 || (zone && zone !== 'Z' && (Number(zone.slice(1, 3)) > 14 || Number(zone.slice(4, 6)) > 59 || (Number(zone.slice(1, 3)) === 14 && Number(zone.slice(4, 6)) !== 0)))) throw invalid(name + ' 시각을 확인해 주세요.');
  const millis = Date.parse(zone ? value : value + '+09:00');
  if (!Number.isFinite(millis)) throw invalid(name + ' 시각을 확인해 주세요.');
  return new Date(millis).toISOString();
}
function place(value, name) {
  if (typeof value === 'string') return text(value, name, 240);
  object(value, name);
  const result = {};
  for (const key of ['stopId', 'name', 'label', 'address']) if (value[key] !== undefined) result[key] = text(value[key], name, 240);
  for (const [key, min, max] of [['lat', -90, 90], ['lon', -180, 180]]) if (value[key] !== undefined) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < min || value[key] > max) throw invalid(name + ' 좌표를 확인해 주세요.');
    result[key] = value[key];
  }
  if (!result.stopId && !result.name && !result.label && !result.address && !(Number.isFinite(result.lat) && Number.isFinite(result.lon))) throw invalid(name + ' 정보를 확인해 주세요.');
  return result;
}
function assess(criteria, outcome) {
  const reasons = [];
  if (outcome.capacityDenied === true) reasons.push('capacity_denied');
  if (outcome.missedTransfer === true) reasons.push('missed_transfer');
  if (outcome.abandonedReason === 'personal') return {verdict: 'excluded', reasons: [...reasons, 'personal_reason']};
  if (outcome.abandonedReason === 'transport') return {verdict: 'failure', reasons: [...reasons, 'transport_abandonment']};
  if (outcome.arrivedAt && Date.parse(outcome.arrivedAt) > Date.parse(criteria.arriveBy)) reasons.push('late_arrival');
  if (criteria.maxWaitMinutes !== null && outcome.firstWaitMinutes !== null && outcome.firstWaitMinutes > criteria.maxWaitMinutes) reasons.push('wait_limit_exceeded');
  if (reasons.some(reason => ['late_arrival', 'wait_limit_exceeded'].includes(reason))) return {verdict: 'failure', reasons};
  if (outcome.completed !== true || !outcome.arrivedAt) return {verdict: 'unknown', reasons: [...reasons, 'missing_completion_or_arrival']};
  if (criteria.maxWaitMinutes !== null && outcome.firstWaitMinutes === null) return {verdict: 'unknown', reasons: [...reasons, 'missing_wait']};
  return {verdict: 'success', reasons};
}
function wilson(success, n) {
  if (!n) return null;
  const z = 1.959963984540054, p = success / n, d = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return {lower: Math.max(0, center - half), upper: Math.min(1, center + half)};
}
function calibration(records, scope = 'actual_journey') {
  const eligible = records.filter(r => (r.prediction.scope || 'actual_journey') === scope && r.prediction.kind === 'prospective' && r.prediction.probability !== null && r.outcome && (scope === 'operation_time_only' ? r.outcome.source === 'operation_replay' : r.outcome.source !== 'operation_replay') && ['success', 'failure'].includes(r.outcome.verdict));
  const bins = [];
  for (let i = 0; i < 10; i++) {
    const rows = eligible.filter(r => Math.min(9, Math.floor(r.prediction.probability * 10)) === i);
    if (!rows.length) continue;
    const successes = rows.filter(r => r.outcome.verdict === 'success').length;
    bins.push({lower: i / 10, upper: (i + 1) / 10, n: rows.length, successes, meanProbability: rows.reduce((sum, r) => sum + r.prediction.probability, 0) / rows.length, successRate: successes / rows.length, wilson: wilson(successes, rows.length)});
  }
  return {eligibleCount: eligible.length, brierScore: eligible.length ? eligible.reduce((sum, r) => sum + (r.prediction.probability - (r.outcome.verdict === 'success' ? 1 : 0)) ** 2, 0) / eligible.length : null, bins};
}
function criteriaKey(record) {
  // Preserve the absolute deadline in the record, but compare equivalent time
  // budgets across dates. Different maximum waits and model versions stay apart.
  return JSON.stringify([record.criteria.version, record.criteria.maxWaitMinutes, Date.parse(record.criteria.arriveBy) - Date.parse(record.departureAt)]);
}
function routeContext(record) {
  const normalize = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const endpoint = value => {
    if (typeof value === 'string') return ['label', normalize(value)];
    if (value.stopId) return ['stop', normalize(value.stopId)];
    if (Number.isFinite(value.lat) && Number.isFinite(value.lon)) return ['coordinate', Number(value.lat.toFixed(6)), Number(value.lon.toFixed(6))];
    return ['label', normalize(value.address || value.name || value.label)];
  };
  const journey = record.journeySnapshot?.journey || record.journeySnapshot;
  const legs = Array.isArray(journey?.legs) ? journey.legs : [];
  const busRoutes = legs.filter(leg => leg && typeof leg === 'object' && leg.type === 'bus').map(leg => normalize(leg.routeId || leg.routeName)).filter(Boolean);
  return {originKey: endpoint(record.origin), destinationKey: endpoint(record.destination), routeLabel: normalize(record.routeLabel), busRoutes};
}
function departureContext(record) {
  const date = new Date(Date.parse(record.departureAt) + 9 * 3600000), day = date.getUTCDay();
  return {dayType: day === 0 ? 'sunday' : day === 6 ? 'saturday' : 'weekday', clockHour: date.getUTCHours()};
}
function summarize(records) {
  const groups = new Map();
  for (const record of records) {
    const sourceScope = !record.outcome ? 'pending' : record.outcome.source === 'operation_replay' ? 'operation_replay' : 'actual';
    const route = routeContext(record), departure = departureContext(record);
    const predictionScope = record.prediction.scope || 'actual_journey';
    const key = JSON.stringify([sourceScope, predictionScope, record.prediction.kind, record.prediction.modelVersion, criteriaKey(record), route, departure.dayType, departure.clockHour]);
    if (!groups.has(key)) groups.set(key, {sourceScope, predictionScope, kind: record.prediction.kind, modelVersion: record.prediction.modelVersion, criteriaKey: criteriaKey(record), criteria: {version: record.criteria.version, maxWaitMinutes: record.criteria.maxWaitMinutes, timeBudgetMinutes: (Date.parse(record.criteria.arriveBy) - Date.parse(record.departureAt)) / 60000}, routeContext: route, routeLabel: record.routeLabel || route.busRoutes.join(' → ') || '경로 미지정', ...departure, rows: []});
    groups.get(key).rows.push(record);
  }
  const result = [...groups.values()].map(({rows, ...group}) => {
    const count = verdict => rows.filter(r => r.outcome?.verdict === verdict).length;
    const success = count('success'), failure = count('failure'), evaluable = success + failure;
    const reasons = {};
    for (const row of rows) for (const reason of row.outcome?.reasons || []) reasons[reason] = (reasons[reason] || 0) + 1;
    return {...group, total: rows.length, pending: rows.filter(r => !r.outcome).length, success, failure, unknown: count('unknown'), excluded: count('excluded'), evaluable, successRate: evaluable ? success / evaluable : null, wilson: wilson(success, evaluable), reasons, calibration: calibration(rows), operationCalibration: calibration(rows, 'operation_time_only')};
  });
  // Pooled values are diagnostic only; cohort results are the inferential unit.
  return {total: records.length, pending: records.filter(r => !r.outcome).length, groups: result, calibration: {...calibration(records), pooled: true, interpretation: '전체 합산은 참고값입니다. 동일 출발지·목적지·경로·요일유형·출발 시간대·성공조건·모델의 그룹별 결과를 확인하세요.', cohorts: result.filter(g => g.calibration.eligibleCount).map(g => ({sourceScope: g.sourceScope, kind: g.kind, criteriaKey: g.criteriaKey, modelVersion: g.modelVersion, routeContext: g.routeContext, routeLabel: g.routeLabel, dayType: g.dayType, clockHour: g.clockHour, ...g.calibration}))}, intervalAssumption: 'Wilson 95% 구간은 독립 시행을 가정합니다. 같은 차량·날짜의 상관을 보정한 구간이 아닙니다.'};
}
function createJourneyValidation({file = path.resolve(__dirname, '../../data/private/journey-validation.json'), now = () => Date.now(), automaticPredict = null} = {}) {
  let records = [];
  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.version !== VERSION || !Array.isArray(saved.records)) throw new Error('journey_validation_store_invalid');
    records = saved.records;
  }
  function clock() { const value = Number(now()); if (!Number.isFinite(value)) throw new Error('invalid_clock'); return value; }
  function persist(next) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const temporary = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({version: VERSION, records: next}, null, 2), {encoding: 'utf8', flag: 'wx'});
      // Windows indexers/scanners can briefly hold the destination. Retry the
      // atomic replace only; never delete the previous durable record first.
      for (let attempt = 0; ; attempt++) {
        try { fs.renameSync(temporary, file); break; }
        catch (error) {
          if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (attempt + 1));
        }
      }
    }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    records = next;
  }
  function list() { return clone({records, summary: summarize(records)}); }
  function createPrediction(input) {
    object(input, '사전 예측');
    if (input.outcome !== undefined) throw invalid('예측과 실제 결과는 별도로 등록해 주세요.');
    const requestKey = input.requestKey === undefined || input.requestKey === null ? null : text(input.requestKey, '요청 식별자', 100);
    if (requestKey !== null && !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) throw invalid('요청 식별자를 확인해 주세요.');
    const requestDigest = requestKey === null ? null : crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const previous = requestKey && records.find(record => record.requestKey === requestKey);
    if (previous) {
      if (previous.requestDigest !== requestDigest) throw invalid('같은 요청 식별자로 다른 예측을 등록할 수 없습니다.', 409);
      return clone(previous);
    }
    const departureAt = timestamp(input.departureAt, '출발');
    const c = object(input.criteria, '성공 기준'); let p = object(input.prediction, '예측');
    const arriveBy = timestamp(c.arriveBy, '목표 도착');
    if (Date.parse(arriveBy) < Date.parse(departureAt) || Date.parse(arriveBy) - Date.parse(departureAt) > 7 * 86400000) throw invalid('목표 도착은 출발 이후 7일 이내로 정해 주세요.');
    if (!['prospective', 'retrospective'].includes(p.kind)) throw invalid('사전·사후 등록 구분을 확인해 주세요.');
    const method = p.mode === 'automatic' ? 'automatic' : 'manual';
    if (p.mode !== undefined && !['automatic', 'manual', 'none'].includes(p.mode)) throw invalid('확률 산출 방식을 확인해 주세요.');
    if (p.mode === 'none' && p.probability !== undefined && p.probability !== null) throw invalid('확률 없이 기록할 때는 확률을 비워 주세요.');
    let modelSnapshot = null;
    if (method === 'automatic') {
      if (typeof automaticPredict !== 'function') throw invalid('자동 확률 모델에 연결하지 못했습니다.', 503);
      modelSnapshot = automaticPredict({departureAt, criteria: {arriveBy, maxWaitMinutes: numberOrNull(c.maxWaitMinutes, '최대 대기시간', 1440)}, journey: input.journeySnapshot?.journey});
      p = {...p, probability: modelSnapshot.status === 'ready' ? modelSnapshot.probability : null, modelVersion: modelSnapshot.modelVersion || 'operation-time-replay-v1', evidenceBasis: String(modelSnapshot.evidenceBasis || modelSnapshot.reason || '운행기록상 시간조건 충족 확률 · 자료 부족').slice(0,1000)};
    }
    const probability = numberOrNull(p.probability, '성공확률', 1);
    const modelVersion = text(p.modelVersion, '모델 버전', 120, probability === null) || 'unversioned';
    const evidenceBasis = text(p.evidenceBasis, '예측 근거', 1000, probability === null);
    let journeySnapshot = null;
    if (input.journeySnapshot !== undefined && input.journeySnapshot !== null) {
      object(input.journeySnapshot, '경로 기록');
      const raw = JSON.stringify(input.journeySnapshot);
      if (Buffer.byteLength(raw, 'utf8') > 16384) throw invalid('경로 기록이 너무 큽니다.', 413);
      journeySnapshot = JSON.parse(raw);
    }
    const time = clock();
    const record = {id: crypto.randomUUID(), requestKey, requestDigest, predictedAt: new Date(time).toISOString(), departureAt, origin: place(input.origin, '출발지'), destination: place(input.destination, '목적지'), routeLabel: text(input.routeLabel, '경로명', 300, true), criteria: {version: VERSION, arriveBy, maxWaitMinutes: numberOrNull(c.maxWaitMinutes, '최대 대기시간', 1440)}, prediction: {probability, modelVersion, kind: Date.parse(departureAt) <= time ? 'retrospective' : p.kind, evidenceBasis, method, scope: method === 'automatic' ? 'operation_time_only' : 'actual_journey', modelSnapshot}, journeySnapshot, outcome: null, outcomeHistory: []};
    persist([...records, record]);
    return clone(record);
  }
  function addOutcome(id, input) {
    const index = records.findIndex(record => record.id === id);
    if (index < 0) throw invalid('등록된 이동을 찾을 수 없습니다.', 404);
    const record = records[index];
    if (record.outcome && record.outcome.verdict !== 'unknown') throw invalid('이미 확정한 실제 결과는 변경할 수 없습니다.', 409);
    object(input, '실제 결과');
    if (!SOURCES.includes(input.source)) throw invalid('결과 출처를 확인해 주세요.');
    const time = clock(), departure = Date.parse(record.departureAt);
    if (time < departure) throw invalid('출발 전에는 실제 결과를 등록할 수 없습니다.');
    const arrivedAt = input.arrivedAt === null || input.arrivedAt === undefined || input.arrivedAt === '' ? null : timestamp(input.arrivedAt, '실제 도착');
    if (arrivedAt && (Date.parse(arrivedAt) < departure || Date.parse(arrivedAt) > time)) throw invalid('실제 도착은 출발 이후이며 현재보다 늦을 수 없습니다.');
    const completed = boolOrNull(input.completed, '이동 완료');
    const abandonedReason = input.abandonedReason === undefined || input.abandonedReason === null || input.abandonedReason === '' ? null : input.abandonedReason;
    if (abandonedReason !== null && !['transport', 'personal'].includes(abandonedReason)) throw invalid('이동 중단 사유를 확인해 주세요.');
    if ((completed === false && arrivedAt) || (abandonedReason && completed !== false)) throw invalid('완료 여부와 중단 사유가 서로 맞지 않습니다.');
    const firstWaitMinutes = numberOrNull(input.firstWaitMinutes, '실제 첫 승차 대기시간', 10080);
    if (firstWaitMinutes !== null && firstWaitMinutes * 60000 > (arrivedAt ? Date.parse(arrivedAt) : time) - departure) throw invalid('대기시간이 기록된 이동시간보다 깁니다.');
    const outcome = {source: input.source, arrivedAt, firstWaitMinutes, completed, abandonedReason, capacityDenied: boolOrNull(input.capacityDenied, '만차 미탑승'), missedTransfer: boolOrNull(input.missedTransfer, '환승 놓침'), note: text(input.note, '메모', 2000, true), recordedAt: new Date(time).toISOString()};
    Object.assign(outcome, assess(record.criteria, outcome));
    if (record.outcome && outcome.verdict === 'unknown') throw invalid('판정 불가 기록은 추가 근거로 결과를 확정할 때만 보완할 수 있습니다.', 409);
    const history = Array.isArray(record.outcomeHistory) && record.outcomeHistory.length ? record.outcomeHistory : record.outcome ? [record.outcome] : [];
    const next = [...records]; next[index] = {...record, outcome, outcomeHistory: [...history, outcome]};
    persist(next);
    return clone(next[index]);
  }
  async function readBody(req) {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw invalid('JSON 형식이 필요합니다.', 415);
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw invalid('입력이 너무 큽니다.', 413); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw invalid('JSON 입력을 확인해 주세요.'); }
  }
  async function handle(req, res, url, send) {
    if (!url.pathname.startsWith('/api/journey-validation')) return false;
    try {
      if (url.pathname === '/api/journey-validation') {
        if (req.method !== 'GET') throw invalid('GET 요청이 필요합니다.', 405);
        send(res, 200, list());
      } else if (url.pathname === '/api/journey-validation/predictions') {
        if (req.method !== 'POST') throw invalid('POST 요청이 필요합니다.', 405);
        send(res, 201, {record: createPrediction(await readBody(req))});
      } else {
        const match = url.pathname.match(/^\/api\/journey-validation\/([a-f0-9-]{36})\/outcome$/);
        if (!match) throw invalid('요청 경로를 찾을 수 없습니다.', 404);
        if (req.method !== 'POST') throw invalid('POST 요청이 필요합니다.', 405);
        send(res, 201, {record: addOutcome(match[1], await readBody(req))});
      }
    } catch (error) { send(res, error.status || 500, {error: error.status ? 'invalid_journey_validation_input' : 'journey_validation_store_error', message: error.status ? error.message : '이동 검증 기록을 저장하거나 읽지 못했습니다.'}); }
    return true;
  }
  return {handle, list, createPrediction, addOutcome};
}
module.exports = {createJourneyValidation, assess, summarize, calibration, wilson, timestamp, VERSION};
