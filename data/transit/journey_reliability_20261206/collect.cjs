'use strict';
// Bounded, keyless read-only GBIS requests. Raw vehicle keys stay in data/private.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '../../..');
const OUT = __dirname, PRIVATE = path.join(ROOT, 'data/private/journey_reliability_20261206');
const ENDPOINT = 'https://m.gbis.go.kr/api/pastArrival';
const DATES = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
const SEGMENTS = [
  {routeId: '233000378', routeName: 'H404', fromStopId: '233000614', fromSequence: 28, toStopId: '201000592', toSequence: 61},
  {routeId: '216000079', routeName: '737', fromStopId: '233001912', fromSequence: 1, toStopId: '217000543', toSequence: 3}
];
const datesFor = segment => segment.routeId === '233000378' ? ['2026-11-28', ...DATES] : DATES;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const relative = file => path.relative(ROOT, file).split(path.sep).join('/');
function save(file, value) { fs.writeFileSync(file, json(value), 'utf8'); }
function seconds(value, date) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) throw Error('unexpected_event_timestamp_precision');
  const millis = Date.parse(value.replace(' ', 'T') + ':00+09:00');
  if (!Number.isFinite(millis)) throw Error('invalid_event_time');
  const back = new Date(millis + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  if (back !== value) throw Error('invalid_calendar_timestamp');
  const n = (millis - Date.parse(date + 'T00:00:00+09:00')) / 1000;
  if (n < 0 || n > 172800) throw Error('event_outside_service_day_window');
  return n;
}
function parse(raw, request) {
  const payload = JSON.parse(raw), response = payload?.response, header = response?.msgHeader;
  if (!header || typeof header !== 'object') throw Error('missing_provider_header');
  const code = String(header.resultCode);
  if (!['0', '00', '4', '04'].includes(code)) throw Error('provider_error_' + code.replace(/[^0-9a-z_-]/gi, '').slice(0, 30));
  const body = response.msgBody;
  let rows = body?.pastArrivalList ?? [];
  if (!Array.isArray(rows)) rows = [rows];
  if (!['0', '00'].includes(code) && rows.length) throw Error('no_result_code_with_records');
  for (const row of rows) {
    if (!row || typeof row !== 'object' || String(row.routeId) !== request.routeId || String(row.stationId) !== request.stationId || Number(row.staOrder) !== request.sequence || String(row.infotm) !== request.serviceDate.replaceAll('-', '')) throw Error('response_identity_mismatch');
    seconds(row.arrivalDate, request.serviceDate); seconds(row.depatureDate, request.serviceDate);
  }
  return {code, rows, queryTime: header.queryTime ?? null};
}
function derive(ledger) {
  const rows = [], daily = [], exclusions = {};
  const reject = reason => { exclusions[reason] = (exclusions[reason] || 0) + 1; };
  for (const segment of SEGMENTS) for (const serviceDate of datesFor(segment)) {
    const sources = ledger.sources.filter(s => s.routeId === segment.routeId && s.serviceDate === serviceDate);
    if (sources.length !== 2 || sources.some(s => !['received', 'no_records'].includes(s.status))) { daily.push({serviceDate, routeId: segment.routeId, status: 'unassessed_missing_or_failed_endpoint', matchedSegments: 0}); continue; }
    const groups = new Map(); let endpointRows = 0;
    for (const source of sources) {
      const raw = fs.readFileSync(path.join(ROOT, source.path));
      if (sha(raw) !== source.sha256) throw Error('raw_hash_mismatch');
      for (const row of parse(raw, source).rows) {
        endpointRows++;
        const vehicle = row.vehId == null ? '' : String(row.vehId), run = row.routeSeq == null ? '' : String(row.routeSeq);
        if (!vehicle || !run) { reject('missing_vehicle_or_route_sequence'); continue; }
        const key = JSON.stringify([vehicle, run]); if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({sequence: Number(row.staOrder), departure: seconds(row.depatureDate, serviceDate), arrival: seconds(row.arrivalDate, serviceDate)});
      }
    }
    let matched = 0;
    for (const [key, values] of groups) {
      const starts = new Set(values.filter(r => r.sequence === segment.fromSequence && r.departure !== null).map(r => r.departure));
      const ends = new Set(values.filter(r => r.sequence === segment.toSequence && r.arrival !== null).map(r => r.arrival));
      if (starts.size !== 1 || ends.size !== 1) { reject('missing_or_ambiguous_endpoint'); continue; }
      const departureSeconds = [...starts][0], arrivalSeconds = [...ends][0];
      if (arrivalSeconds <= departureSeconds || arrivalSeconds - departureSeconds > 21600) { reject('nonpositive_or_over_six_hour_segment'); continue; }
      const sourceIds = sources.map(s => s.id).sort();
      rows.push({serviceDate, routeId: segment.routeId, fromStopId: segment.fromStopId, fromSequence: segment.fromSequence, toStopId: segment.toStopId, toSequence: segment.toSequence, departureSeconds, arrivalSeconds, sourceKind: 'provider_past_event', sourceId: sourceIds.join('+'), runKeyHash: sha(serviceDate + '|' + segment.routeId + '|' + key).slice(0, 24), partitionRole: serviceDate === '2026-12-05' ? 'external_holdout' : 'training_allowed'});
      matched++;
    }
    daily.push({serviceDate, routeId: segment.routeId, status: matched ? 'observed_endpoint_pairs' : 'no_matched_segments', endpointRows, matchedSegments: matched});
  }
  rows.sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.routeId.localeCompare(b.routeId) || a.departureSeconds - b.departureSeconds || a.runKeyHash.localeCompare(b.runKeyHash));
  return {schemaVersion: 1, collectedAt: ledger.completedAt || ledger.startedAt, sourceKind: 'provider_past_event', eventTimestampResolution: 'minute', timeZone: 'Asia/Seoul', queryOrReceiptTimeUsedAsArrival: false, trainingMaxDate: '2026-12-04', externalHoldoutDates: ['2026-12-05'], rows, daily, exclusions, limits: ['Provider recorded bus passage is not passenger boarding, capacity denial or field-observed journey completion.', 'December 5 is Saturday; weekday-only training cannot establish Saturday performance.', 'Missing/ambiguous endpoint groups are excluded, not imputed as failure.', 'Source queryTime and HTTP/request receipt times are never arrival truth labels.']};
}
async function main() {
  fs.mkdirSync(OUT, {recursive: true}); fs.mkdirSync(PRIVATE, {recursive: true});
  const file = path.join(OUT, 'sources.json'), output = path.join(OUT, 'independent_observations.json');
  if (process.argv.includes('--verify')) {
    const ledger = JSON.parse(fs.readFileSync(file, 'utf8')), expected = JSON.parse(fs.readFileSync(output, 'utf8')), actual = derive(ledger);
    if (json(actual) !== json(expected)) throw Error('independent_output_rebuild_mismatch');
    const keys = actual.rows.map(r => [r.serviceDate, r.routeId, r.runKeyHash].join('|'));
    if (new Set(keys).size !== keys.length) throw Error('duplicate_paired_run');
    console.log(JSON.stringify({status: 'PASS', requests: ledger.sources.length, segments: actual.rows.length, daily: actual.daily, exclusions: actual.exclusions})); return;
  }
  let ledger;
  if (fs.existsSync(file)) {
    ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (JSON.stringify(ledger.lock.segments) !== JSON.stringify(SEGMENTS) || JSON.stringify(ledger.lock.dates) !== JSON.stringify(DATES)) throw Error('locked_protocol_changed');
  } else {
    const startedAt = new Date().toISOString(), nowKstDate = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    if (DATES.some(day => day >= nowKstDate)) throw Error('incomplete_or_future_service_day');
    ledger = {schemaVersion: 1, startedAt, lock: {lockedAt: startedAt, writtenBeforeAnyNewRequest: true, endpoint: ENDPOINT, dates: DATES, segments: SEGMENTS, trainingMaxDate: '2026-12-04', holdoutDates: ['2026-12-05'], plannedRequests: 16, maxRetries: 0, grouping: 'same serviceDate+vehId+routeSeq, unique upstream departure and downstream arrival, 0<duration<=21600 seconds', truthFields: ['arrivalDate', 'depatureDate'], modelOrThresholdSelectedUsingNewHoldout: false}, sources: []};
    fs.writeFileSync(file, json(ledger), {encoding: 'utf8', flag: 'wx'});
  }
  if (!ledger.lock.additionalTrainingRequests) {
    ledger.lock.additionalTrainingRequests = {lockedAt: new Date().toISOString(), routeId: '233000378', serviceDate: '2026-11-28', sequences: [28, 61], role: 'training_only', reason: 'Saturday training date supplement approved before any successful holdout retrieval', holdoutDatesUnchanged: ['2026-12-05']};
    ledger.lock.plannedRequests = 18; save(file, ledger);
  }
  if (process.argv.includes('--retry-sandbox-denied')) {
    const retry = ledger.sources.filter(s => s.status === 'request_or_schema_failed' && ['EACCES', 'EPERM'].includes(s.errorCode));
    if (retry.length) {
      ledger.priorAttempts = [...(ledger.priorAttempts || []), ...retry];
      ledger.sources = ledger.sources.filter(s => !retry.includes(s));
      ledger.executionRetry = {lockedAt: new Date().toISOString(), reason: 'retry outside sandbox after local EACCES; no prior upstream response', count: retry.length};
      delete ledger.completedAt; save(file, ledger);
    }
  }
  let halt = false;
  for (const segment of SEGMENTS) for (const serviceDate of datesFor(segment)) for (const endpoint of [{stationId: segment.fromStopId, sequence: segment.fromSequence}, {stationId: segment.toStopId, sequence: segment.toSequence}]) {
    if (halt) continue;
    const id = segment.routeId + '_' + serviceDate + '_' + endpoint.sequence;
    if (ledger.sources.some(s => s.id === id)) continue;
    const request = {id, serviceDate, routeId: segment.routeId, ...endpoint, requestedAt: new Date().toISOString()};
    const url = new URL(ENDPOINT); for (const [k, v] of Object.entries({routeId: request.routeId, stationId: request.stationId, staOrder: request.sequence, sDay: serviceDate})) url.searchParams.set(k, v);
    try {
      const response = await fetch(url, {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(25000)});
      const raw = Buffer.from(await response.arrayBuffer()), rawFile = path.join(PRIVATE, id + '.' + crypto.randomUUID() + '.source.json');
      fs.writeFileSync(rawFile, raw, {flag: 'wx'});
      Object.assign(request, {receivedAt: new Date().toISOString(), url: url.href, httpStatus: response.status, path: relative(rawFile), sha256: sha(raw), bytes: raw.length});
      if (!response.ok) { request.status = 'http_error'; if ([401, 403, 429].includes(response.status)) halt = true; }
      else { const result = parse(raw, request); Object.assign(request, {status: result.rows.length ? 'received' : 'no_records', providerResultCode: result.code, providerQueryTime: result.queryTime, endpointRows: result.rows.length}); }
    } catch (error) { request.status = 'request_or_schema_failed'; request.errorCode = String(error?.cause?.code || error?.code || error?.name || 'unknown_error').replace(/[^a-z0-9_-]/gi, '').slice(0, 80); }
    ledger.sources.push(request); save(file, ledger);
    console.log(JSON.stringify({serviceDate, routeId: request.routeId, sequence: request.sequence, status: request.status, httpStatus: request.httpStatus ?? null, providerResultCode: request.providerResultCode ?? null, endpointRows: request.endpointRows ?? null}));
  }
  ledger.completedAt = new Date().toISOString(); save(file, ledger);
  const result = derive(ledger); save(output, result);
  console.log(JSON.stringify({status: 'completed', requests: ledger.sources.length, successfulRequests: ledger.sources.filter(s => s.status === 'received').length, segments: result.rows.length, externalHoldoutSegments: result.rows.filter(r => r.serviceDate === '2026-12-05').length, exclusions: result.exclusions}));
}
if (require.main === module) main().catch(error => { console.error(JSON.stringify({status: 'failed', errorCode: String(error?.message || 'unknown_error').replace(/[^a-z0-9_-]/gi, '').slice(0, 80)})); process.exitCode = 1; });
module.exports = {derive, seconds, parse, SEGMENTS, DATES};
