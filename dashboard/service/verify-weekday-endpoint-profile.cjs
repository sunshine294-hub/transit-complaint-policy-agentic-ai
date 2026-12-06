'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {loadEndpointProfile}=require('./weekday-endpoint-profile.cjs');
const {createCurrentRegistration}=require('./current-registration.cjs');
const ROOT=path.resolve(__dirname,'../..'),DIR='data/transit/route_audit_20261202',P='route737_weekday_endpoint_profile.json',M='endpoint_training_observations.json',ROUTE='216000079';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),checks=[];
const db=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});
const rows=db.prepare('SELECT route_id,stop_id,stop_sequence,boardable,1 alightable FROM route_stops').all();db.close();
const positions=new Map(rows.map(r=>[r.route_id+'|'+r.stop_sequence,r]));
const read=(root,n)=>JSON.parse(fs.readFileSync(path.join(root,DIR,n),'utf8').replace(/^\uFEFF/,''));
const write=(root,n,value)=>fs.writeFileSync(path.join(root,DIR,n),JSON.stringify(value,null,2));
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'manse-endpoint-')),dir=path.join(root,DIR);fs.mkdirSync(dir,{recursive:true});
 const p=read(ROOT,P),m=read(ROOT,M),files=new Set([P,M,'provenance.json','routeStations_216000079.source.json',...m.sources.map(s=>s.path),...p.source_files.holdout.map(s=>s.path)]);
 for(const name of files)fs.copyFileSync(path.join(ROOT,DIR,name),path.join(dir,name));
 fs.mkdirSync(path.dirname(path.join(root,p.source_files.calendar.path)),{recursive:true});fs.copyFileSync(path.join(ROOT,p.source_files.calendar.path),path.join(root,p.source_files.calendar.path));
 return {root,load(extra={}){return loadEndpointProfile({root,positions,registration:createCurrentRegistration({root,rows}),...extra});},profile(edit){const p=read(root,P);edit(p);write(root,P,p);},manifest(edit){const m=read(root,M);edit(m);write(root,M,m);const p=read(root,P);p.source_files.training_sha256=hash(fs.readFileSync(path.join(root,DIR,M)));write(root,P,p);}};
}
function clean(root){const expected=path.resolve(os.tmpdir())+path.sep+'manse-endpoint-';assert(path.resolve(root).startsWith(expected),'refuse cleanup outside dedicated temp folder');fs.rmSync(root,{recursive:true,force:true});}
function test(name,fn){const f=fixture();try{fn(f);checks.push(name);}finally{clean(f.root);}}
function rejects(f,reason){const actual=f.load();assert.equal(actual.status,'rejected');if(reason)assert.equal(actual.reason,reason);assert.deepEqual(actual.tripsFor('2026-12-02'),[]);}
function mutateRaw(f,edit){
 f.manifest(m=>{const receipt=m.sources[0],filename=path.join(f.root,DIR,receipt.path),body=JSON.parse(fs.readFileSync(filename,'utf8'));edit(body,receipt);fs.writeFileSync(filename,JSON.stringify(body));receipt.sha256=hash(fs.readFileSync(filename));for(const row of m.rows)if(row.source_path===receipt.source_path)row.source_sha256=receipt.sha256;});
}
test('real source bundle validates five two-event references',f=>{const actual=f.load();assert.equal(actual.status,'verified',actual.reason);const trips=actual.tripsFor('2026-12-02');assert.equal(trips.length,5);for(const t of trips){assert.equal(t.routeId,ROUTE);assert.equal(t.evidence,'weekday_endpoint_reference');assert.equal(t.events.length,2);assert.deepEqual(t.events.map(e=>[e.stopId,e.sequence]),[['233001912',1],['217000543',3]]);assert(t.events.every(e=>e.arr===e.dep&&e.estimated&&e.sourceId==='weekday_endpoint_profile'));assert(t.events[0].boardable&&t.events[1].alightable);}assert.equal(actual.summary.officialTimetable,false);assert.equal(actual.summary.futureServiceGuaranteed,false);assert.equal(actual.summary.counts.training_endpoint_rows,48);assert.equal(actual.summary.counts.training_matched_segments,24);assert.equal(actual.summary.counts.holdout_prediction_matches,5);assert.equal(actual.summary.holdoutErrors.arrival.mae_seconds,54);});
test('bounded dates and weekends return no modeled trips',f=>{const p=f.load();for(const date of ['2026-11-30','2026-12-05','2026-12-06','2026-12-09','2026-02-30','not-a-date'])assert.deepEqual(p.tripsFor(date),[]);assert.equal(p.tripsFor('2026-12-01').length,5);assert.equal(p.tripsFor('2026-12-08').length,5);});
test('trip objects are fresh and never extend the endpoint',f=>{const p=f.load(),first=p.tripsFor('2026-12-02');first[0].events.push({stopId:'fake'});first[0].profile.trainingDates.push('2099-01-01');assert.equal(p.tripsFor('2026-12-02')[0].events.length,2);assert.equal(p.tripsFor('2026-12-02')[0].profile.trainingDates.length,5);});
test('current registration maps provider sequence to stored sequence',f=>{const current=createCurrentRegistration({root:f.root,rows}),mappedPositions=new Map([['216000079|11',{stop_id:'233001912',boardable:1,alightable:1}],['216000079|13',{stop_id:'217000543',boardable:1,alightable:1}]]);const registration={get:id=>current.get(id),mapLive(id,seq,stop){const result=current.mapLive(id,seq,stop);return result?{...result,sequence:result.sequence+10}:null;}};const p=f.load({registration,positions:mappedPositions});assert.equal(p.status,'verified',p.reason);assert.deepEqual(p.tripsFor('2026-12-02')[0].events.map(e=>e.sequence),[11,13]);});
test('missing current registration rejects the reference',f=>rejects(fixtureProxy(f,{get:()=>null,mapLive:()=>null}),'current_registration_unverified'));
function fixtureProxy(f,registration){return {...f,load:()=>f.load({registration})};}
test('unresolved live mapping rejects the reference',f=>{const current=createCurrentRegistration({root:f.root,rows});rejects(fixtureProxy(f,{get:id=>current.get(id),mapLive:()=>null}),'registration_mapping_unresolved');});
test('boarding restriction is respected',f=>{const blocked=new Map(positions);blocked.set(ROUTE+'|1',{...positions.get(ROUTE+'|1'),boardable:0});const p=f.load({positions:blocked});assert.equal(p.status,'rejected');assert.equal(p.reason,'endpoint_access_unavailable');});
test('raw bytes hash change is rejected',f=>{const source=read(f.root,M).sources[0];fs.appendFileSync(path.join(f.root,DIR,source.path),' ');rejects(f,'source_hash_mismatch');});
test('training manifest SHA is required',f=>{const m=read(f.root,M);m.rows[0].vehicle_id='1';write(f.root,M,m);rejects(f,'source_hash_mismatch');});
test('normalized vehicle mutation cannot bypass a recomputed manifest SHA',f=>{f.manifest(m=>{m.rows[0].vehicle_id='1';});rejects(f,'source_row_mismatch');});
test('normalized date mutation cannot bypass manifest SHA',f=>{f.manifest(m=>{m.rows[0].service_date='2026-12-01';});rejects(f,'source_row_mismatch');});
test('source HTTP failures are not converted to zero observations',f=>{f.manifest(m=>{m.sources[0].http_status=500;});rejects(f,'source_http_error');});
test('provider logical error is rejected even with updated raw hash',f=>{mutateRaw(f,b=>{b.response.msgHeader.resultCode=2;});rejects(f,'source_result_error');});
test('changed provider time must agree with normalized row',f=>{mutateRaw(f,b=>{const raw=b.response.msgBody.pastArrivalList,e=Array.isArray(raw)?raw[0]:raw;e.depatureDate=e.depatureDate.replace('08:00','08:01').replace('08:01','08:03');});rejects(f,'source_row_mismatch');});
test('source path traversal is rejected',f=>{f.manifest(m=>{m.sources[0].source_path='../outside.json';});rejects(f,'invalid_source_path');});
test('changed departure median is rejected',f=>{f.profile(p=>{p.profiles[0].departure_seconds+=60;});rejects(f,'profile_statistic_mismatch');});
test('changed support count is rejected',f=>{f.profile(p=>{p.profiles[0].support_dates--;});rejects(f,'profile_statistic_mismatch');});
test('duplicating a claimed training run cannot conceal an omitted one',f=>{f.profile(p=>{p.profiles[0].training_runs[1]=p.profiles[0].training_runs[0];});rejects(f,'profile_training_runs_mismatch');});
test('dropping an eligible profile is rejected',f=>{f.profile(p=>{p.profiles.pop();});rejects(f,'profile_count_mismatch');});
test('training and holdout cannot overlap',f=>{f.manifest(m=>{m.training_dates[0]='2026-12-01';});f.profile(p=>{p.training_dates[0]='2026-12-01';});rejects(f);});
test('holdout raw source hash is checked',f=>{const s=read(f.root,P).source_files.holdout[0];fs.appendFileSync(path.join(f.root,DIR,s.path),' ');rejects(f,'source_hash_mismatch');});
test('held-out accuracy cannot be relabeled as zero error',f=>{f.profile(p=>{p.holdout.errors.arrival.mae_seconds=0;});rejects(f,'holdout_metric_mismatch');});
test('calendar hash is checked',f=>{const calendar=read(f.root,P).source_files.calendar.path;fs.appendFileSync(path.join(f.root,calendar),' ');rejects(f,'source_hash_mismatch');});
function calendarHoliday(f,date){const p=read(f.root,P),filename=path.join(f.root,p.source_files.calendar.path),calendar=JSON.parse(fs.readFileSync(filename,'utf8'));calendar.holidays.push({date,name:'fixture holiday'});fs.writeFileSync(filename,JSON.stringify(calendar));const digest=hash(fs.readFileSync(filename));f.manifest(m=>{m.calendar.sha256=digest;});f.profile(p=>{p.source_files.calendar.sha256=digest;});}
test('verified calendar holiday blocks generation',f=>{calendarHoliday(f,'2026-12-03');const p=f.load();assert.equal(p.status,'verified',p.reason);assert.deepEqual(p.tripsFor('2026-12-03'),[]);assert.equal(p.tripsFor('2026-12-02').length,5);});
test('holiday training data cannot enter weekday reference',f=>{calendarHoliday(f,'2026-11-24');rejects(f,'non_weekday_data');});
test('missing profile remains unavailable with an empty trip method',f=>{fs.unlinkSync(path.join(f.root,DIR,P));const p=f.load();assert.equal(p.status,'not_available');assert.deepEqual(p.tripsFor('2026-12-02'),[]);});
console.log(JSON.stringify({passed:true,checks:checks.length,names:checks,scope:'Read-only real bundle plus isolated temporary mutations; user source DB and GTFS unchanged.'}));
