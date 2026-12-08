'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {initialize}=require('./build-db.cjs'),{createService}=require('./server.cjs');

async function main(){
 const dir=fs.mkdtempSync(path.join(__dirname,'verify-boarding-path-')),dbPath=path.join(dir,'test.sqlite'),tablePath=path.join(dir,'boarding.json');
 const route='233000378',ids=['terminal','A','middle','B','other','A','middle2','B','terminal2'];
 const routeStops=Object.fromEntries(ids.map((id,i)=>[i+1,{stop_id:id,name:id,lambda:id==='other'?null:i+1}]));
 fs.writeFileSync(tablePath,JSON.stringify({routes:{[route]:routeStops}}));
 const actualDir=path.join(dir,'actual'),rawDir=path.join(actualDir,'raw');fs.mkdirSync(rawDir,{recursive:true});
 const progressPath=path.join(actualDir,'progress.json');let clock=Date.now();
 const progress=complete=>{fs.writeFileSync(progressPath,JSON.stringify({from:'20251215',to:'20251221',startPage:1,endPage:1,...(complete?{completedAt:'2026-12-03T00:00:00Z'}:{})}));clock+=1000;fs.utimesSync(progressPath,clock/1000,clock/1000);};
 const row=(date,hour,id,count,operator='operator')=>[date,hour,'test',id,id,count,0,operator];
 const pagePath=path.join(rawDir,'page-00001.json');
 fs.writeFileSync(pagePath,JSON.stringify({page:1,kept:[row('20251215',8,'A',4),row('20251215',8,'A',4),row('20251216',8,'A',6),row('20251215',9,'A',8),row('20251220',8,'A',7),row('20251221',8,'A',9),row('20251215',8,'middle',0),row('20251215',8,'middle2',3,'one'),row('20251215',8,'middle2',4,'two'),row('20251215',8,'B',2),row('20251215',8,'B',3),row('20251214',8,'A',999)]}));progress(true);
 const db=new DatabaseSync(dbPath);initialize(db);
 db.prepare('INSERT INTO routes VALUES(?,?,?,?)').run(route,'test','test','mock');
 db.prepare('INSERT INTO stops VALUES(?,?,?,?)').run('A','A',126.7,37.1);
 db.prepare('INSERT INTO route_stops VALUES(?,?,?,?,?,?)').run(route,1,'A','up',1,'mock');db.close();
 const service=createService({dbPath,boardingLambdaPath:tablePath,actualBoardingDir:actualDir,key:null});
 await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+service.server.address().port;
 const query=async params=>{const response=await fetch(base+'/api/boarding-path?'+new URLSearchParams({routeId:route,...params}));assert.equal(response.status,200);return response.json();};
 const ready=async(params,sequences)=>{const result=await query(params);assert.equal(result.status,'ready');assert.deepEqual(result.items.map(s=>s.sequence),sequences);assert.ok(result.items.every(s=>s.sequence>=result.from_sequence&&s.sequence<result.to_sequence));return result;};
 const unmatched=async params=>{const result=await query(params);assert.equal(result.status,'unmatched');assert.deepEqual(result.items,[]);};
 try{
  await ready({fromStopId:'A',toStopId:'B',fromSequence:2,toSequence:4},[2,3]);
  await ready({fromStopId:'A',toStopId:'B',fromSequence:6,toSequence:8},[6,7]);
  await ready({fromStopId:'A',toStopId:'B',fromSequence:6,toSequence:5},[6,7]);
  await ready({fromStopId:'A',toStopId:'B',fromSequence:3,toSequence:4},[2,3]);
  await ready({fromStopId:'A',toStopId:'A',fromSequence:2,toSequence:6},[2,3,4,5]);
  await ready({fromSequence:2,toSequence:4},[2,3]);
  await unmatched({fromStopId:'A',toStopId:'B'});
  await unmatched({fromStopId:'A',toStopId:'B',fromSequence:5,toSequence:5});
  await unmatched({fromStopId:'A',toStopId:'B',fromSequence:6,toSequence:4});
  await unmatched({fromStopId:'A',toStopId:'missing',fromSequence:2,toSequence:4});
  await unmatched({fromStopId:'missing',toStopId:'B',fromSequence:2,toSequence:4});
  await unmatched({fromStopId:'A',fromSequence:2});
  await unmatched({toStopId:'B',toSequence:4});
  await unmatched({});
  const missing=await query({routeId:'999999999',fromSequence:1,toSequence:3});assert.equal(missing.status,'no_table');assert.deepEqual(missing.items,[]);
  let actual=await query({fromSequence:2,toSequence:4,hour:8,dayType:'weekday'});
  assert.equal(actual.items[0].actual_boarding.boardings,10,'Duplicate page records are counted once');
  assert.equal(actual.items[0].actual_boarding.days,5,'All five target weekdays form the denominator');
  assert.equal(actual.items[0].actual_boarding.average,2);
  assert.equal(actual.items[0].actual_boarding.recordDays,2);
  assert.equal(actual.items[0].actual_boarding.hour,8);
  assert.equal(actual.items[0].actual_day_boarding.average,18/5,'Daily fallback includes the other hour');
  assert.equal(actual.items[1].actual_boarding.average,0,'An explicit source zero remains zero');
  actual=await query({fromSequence:2,toSequence:4,hour:10,dayType:'weekday'});
  assert.equal(actual.items[0].actual_boarding,null,'No source record is not fabricated as zero');
  assert.equal(actual.items[0].actual_day_boarding.average,18/5);
  actual=await query({fromSequence:2,toSequence:4,hour:8,dayType:'saturday'});assert.equal(actual.items[0].actual_boarding.average,7);assert.equal(actual.items[0].actual_boarding.days,1);
  actual=await query({fromSequence:2,toSequence:4,hour:8,dayType:'sunday'});assert.equal(actual.items[0].actual_boarding.average,9);
  actual=await query({fromSequence:2,toSequence:4});assert.equal(actual.items[0].actual_boarding.average,34/7);
  actual=await query({fromSequence:6,toSequence:9,hour:8});assert.equal(actual.items[1].actual_boarding,null,'Multiple operators cannot be attributed safely');assert.equal(actual.items[2].actual_boarding,null,'Conflicting duplicate values cannot be summed');
  progress(false);actual=await query({fromSequence:2,toSequence:4});assert.equal(actual.items[0].actual_boarding,null,'Incomplete collection has no validated denominator');
  progress(true);fs.unlinkSync(pagePath);actual=await query({fromSequence:2,toSequence:4});assert.equal(actual.items[0].actual_boarding,null,'A missing collected page invalidates coverage');
  for(const period of [{hour:'24'},{hour:''},{hour:'bad'},{dayType:'bad'}]){const response=await fetch(base+'/api/boarding-path?'+new URLSearchParams({routeId:route,fromSequence:2,toSequence:4,...period}));assert.equal(response.status,400);}
  console.log(JSON.stringify({status:'PASS',segmentChecks:15,actualBoardingChecks:21,note:'HTTP endpoint verifies segment scope, loop endpoints, source counts, periods, complete collection, missing and conflicting records'}));
 }finally{
  await new Promise(resolve=>service.server.close(resolve));
  for(const name of fs.readdirSync(rawDir))fs.unlinkSync(path.join(rawDir,name));fs.rmdirSync(rawDir);fs.unlinkSync(progressPath);fs.rmdirSync(actualDir);
  for(const name of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir);
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
