'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createDeskStore } = require('./desk-store.cjs');
test('desk store keeps revisions and reports conflicts instead of overwriting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')), s = createDeskStore({ file: path.join(dir, 'sub', 'store.json') });
  assert.deepEqual(s.get().revs, { cases: 0, rule: 0, feedSeen: 0 });
  assert.equal(s.put({ key: 'cases', value: [{ id: 'case-1' }], baseRev: 0 }).rev, 1);
  const c = s.put({ key: 'cases', value: [{ id: 'case-2' }], baseRev: 0 });
  assert.equal(c.conflict, true); assert.equal(c.rev, 1); assert.deepEqual(c.value, [{ id: 'case-1' }]);
  assert.equal(s.put({ key: 'cases', value: [{ id: 'case-1' }, { id: 'case-2' }], baseRev: 1 }).rev, 2);
  assert.equal(s.get().values.cases.length, 2);
  assert.throws(() => s.put({ key: 'secret', value: {}, baseRev: 0 }), /bad_key/);
  assert.throws(() => s.put({ key: 'cases', value: {}, baseRev: 2 }), /bad_value/);
  assert.throws(() => s.put({ key: 'cases', value: [{ name: 'x' }], baseRev: 2 }), /bad_case/);
});

test('approval requires current revision and an explicit pending item, preserves proposal and locks resubmission', () => {
 const s = createDeskStore({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')), 'store.json') });
 s.upsertCase({id:'web-new',source:'민원 작성 화면',status:'접수',type:'headway',suggestedType:'headway',classificationStatus:'pending'});
 assert.equal(s.approve({id:'web-new',type:'driver',baseRev:0}).conflict,true);
 assert.equal(s.get().values.cases[0].classificationStatus,'pending');
 assert.throws(()=>s.approve({id:'web-new',type:'invalid',baseRev:1}),/invalid_classification/);
 assert.throws(()=>s.approve({id:'missing',type:'headway',baseRev:1}),/case_not_found/);
 const a=s.approve({id:'web-new',type:'driver',baseRev:1},'2026-12-05T10:00:00.000Z');
 assert.equal(a.conflict,false);assert.equal(a.rev,2);assert.equal(a.item.type,'driver');
 assert.equal(a.item.suggestedType,'headway');assert.equal(a.item.classificationStatus,'approved');
 assert.equal(a.item.approvedAt,'2026-12-05T10:00:00.000Z');assert.equal(a.item.typeBy,'담당자');
 assert.equal(s.approve({id:'web-new',type:'fare',baseRev:2}).error,'classification_not_pending');
 assert.equal(s.upsertCase({id:'web-new',status:'접수',type:'fare'}).updated,false);
 assert.equal(s.get().revs.cases,2);assert.equal(s.get().values.cases[0].type,'driver');
});

test('ordinary PUT cannot approve a citizen case or undo an approved classification after conflict rebasing', () => {
 const s=createDeskStore({file:path.join(fs.mkdtempSync(path.join(os.tmpdir(),'desk-')),'store.json')});
 const initial={id:'web-shared',source:'민원 작성 화면',status:'접수',type:'headway',suggestedType:'headway',typeBy:'자동(규칙)',classificationStatus:'pending'};
 s.upsertCase(initial);
 const forged={...initial,classificationStatus:'approved',approvedAt:'2000-01-01T00:00:00Z',suggestedType:'fare',altPick:{chosen:'test'}};
 const ordinary=s.put({key:'cases',value:[forged],baseRev:1});
 assert.equal(ordinary.value[0].classificationStatus,'pending');assert.equal(ordinary.value[0].approvedAt,undefined);
 assert.equal(ordinary.value[0].suggestedType,'headway');assert.equal(ordinary.value[0].altPick.chosen,'test');
 const stale=s.get().values.cases[0], approved=s.approve({id:initial.id,type:'capacity',baseRev:2},'2026-12-05T11:00:00Z');
 assert.equal(s.put({key:'cases',value:[{...stale,status:'검토 중'}],baseRev:2}).conflict,true);
 const rebased=s.put({key:'cases',value:[{...stale,status:'검토 중',type:'fare',typeBy:'자동(AI)',source:'전화·방문',suggestedType:'driver',approvedAt:'forged'}],baseRev:3});
 const final=rebased.value[0];
 for(const k of ['classificationStatus','approvedAt','suggestedType','type','typeBy']) assert.equal(final[k],approved.item[k],k+' must use approved server value');
 assert.equal(final.source,'민원 작성 화면');assert.equal(final.status,'검토 중');
 assert.equal(s.put({key:'cases',value:[{id:'web-added',source:'민원 작성 화면',type:'fare',classificationStatus:'approved',approvedAt:'forged'}],baseRev:4}).conflict,false);
 const added=s.get().values.cases[0];assert.equal(added.classificationStatus,'pending');assert.equal(added.approvedAt,undefined);
 assert.equal(s.get().values.cases.some(c=>c.id===initial.id),false,'existing delete flow stays available');
});
