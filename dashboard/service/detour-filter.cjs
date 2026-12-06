'use strict';
// 너무 오래 돌아가는 대체 경로를 걸러낸다(멘토 의견 2026-12-04 반영).
// 기준: 같은 조회에서 가장 일찍 도착하는 경로의 도착시각.
//  - 그보다 max(MIN_EXTRA, 최단 총소요 x RATIO)분 넘게 늦게 도착하는 경로는 숨긴다.
//  - 희망 도착시각(arriveBy)을 받으면 그 시각을 넘기는 경로도 숨긴다.
//    단, 모든 경로가 넘기면 가장 빠른 1개는 남기고 lateForDeadline으로 표시한다.
//  - 민원 노선(alternative가 아닌 경로)은 비교 기준이므로 숨기지 않는다.
// 숨긴 경로는 hiddenJourneys에 사유와 함께 남겨 화면에서 "몇 개를 왜 뺐는지" 설명할 수 있게 한다.
const MIN_EXTRA_MINUTES = 30, RATIO = 0.5;

function parseClock(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h <= 47 && min < 60 ? h * 3600 + min * 60 : null;
}
const clock = s => String(Math.floor(s / 3600) % 24).padStart(2, '0') + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0');

function filterDetours(result, { arriveBy = null } = {}) {
  const journeys = Array.isArray(result?.journeys) ? result.journeys : [];
  const deadline = parseClock(arriveBy);
  if (!journeys.length) return { ...result, detourFilter: { applied: false, arriveBy: deadline == null ? null : clock(deadline), hiddenCount: 0 } };
  const fastest = journeys.reduce((a, b) => (b.arrivalSeconds < a.arrivalSeconds ? b : a));
  const limitMinutes = Math.max(MIN_EXTRA_MINUTES, RATIO * fastest.totalMinutes);
  const limitSeconds = fastest.arrivalSeconds + limitMinutes * 60;
  const kept = [], hidden = [];
  for (const j of journeys) {
    const protectedJourney = j === fastest || (result.comparisonRouteId && !j.alternative);
    const extra = (j.arrivalSeconds - fastest.arrivalSeconds) / 60;
    if (!protectedJourney && j.arrivalSeconds > limitSeconds) hidden.push({ ...j, hiddenReason: 'detour', extraMinutes: Math.round(extra) });
    else if (!protectedJourney && deadline != null && j.arrivalSeconds > deadline) hidden.push({ ...j, hiddenReason: 'after_deadline', extraMinutes: Math.round(extra) });
    else kept.push(j);
  }
  let lateForDeadline = false;
  if (deadline != null) {
    for (const j of kept) j.lateForDeadline = j.arrivalSeconds > deadline;
    lateForDeadline = kept.every(j => j.lateForDeadline);
  }
  return {
    ...result,
    journeys: kept,
    hiddenJourneys: hidden,
    detourFilter: {
      applied: true,
      baselineArrival: clock(fastest.arrivalSeconds),
      limitMinutes: Math.round(limitMinutes),
      arriveBy: deadline == null ? null : clock(deadline),
      hiddenCount: hidden.length,
      hiddenDetour: hidden.filter(j => j.hiddenReason === 'detour').length,
      hiddenAfterDeadline: hidden.filter(j => j.hiddenReason === 'after_deadline').length,
      allLateForDeadline: lateForDeadline,
      rule: '가장 빨리 도착하는 경로보다 ' + Math.round(limitMinutes) + '분(최소 ' + MIN_EXTRA_MINUTES + '분, 최단 총소요의 ' + RATIO * 100 + '%) 넘게 늦게 도착하는 대체 경로' + (deadline != null ? '와 희망 도착 ' + clock(deadline) + '을 넘기는 대체 경로' : '') + '는 숨겼습니다. 민원 노선 경로는 비교 기준으로 항상 표시합니다.'
    }
  };
}

module.exports = { filterDetours, parseClock, MIN_EXTRA_MINUTES, RATIO };
