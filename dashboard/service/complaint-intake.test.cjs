'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createDeskStore } = require('./desk-store.cjs');
const { createComplaintService } = require('./complaint-service.cjs');
const ROOT = path.resolve(__dirname, '..', '..');

test('desk store upserts submitted complaints until staff take them over', () => {
  const s = createDeskStore({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')), 'store.json') });
  assert.deepEqual(s.upsertCase({ id: 'web-a', status: '접수', summary: '1' }), { rev: 1, created: true, updated: true });
  assert.deepEqual(s.upsertCase({ id: 'web-a', status: '접수', summary: '2' }), { rev: 2, created: false, updated: true });
  assert.equal(s.get().values.cases[0].summary, '2');
  s.put({ key: 'cases', value: [{ id: 'web-a', status: '검토 중', summary: '2' }], baseRev: 2 });
  assert.equal(s.upsertCase({ id: 'web-a', status: '접수', summary: '3' }).updated, false);
  assert.equal(s.get().values.cases[0].summary, '2');
  assert.throws(() => s.upsertCase({ summary: 'x' }), /bad_case/);
});

test('a citizen submission is classified and lands in the desk ledger without contact details', async () => {
  const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE stops(stop_id TEXT,name TEXT,lat REAL,lon REAL); CREATE TABLE routes(route_id TEXT,name TEXT); CREATE TABLE route_stops(route_id TEXT,stop_id TEXT,sequence INTEGER)');
  const deskStore = createDeskStore({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')), 'store.json') });
  const svc = createComplaintService({ db, root: ROOT, deskStore, log: () => {} });
  const text = '오후 2시 H404번 버스가 40분 넘게 안 왔어요. 연락처 010-1234-5678, a@b.com\n' + '기다린 상황을 설명합니다. '.repeat(90) + '\n본문 마지막 내용입니다.';
  assert(text.length > 1000 && text.length < 3000);
  const r = await svc.classifyOne({ text, routeName: 'H404', date: '2026-12-03', useModel: false, save: false, intake: true, intakeId: 'abc12345-xyz' });
  assert.equal(r.intake.registered, true); assert.equal(r.intake.created, true);
  const c = deskStore.get().values.cases[0];
  assert.equal(c.id, 'web-abc12345-xyz'); assert.equal(c.type, r.type); assert.equal(c.status, '접수'); assert.equal(c.source, '민원 작성 화면'); assert.equal(c.route, 'H404'); assert.equal(c.occurredDate, '2026-12-03');
  assert.doesNotMatch(c.summary, /010-1234-5678|a@b\.com/);
  assert.match(c.summary, /40분/);
  assert.equal(c.summary.length, 1000);
  assert(c.originalText.length > c.summary.length);
  assert.doesNotMatch(c.originalText, /010-1234-5678|a@b\.com/);
  assert.match(c.originalText, /\n본문 마지막 내용입니다\.$/);
  assert.equal(c.summary, c.originalText.slice(0, 1000));
  assert.equal(c.classificationStatus, 'pending'); assert.equal(c.suggestedType, r.type); assert.equal(c.approvedAt, undefined);
  const approved = deskStore.approve({ id: c.id, type: 'capacity', baseRev: deskStore.get().revs.cases });
  assert.equal(approved.item.type, 'capacity'); assert.equal(approved.item.suggestedType, r.type);
  assert.equal(approved.item.originalText, c.originalText);
  const repeated = await svc.classifyOne({ text: '새 내용 배차가 길어요', routeName: 'H404', useModel: false, save: false, intake: true, intakeId: 'abc12345-xyz' });
  assert.equal(repeated.intake.registered, false); assert.equal(repeated.intake.locked, true);
  assert.equal(deskStore.get().values.cases[0].type, 'capacity'); assert.equal(deskStore.get().values.cases[0].summary, c.summary);
  assert.equal(deskStore.get().values.cases[0].originalText, c.originalText);
  const none = await svc.classifyOne({ text: '버스가 안 와요', useModel: false, save: false });
  assert.equal(none.intake, undefined, 'no intake flag → nothing registered');
  assert.equal(deskStore.get().values.cases.length, 1);
});
