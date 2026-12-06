'use strict';
// 민원 처리 대장·처리기한 기준·공지 확인 기록을 서버 파일 하나에 저장한다(같은 서버를 쓰는 담당자가 함께 본다).
// 키마다 rev(고침 번호)를 두고, 화면이 들고 있던 rev와 다르면 409로 알려 화면이 합친 뒤 다시 저장하게 한다.
const fs = require('node:fs'), path = require('node:path');
const M = require('../../vulnerability_map/agency-desk-model.js');
const KEYS = { cases: 'array', rule: 'object', feedSeen: 'object' };
const MAX_BYTES = 2 * 1024 * 1024;
function createDeskStore({ file }) {
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
  const write = data => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); };
  function get() { const d = read(), out = { values: {}, revs: {}, updatedAt: {} }; for (const k of Object.keys(KEYS)) { out.values[k] = d[k]?.value ?? null; out.revs[k] = d[k]?.rev || 0; out.updatedAt[k] = d[k]?.at || null; } return out; }
  // 일반 대장 저장은 접수·업무 정보만 바꾼다. 분류 확정과 승인 이력은 approve()에서만 기록한다.
  function preserveClassification(value, previous) {
    const oldById = new Map((previous || []).map(c => [c.id, c]));
    return value.map(c => {
      const old = oldById.get(c.id);
      if (old?.source !== '민원 작성 화면' && c.source !== '민원 작성 화면') return c;
      const next = { ...c, source: old?.source === '민원 작성 화면' ? old.source : c.source };
      if (old && M.classificationOf(old) === 'approved') {
        for (const key of ['classificationStatus', 'approvedAt', 'suggestedType', 'type', 'typeBy', 'location', 'stopId', 'stopName']) {
          if (Object.hasOwn(old, key)) next[key] = old[key]; else delete next[key];
        }
      } else {
        next.classificationStatus = 'pending'; delete next.approvedAt;
        next.suggestedType = old?.suggestedType || old?.type || c.suggestedType || c.type || 'other';
      }
      return next;
    });
  }
  function put({ key, value, baseRev }, now = new Date().toISOString()) {
    if (!Object.hasOwn(KEYS, key)) throw Object.assign(Error('bad_key'), { status: 400 });
    if (KEYS[key] === 'array' ? !Array.isArray(value) : !value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(Error('bad_value'), { status: 400 });
    if (key === 'cases' && !value.every(c => c && typeof c === 'object' && typeof c.id === 'string' && c.id.length <= 80)) throw Object.assign(Error('bad_case'), { status: 400 });
    const d = read(), cur = d[key]?.rev || 0;
    if (!Number.isInteger(baseRev) || baseRev !== cur) return { conflict: true, value: d[key]?.value ?? null, rev: cur };
    if (key === 'cases') value = preserveClassification(value, d.cases?.value);
    d[key] = { value, rev: cur + 1, at: now }; write(d); return { conflict: false, rev: cur + 1, at: now, ...(key === 'cases' ? { value } : {}) };
  }
  // 이용자가 민원 작성 화면에서 제출한 민원을 대장에 바로 넣는다(같은 id면 담당자가 손대기 전까지만 갱신).
  function upsertCase(item, now = new Date().toISOString()) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || item.id.length > 80) throw Object.assign(Error('bad_case'), { status: 400 });
    const d = read(), cur = d.cases?.rev || 0, list = Array.isArray(d.cases?.value) ? d.cases.value.slice() : [], i = list.findIndex(c => c && c.id === item.id);
    if (i >= 0) { const old = list[i]; if (old.status !== '접수' || old.typeBy === '담당자' || old.classificationStatus === 'approved' || !!old.approvedAt) return { rev: cur, created: false, updated: false }; list[i] = { ...old, ...item }; }
    else list.push(item);
    d.cases = { value: list, rev: cur + 1, at: now }; write(d); return { rev: cur + 1, created: i < 0, updated: true };
  }
  // 승인 시각은 서버가 기록하고, 같은 revision의 미확인 민원만 확정한다.
  function approve({ id, type, baseRev, location }, now = new Date().toISOString()) {
    if (typeof id !== 'string' || !id || id.length > 80) throw Object.assign(Error('bad_case'), { status: 400 });
    const d = read(), cur = d.cases?.rev || 0, list = Array.isArray(d.cases?.value) ? d.cases.value.slice() : [];
    if (!Number.isInteger(baseRev) || baseRev !== cur) return { conflict: true, value: list, rev: cur };
    const i = list.findIndex(c => c?.id === id);
    if (i < 0) throw Object.assign(Error('case_not_found'), { status: 404 });
    if (!M.isPendingComplaint(list[i])) return { conflict: true, error: 'classification_not_pending', value: list, rev: cur };
    let item;
    const located = location ? { ...list[i], location, stopId: String(location.stop_id), stopName: location.label } : list[i];
    try { item = M.approveClassification(located, type, now); } catch (e) { throw Object.assign(e, { status: 400 }); }
    list[i] = item; d.cases = { value: list, rev: cur + 1, at: now }; write(d);
    return { conflict: false, rev: cur + 1, at: now, item };
  }
  return { get, put, upsertCase, approve, KEYS, MAX_BYTES, file };
}
module.exports = { createDeskStore };
