'use strict';
// 경기도청 「사례별 요금징수 예시」(fare_examples.extracted.txt 1653~1697행)로 계산기 검증.
const assert=require('node:assert');const {journeyFare}=require('./fare.cjs');
const base=new Map(),add=(id,type,fare)=>base.set(id+'|adult|transport_card',{fare,type});
add('G13',13,1650);add('G13b',13,1650);add('G11',11,3200);add('G12',12,2650);add('G30',30,1550);add('G16',16,3450);add('G50',50,null);
const rules=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'..','..','data','transit','fare_rules_20261128','published_fare_rules.json'),'utf8'));
const T={rules,base};const L=(routeId,km,b=36000,a=b+1200)=>({routeId,distanceKm:km,boardSeconds:b,alightSeconds:a});
const chain=(...xs)=>xs.map((x,i)=>L(x[0],x[1],36000+i*1800,36000+i*1800+1200));
const cases=[
 ['일반형 단독 10km(단일요금)',[L('G13',10)],1650,1650],
 ['일반형 단독 17km: 단일 1650 또는 거리비례 1850',[L('G13',17)],1650,1850],
 ['좌석 단독 35km',[L('G12',35)],2650,2650],
 ['경기순환 35km',[L('G16',35)],3550,3550],
 ['직행 20 → 일반 9 (30km 이하)',chain(['G11',20],['G13',9]),3200,3200],
 ['일반 9 → 직행 20',chain(['G13',9],['G11',20]),3200,3200],
 ['마을 9 → 직행 20',chain(['G30',9],['G11',20]),3200,3200],
 ['마을 20 → 좌석 9',chain(['G30',20],['G12',9]),2650,2650],
 ['직행 20 → 일반 14 (34km)',chain(['G11',20],['G13',14]),3300,3300],
 ['일반 4 → 일반 6',chain(['G13',4],['G13b',6]),1650,1650],
 ['마을 4 → 일반 6',chain(['G30',4],['G13',6]),1650,1650],
 ['일반 4 → 일반 26',chain(['G13',4],['G13b',26]),2050,2050],
 ['마을 4 → 일반 26',chain(['G30',4],['G13',26]),2050,2050],
 ['일반 56 → 직행 13',chain(['G13',56],['G11',13]),4000,4000],
];
for(const [name,legs,lo,hi] of cases){const r=journeyFare(legs,{},T);assert.deepEqual([r.minKrw,r.maxKrw],[lo,hi],name+' '+JSON.stringify(r.chains));}
// 환승 시간 초과(주간 31분) → 별도 요금, 같은 노선 재승차 → 할인 없음, 기본요금 미확정 노선 → unknown
assert.equal(journeyFare([L('G13',4,36000,36600),L('G13b',6,36600+31*60,40000)],{},T).minKrw,3300);
assert.equal(journeyFare([L('G13',4,36000,36600),L('G13',6,36700,40000)],{},T).minKrw,3300);
assert.equal(journeyFare([L('G13',4,79200,79800),L('G13b',6,79800+50*60,85000)],{},T).minKrw,1650,'야간 60분 창');
assert.equal(journeyFare([L('G50',5)],{},T).status,'unknown');
console.log('verify-fare: ok',cases.length+4,'cases');
