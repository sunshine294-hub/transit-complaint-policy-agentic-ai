'use strict';
const assert=require('node:assert/strict');
const {filterDetours,parseClock}=require('./detour-filter.cjs');
const j=(arrMin,total,alt=true)=>({arrivalSeconds:arrMin*60,totalMinutes:total,alternative:alt,legs:[]});
// 08:00 출발 기준. 최단 08:40 도착(40분) → 한도 max(30, 20)=30분 → 09:10 넘으면 숨김
let r=filterDetours({comparisonRouteId:'R1',journeys:[j(480+40,40,false),j(480+55,55),j(480+75,75),j(480+120,120,false)]});
assert.equal(r.journeys.length,3);
assert.equal(r.hiddenJourneys.length,1);
assert.equal(r.hiddenJourneys[0].arrivalSeconds,(480+75)*60,'09:15 도착 대체경로는 숨김');
assert.ok(r.journeys.some(x=>x.arrivalSeconds===(480+120)*60),'민원 노선 경로는 늦어도 유지');
assert.equal(r.detourFilter.limitMinutes,30);
// 긴 이동(100분)은 비율 기준 50분 적용
r=filterDetours({journeys:[j(600,100),j(645,145),j(660,160)]});
assert.equal(r.detourFilter.limitMinutes,50);
assert.deepEqual(r.journeys.map(x=>x.arrivalSeconds),[600*60,645*60]);
// 희망 도착 09:00: 08:50 유지, 08:58 유지, 09:05 숨김(after_deadline)
r=filterDetours({journeys:[j(530,50),j(538,58),j(545,65)]},{arriveBy:'09:00'});
assert.deepEqual(r.journeys.map(x=>x.arrivalSeconds/60),[530,538]);
assert.equal(r.hiddenJourneys[0].hiddenReason,'after_deadline');
assert.equal(r.detourFilter.allLateForDeadline,false);
// 모두 희망시각 초과: 최단 1개는 남기고 표시
r=filterDetours({journeys:[j(560,80),j(570,90)]},{arriveBy:'09:00'});
assert.equal(r.journeys.length,1);assert.equal(r.journeys[0].lateForDeadline,true);assert.equal(r.detourFilter.allLateForDeadline,true);
// 빈 결과·잘못된 시각
assert.equal(filterDetours({journeys:[]}).journeys.length,0);
assert.equal(parseClock('25:99'),null);assert.equal(parseClock('7:05'),7*3600+300);
console.log('PASS: detour filter');
