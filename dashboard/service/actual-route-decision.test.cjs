'use strict';
// 의사결정 보조(혜택 인원·차량/기사·평소 비교·운행 희소 시간대·같은 번호 노선 구분)를 실제 DB로 검증한다.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'../..');
const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
const {createActualRouteSimulation,dayType}=require('./actual-route-simulation.cjs');
const sim=createActualRouteSimulation({db,root:ROOT});
const base=sim.options({}).defaults;
test('typical summary equals independent per-date comparisons of the same day type',()=>{
 const input={...base,candidate:{shiftMinutes:0,addedDepartures:['08:15']}},r=sim.compare(input),t=r.decision.typical;
 assert.equal(t.status,'ready');const dates=sim.options({routeId:base.routeId}).dates.filter(d=>!d.partial&&d.dayType===dayType(base.date));
 const manual=[];for(const d of dates){try{const x=sim.compare({...input,date:d.date});if(Number.isFinite(x.baseline.metrics.meanWait)&&Number.isFinite(x.candidate.metrics.meanWait))manual.push(x.baseline.metrics.meanWait-x.candidate.metrics.meanWait);}catch{}}
 assert.equal(t.usedDates,manual.length);const s=[...manual].sort((a,b)=>a-b),m=s.length%2?s[s.length>>1]:(s[s.length/2-1]+s[s.length/2])/2;
 assert.ok(Math.abs(t.medianReduction-m)<1e-9);assert.ok(Math.abs(t.minReduction-s[0])<1e-9&&Math.abs(t.maxReduction-s.at(-1))<1e-9);
 assert.equal(t.dates.find(d=>d.date===base.date).reduction,r.deltas.meanWait.reduction);
});
test('riders follow hourly boarding data: stop hourly > route hourly > daily average',()=>{
 const r=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:15']}}),p=r.decision.riders;
 assert.equal(p.status,'estimated');assert.ok(['stop_hourly','route_hourly','daily_average'].includes(p.method));
 if(p.method==='route_hourly'){const prof=require(path.join(ROOT,'data/ridership/hourly_profile_20261204/hourly_profile.json')).routes[base.routeId].weekday,total=prof.reduce((a,v)=>a+v,0);const share=(prof[7]+prof[8])/total;assert.ok(Math.abs(p.windowRiders-p.perDeparture*r.baseline.departures.length*share)<1e-9);}
 assert.ok(Math.abs(p.personMinutesSaved-p.windowRiders*r.deltas.meanWait.reduction)<1e-9);
});
test('observed arrival mode weights the window by the hourly card profile and integrates exactly',()=>{
 const r=sim.compare({...base,arrival:{mode:'observed'}});assert.equal(r.provenance.waitBasis,'hourly_card_boarding_profile_exact_integration');const pieces=r.common.arrivalProfile.pieces;assert.ok(Math.abs(pieces.reduce((a,x)=>a+x.share,0)-1)<1e-9);
 const clock=t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60,deps=r.baseline.departures.map(d=>d.departureSeconds);let s=0;for(const p of pieces){const a=clock(p.from),b=clock(p.to);for(let x=a+0.5;x<b;x+=1){const nd=deps.find(v=>v>=x);s+=p.share/(b-a)*(nd-x);}}
 assert.ok(Math.abs(s/60-r.baseline.metrics.meanWait)<1e-3);
});
test('a peak layered on the observed profile keeps the rest on the card profile and integrates exactly',()=>{
 const r=sim.compare({...base,arrival:{mode:'peak',center:'08:20',halfWidthMinutes:15,share:0.7,base:'observed'}});assert.equal(r.common.arrivalAssumption,'observed_plus_peak');const P=r.common.arrivalProfile;assert.ok(Math.abs(P.pieces.reduce((a,x)=>a+x.share,0)-1)<1e-9);
 const clock=t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60,inPeak=P.pieces.filter(p=>clock(p.from)>=clock('08:05')&&clock(p.to)<=clock('08:35')).reduce((a,x)=>a+x.share,0),baseIn=P.base.reduce((a,p)=>a+p.share*Math.max(0,Math.min(clock(p.to),clock('08:35'))-Math.max(clock(p.from),clock('08:05')))/(clock(p.to)-clock(p.from)),0);
 assert.ok(Math.abs(inPeak-(0.7+0.3*baseIn))<1e-9);assert.throws(()=>sim.compare({...base,arrival:{mode:'peak',center:'08:20',halfWidthMinutes:15,share:0.7,base:'other'}}));
});
test('up to two peaks: within moves usual riders, extra adds new riders to the benefit count',()=>{
 const one=sim.compare({...base,arrival:{mode:'peak',base:'observed',peaks:[{center:'08:20',halfWidthMinutes:15,kind:'within',share:0.7}]}}),legacy=sim.compare({...base,arrival:{mode:'peak',base:'observed',center:'08:20',halfWidthMinutes:15,share:0.7}});
 assert.equal(one.baseline.metrics.meanWait,legacy.baseline.metrics.meanWait);assert.equal(one.decision.riders.windowRiders,sim.compare(base).decision.riders.windowRiders);
 const ex=sim.compare({...base,arrival:{mode:'peak',base:'observed',peaks:[{center:'07:30',halfWidthMinutes:10,kind:'within',share:0.3},{center:'08:20',halfWidthMinutes:15,kind:'extra',people:30}]}});assert.ok(Math.abs(ex.decision.riders.windowRiders-(one.decision.riders.windowRiders+30))<1e-9);assert.ok(Math.abs(ex.common.arrivalProfile.pieces.reduce((a,x)=>a+x.share,0)-1)<1e-9);
 assert.throws(()=>sim.compare({...base,arrival:{mode:'peak',peaks:[{center:'08:00',halfWidthMinutes:15,kind:'within',share:0.7},{center:'08:30',halfWidthMinutes:15,kind:'within',share:0.5}]}}),/넘습니다/);
 assert.throws(()=>sim.compare({...base,arrival:{mode:'peak',peaks:[1,2,3].map(()=>({center:'08:00',halfWidthMinutes:15,kind:'within',share:0.1}))}}),/1~2개/);
});
test('losers: added runs harm nobody; shifts harm exactly the riders who now miss a bus (brute force)',()=>{
 const add=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:31']}}).decision.losers.wait;assert.equal(add.loseShare,0);assert.ok(add.gainShare>0);
 const r=sim.compare({...base,arrival:{mode:'observed'},candidate:{shiftMinutes:-5,addedDepartures:[]}}),L=r.decision.losers.wait,clock=t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60,bd=r.baseline.departures.map(x=>x.departureSeconds),cd=r.candidate.departures.map(x=>x.departureSeconds);let lose=0,sum=0,tot=0;
 for(const p of r.common.arrivalProfile.pieces){const a=clock(p.from),b=clock(p.to);for(let x=a+0.5;x<b;x+=1){const w=p.share/(b-a),nb=bd.find(v=>v>x),nc=cd.find(v=>v>x);if(nb==null||nc==null)continue;tot+=w;if(nc-nb>30){lose+=w;sum+=w*(nc-nb);}}}
 assert.ok(Math.abs(L.loseShare-lose/tot)<1e-6);assert.ok(Math.abs(L.meanLossMinutes-sum/lose/60)<1e-6);assert.ok(L.ranges.length>0);assert.ok(Math.abs(L.losePeople-r.decision.riders.windowRiders*L.loseShare)<1e-9);
});
test('timetable-aware passengers: margin from earlier dates keeps misses near target on later dates',()=>{
 const r=sim.compare(base),m=r.baseline.metrics;assert.ok(m.timetableStopWait>0&&m.timetableStopWait<=m.meanWait);
 // 같은 편 편차를 날짜 앞/뒤 절반으로 나눠 5% 여유시간을 검증
 const dev=sim._deviation(base.routeId,base.fromSequence,dayType(base.date));assert.ok(dev&&dev.n>=30);const dates=[...new Set(dev.byDay.map(d=>d[0]))].sort(),split=dates[Math.floor(dates.length/2)];
 const tr=dev.byDay.filter(d=>d[0]<split).map(d=>d[1]).sort((a,b)=>a-b),te=dev.byDay.filter(d=>d[0]>=split).map(d=>d[1]);const margin=-tr[Math.floor(0.05*(tr.length-1))];const miss=te.filter(e=>margin+e<0).length/te.length;
 assert.ok(miss<0.12,'out-of-sample miss '+miss);
});
test('shift-only plans add no runs; added runs add one cycle of vehicle hours each',()=>{
 const s=sim.compare({...base,candidate:{shiftMinutes:-5,addedDepartures:[]}}).decision.resources;assert.equal(s.addedRuns,0);assert.equal(s.addedVehicleHours,0);assert.equal(s.kind,'none');
 const a=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:15','08:45']}}).decision.resources;assert.equal(a.addedRuns,2);assert.ok(Math.abs(a.addedVehicleHours-2*a.cycleMinutes/60)<1e-9);
 assert.ok(['driver_only','vehicles'].includes(a.kind));assert.ok(a.candidateWindowVehicles>=a.baselineWindowVehicles);assert.ok(a.extraVehicles<=a.candidateWindowVehicles-a.baselineWindowVehicles);
});
test('windows with zero or one observed departure are flagged as sparse instead of a plain mean',()=>{
 const r=sim.compare({...base,timeFrom:'01:00',timeTo:'03:00'});assert.ok(r.decision.service.baselineWindowDepartures<=1);assert.equal(r.decision.service.sparse,true);assert.match(r.decision.service.message,/출발/);
 const normal=sim.compare(base).decision.service;assert.equal(normal.sparse,normal.baselineWindowDepartures<=1);
});
test('added runs take ride time from the nearest real trips at that time of day',()=>{
 const r=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:31']}}),added=r.candidate.departures.find(d=>String(d.basis).startsWith('added'));
 const known=r.baseline.departures.filter(d=>Number.isFinite(d.rideMinutes)&&Math.abs(d.departureSeconds-added.departureSeconds)<=5400),t=added.departureSeconds,pick=[...known.filter(d=>d.departureSeconds<=t).slice(-2),...known.filter(d=>d.departureSeconds>t).slice(0,2)].map(d=>d.rideMinutes).sort((a,b)=>a-b);
 const m=pick.length%2?pick[pick.length>>1]:(pick[pick.length/2-1]+pick[pick.length/2])/2;assert.equal(added.basis,'added_nearby');assert.ok(Math.abs(added.rideMinutes-m)<1e-9);
});
test('app-informed passengers never stand longer than random arrivals and the margin is validated out of sample',()=>{
 const r=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:31']}});for(const arm of ['baseline','candidate']){const m=r[arm].metrics;assert.ok(m.informedStopWait>0&&m.informedStopWait<=m.meanWait);assert.ok(m.informedMissRate>=0&&m.informedMissRate<0.2);assert.ok(m.informedTotalWait>=m.meanWait);}
 const rel=require(path.join(ROOT,'data/transit/arrival_reliability_20261204/arrival_reliability.json'));for(const v of Object.values(rel.validation))assert.ok(Math.abs(v.testMiss-v.targetMiss)<0.02,'margin chosen on early dates must keep ~5% misses on later dates');
});
test('same-numbered routes get endpoint labels and every label is unique',()=>{
 const routes=sim.options({}).routes,labels=routes.map(r=>r.label);assert.equal(new Set(labels).size,labels.length);
 const counts=new Map();for(const r of routes)counts.set(r.name,(counts.get(r.name)||0)+1);for(const r of routes)assert.equal(r.label===r.name,counts.get(r.name)===1);
});
test('decision support is deterministic so saved runs re-verify',()=>{const input={...base,candidate:{shiftMinutes:0,addedDepartures:['08:15']}};assert.equal(JSON.stringify(sim.compare(input)),JSON.stringify(sim.compare(input)));});
test('removed departures (감편) drop the nearest observed run and report the cut-side wait exactly',()=>{
 const input={...base,candidate:{shiftMinutes:0,addedDepartures:[]}},plain=sim.compare(input),deps=plain.baseline.departures.map(d=>d.departureSeconds),win=[sim.normalize(input).timeFrom,sim.normalize(input).timeTo].map(t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60);
 assert.equal('removedDepartures' in plain.input.candidate,false,'no removal keeps the old input shape');
 const i=deps.findIndex((t,k)=>k>0&&k<deps.length-1&&(t<win[0]||t>win[1]));assert.ok(i>0);const t=deps[i],prev=deps[i-1],next=deps[i+1],text=String(Math.floor(t/3600)).padStart(2,'0')+':'+String(Math.floor(t%3600/60)).padStart(2,'0');
 const r=sim.compare({...input,candidate:{shiftMinutes:0,addedDepartures:[],removedDepartures:[text]}}),cut=r.decision.cut;
 assert.deepEqual(r.input.candidate.removedDepartures,[text]);assert.equal(r.candidate.departures.length,deps.length-1);assert.ok(!r.candidate.departures.some(d=>d.departureSeconds===t));
 assert.equal(cut.status,'ready');assert.deepEqual([cut.baselineDepartures,cut.candidateDepartures],[3,2]);
 const from=Math.floor(prev/60)*60,span=next-from,bw=((prev-from)**2+(t-prev)**2+(next-t)**2)/2/span/60,cw=span/2/60;
 assert.ok(Math.abs(cut.baselineWait-bw)<1e-9,'uniform baseline wait over the affected span');assert.ok(Math.abs(cut.candidateWait-cw)<1e-9,'candidate waits for the next run');assert.ok(cut.increase>0);
 assert.equal(cut.maxGapAfter,(next-prev)/60);assert.equal(r.decision.resources.removedRuns,1);
 if(cut.riders)assert.ok(Math.abs(cut.personMinutesLost-cut.riders.people*cut.increase)<1e-9);
});
test('moving a run keeps total runs, needs no extra driver hours, and unmatched removals are reported not applied',()=>{
 const r=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:['08:15'],removedDepartures:['21:30']}});
 assert.equal(r.candidate.departures.length,r.baseline.departures.length);assert.equal(r.decision.resources.addedRuns,0);
 const miss=sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:[],removedDepartures:['03:00']}});
 assert.equal(miss.candidate.departures.length,miss.baseline.departures.length);assert.equal(miss.decision.cut.status,'unmatched');assert.ok(miss.warnings.some(w=>w.includes('03:00')));
 assert.throws(()=>sim.compare({...base,candidate:{shiftMinutes:0,addedDepartures:[],removedDepartures:['21:30','21:30']}}),/중복/);
});
