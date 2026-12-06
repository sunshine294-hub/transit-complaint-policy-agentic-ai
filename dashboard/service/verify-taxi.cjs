'use strict';
const assert=require('node:assert/strict');
const {distanceFare,validate,createTaxiRouting}=require('./taxi-routing.cjs');
const {compare,contextKey}=require('../../vulnerability_map/taxi-comparison.js');
async function main(){
 let checks=0;const check=(name,fn)=>{fn();checks++;};
 const day='2026-12-01T12:00',od={origin:{lat:37.136,lon:126.781},destination:{lat:37.265,lon:126.999},departureAt:day};
 check('base and distance boundaries',()=>{for(const [d,v] of [[0,4800],[1800,4800],[1800.01,4900],[1904,4900],[1904.01,5000]])assert.equal(distanceFare(d,day).distanceComponentKrw,v);});
 check('night boundaries in KST',()=>{for(const [t,v]of[['22:59',4800],['23:00',6240],['03:59',6240],['04:00',4800]])assert.equal(distanceFare(1800,'2026-12-01T'+t).distanceComponentKrw,v);});
 check('old fares not backfilled with current rules',()=>assert.equal(distanceFare(2000,'2020-01-01T12:00'),null));
 check('distance fare is partial with no final total',()=>{const f=distanceFare(2000,day);assert.equal(f.finalFareKrw,null);assert.equal(f.status,'partial_estimate');assert.equal(f.excluded.length,3);});
 check('invalid points and impossible dates rejected',()=>{for(const value of [{...od,origin:{lat:null,lon:126}},{...od,origin:{lat:37,lon:'126'}},{...od,departureAt:'2026-02-30T12:00'},{...od,departureAt:'2026-12-01T24:00'}])assert.throws(()=>validate(value));});
 const route={code:'Ok',routes:[{distance:36197.6,duration:2572}],waypoints:[{distance:34},{distance:27}]};let calls=0;
 const engine=createTaxiRouting({minIntervalMs:0,fetcher:async url=>{calls++;assert(url.pathname.endsWith('/126.781,37.136;126.999,37.265'));assert.equal(url.searchParams.get('radiuses'),'200;200');return {ok:true,json:async()=>route};}});
 const [a,b]=await Promise.all([engine.estimate(od),engine.estimate(od)]);
 check('same OD concurrent queries deduplicated',()=>{assert.equal(calls,1);assert.equal(a.rideMinutes,2572/60);assert.equal(a.totalMinutes,null);assert.equal(b.distanceMeters,36197.6);});
 const night=await engine.estimate({...od,departureAt:'2026-12-01T23:00'});
 check('road cache does not cache night fare',()=>{assert.equal(calls,1);assert.equal(night.fare.nightApplied,true);assert(night.fare.distanceComponentKrw>a.fare.distanceComponentKrw);});
 for(const [label,fetcher]of[['network',async()=>{throw Error('offline');}],['bad snap',async()=>({ok:true,json:async()=>({...route,waypoints:[{distance:201},{distance:0}]})})],['no route',async()=>({ok:true,json:async()=>({code:'NoRoute'})})]]){
  const failed=await createTaxiRouting({minIntervalMs:0,fetcher}).estimate(od);check(label+' stays unknown',()=>{assert.equal(failed.status,'unavailable');assert.equal(failed.rideMinutes,null);assert.equal(failed.fare,null);});
 }
 const bus={totalMinutes:81},fare={status:'range',lowerKrw:1650,upperKrw:2050};
 const quote=values=>({confirmed:true,contextKey:contextKey(od),people:1,vehicle:'standard',source:'검증용 앱',forDepartureAt:day,...values});
 check('automatic partial values never become total comparisons',()=>{const v=compare(bus,fare,a);assert.equal(v.totalTimeDifference,null);assert.equal(v.totalFareDifference,null);assert.equal(v.partialTimeDifference,81-2572/60);assert.equal(v.partialFareDifference.low,a.fare.distanceComponentKrw-2050);assert.equal(v.partialFareDifference.high,a.fare.distanceComponentKrw-1650);assert.equal(v.timeQuoted,false);});
 check('empty and unknown values never become zero',()=>{const v=compare(null,{status:'unknown',lowerKrw:0,upperKrw:0},null,{minutes:'',fare:''});assert.equal(v.taxiTime,null);assert.equal(v.taxiFare,null);assert.equal(v.busFare,null);assert.equal(v.fareDifference,null);});
 check('explicit confirmed zero quote is preserved',()=>{const v=compare(bus,fare,a,quote({minutes:'0',fare:'0'}),od);assert.equal(v.taxiTotalMinutes,0);assert.equal(v.taxiTotalFareKrw,0);assert.equal(v.contextStatus,'user_confirmed_quote');});
 check('quotes work without a road or transit route',()=>{const v=compare(null,null,null,quote({minutes:'50',fare:'32000'}),od);assert.equal(v.taxiTotalMinutes,50);assert.equal(v.taxiTotalFareKrw,32000);assert.equal(v.totalTimeDifference,null);});
 check('overlapping fares stay an interval',()=>{const v=compare(bus,fare,a,quote({fare:'1800'}),od);assert.deepEqual(v.totalFareDifference,{low:-250,high:150});});
 check('unconfirmed or mismatched quotes cannot make total comparisons',()=>{for(const q of [{minutes:'40',fare:'30000'},quote({minutes:'40',people:2}),quote({minutes:'40',forDepartureAt:'2026-12-02T12:00'}),quote({minutes:'40',source:''}),quote({minutes:'40',contextKey:contextKey({...od,destination:{lat:37.1,lon:126.7}})})]){const v=compare(bus,fare,a,q,od);assert.equal(v.taxiTotalMinutes,null);assert.equal(v.taxiTotalFareKrw,null);}});
 check('one confirmed quote field does not fill the other',()=>{const v=compare(bus,fare,a,quote({minutes:'40'}),od);assert.equal(v.taxiTotalMinutes,40);assert.equal(v.taxiTotalFareKrw,null);assert.equal(v.totalFareDifference,null);});
 check('wrong response OD is not used as an automatic reference',()=>{const v=compare(bus,fare,{...a,destination:{lat:37,lon:127}},quote({minutes:'40'}),od);assert.equal(v.taxiRideMinutes,null);assert.equal(v.taxiDistanceFareKrw,null);assert.equal(v.taxiTotalMinutes,40);});
 check('request with two passengers cannot reuse a one-person receipt',()=>{const two={...od,people:2};const v=compare(bus,fare,a,quote({minutes:'40',contextKey:contextKey(two)}),two);assert.equal(v.taxiTotalMinutes,null);});
 check('booleans are not zero-valued quotes',()=>{const v=compare(bus,fare,a,quote({minutes:false,fare:false}),od);assert.equal(v.taxiTotalMinutes,null);assert.equal(v.taxiTotalFareKrw,null);});
 check('provided navigation capture is reference data, not a full taxi quote',()=>{const ref=require('./taxi-reference.cjs').createTaxiReference()({origin:{lat:37.1918,lon:126.74245},destination:{lat:37.2016667,lon:126.6445833}});assert(ref);assert.equal(ref.driveMinutes,18);assert.equal(ref.taxiEstimatedFareKrw,15900);assert.equal(ref.totalQuoteVerified,false);assert.equal(ref.exactContextVerified,false);const v=compare(bus,fare,{...a,navigationReference:ref});assert.equal(v.taxiTotalMinutes,null);assert.equal(v.taxiTotalFareKrw,null);});
 console.log('PASS: taxi calculation, routing failures/cache, same OD and comparison boundaries ('+checks+' checks)');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
