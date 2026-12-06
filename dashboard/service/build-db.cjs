'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const ROOT = path.resolve(__dirname, '../..');
const DB_PATH = path.join(__dirname, 'transit.sqlite');
const ACCESS_SOURCE='data/followup/service/manse_all_routes_20261125/route_station_sequences.csv';
const MOBILE_SOURCE='data/followup/service/manse_route_registry_20261125/manse_route_stations.csv';
function csv(text) {
  const rows=[]; let row=[], cell='', quote=false;
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++) {const c=text[i]; if(c==='"'){if(quote&&text[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(!quote&&c===','){row.push(cell);cell='';}else if(!quote&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=c;}
  if(cell||row.length){row.push(cell);rows.push(row);} const header=rows.shift()||[]; return rows.map(r=>Object.fromEntries(header.map((h,i)=>[h,r[i]??''])));
}
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
function loadStopAccessRules(root=ROOT) {
 const sources=[ACCESS_SOURCE,MOBILE_SOURCE].map(rel=>{const contents=fs.readFileSync(path.join(root,rel),'utf8');return {rel,contents,sha256:hash(contents)};});
 const rules=new Map();
 for(const source of sources)for(const row of csv(source.contents)){
  const original=source.rel===ACCESS_SOURCE, name=original?row.station_name:row.stationName;
  if(!/(미정차|미운행)/.test(name||'')&&(original?row.stop_label_excluded!=='1':row.explicit_nonboarding_label!=='1'))continue;
  const route_id=row.route_id,stop_id=original?row.station_id:row.stationId,stop_sequence=Number(original?row.stop_sequence:row.stationSeq);
  if(!route_id||!stop_id||!Number.isInteger(stop_sequence))continue;
  const key=[route_id,stop_sequence,stop_id].join('|');
  // Prefer the original workbook-derived label when both sources restrict a stop.
  if(!rules.has(key))rules.set(key,{route_id,stop_sequence,stop_id,boardable:0,alightable:0,reason:'explicit_non_service_stop',source_id:source.rel,source_name:name});
 }
 return {rules,sources:sources.map(({rel,sha256})=>({path:rel,sha256})),version:hash(JSON.stringify(sources.map(s=>({path:s.rel,sha256:s.sha256}))))};
}
function applyStopAccessRules(db,{root=ROOT}={}) {
 // Fixtures and unrelated DBs retain their own access semantics. Only rows from
 // this project's imported network are reconciled with the dated source files.
 const imported=[MOBILE_SOURCE,'dashboard/h404-data.js',ACCESS_SOURCE];
 const rows=db.prepare('SELECT route_id,stop_sequence,stop_id FROM route_stops WHERE source_id IN (?,?,?)').all(...imported);
 if(!rows.length)return {applied:0,skipped:true};
 const loaded=loadStopAccessRules(root),now=new Date().toISOString();
 const insert=db.prepare('INSERT OR REPLACE INTO route_stop_access(route_id,stop_sequence,stop_id,boardable,alightable,reason,source_id,source_name) VALUES(?,?,?,?,?,?,?,?)');
 const update=db.prepare('UPDATE route_stops SET boardable=0 WHERE route_id=? AND stop_sequence=? AND stop_id=?');
 let applied=0;
 for(const row of rows){const rule=loaded.rules.get([row.route_id,row.stop_sequence,row.stop_id].join('|'));if(!rule)continue;insert.run(rule.route_id,rule.stop_sequence,rule.stop_id,rule.boardable,rule.alightable,rule.reason,rule.source_id,rule.source_name);update.run(rule.route_id,rule.stop_sequence,rule.stop_id);applied++;}
 const previousRules=db.prepare("SELECT value FROM metadata WHERE key='stop_access_rules_version'").get()?.value;
 const previousVersion=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value;
 if(previousRules!==loaded.version&&previousVersion)db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run('version',hash(JSON.stringify({previousVersion,stopAccessRulesVersion:loaded.version})));
 const meta=db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)');
 meta.run('stop_access_rules_version',loaded.version);meta.run('stop_access_migration','explicit-stop-access-v1');meta.run('stop_access_rule_count',String(applied));
 if(previousRules!==loaded.version)meta.run('stop_access_migrated_at',now);
 for(const source of loaded.sources)db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?,?)').run(source.path,source.path,source.sha256,'stop_access_reference','2026-11-25',now);
 return {applied,version:loaded.version,sources:loaded.sources};
}
function serviceSeconds(date, value){if(!value)return null; const n=Date.parse(value.replace(' ','T')+'+09:00')-Date.parse(date+'T00:00:00+09:00');return Number.isFinite(n)?n/1000:null;}
// Reserve the writer before reading rows that will be updated. A deferred
// savepoint can otherwise become SQLITE_BUSY_SNAPSHOT when the live collector
// commits between that read and the first write.
function withImmediateWrite(db,work){
 const owned=!db.isTransaction;
 if(owned)db.exec('BEGIN IMMEDIATE');
 try{const result=work();if(owned)db.exec('COMMIT');return result;}
 catch(error){if(owned&&db.isTransaction)db.exec('ROLLBACK');throw error;}
}
function initialize(db){db.exec('PRAGMA busy_timeout=30000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-131072; PRAGMA foreign_keys=ON;'); db.exec(
  'CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,path TEXT,sha256 TEXT,kind TEXT,valid_from TEXT,imported_at TEXT);'+
  'CREATE TABLE IF NOT EXISTS routes(route_id TEXT PRIMARY KEY,name TEXT,admin TEXT,source_id TEXT);'+
  'CREATE TABLE IF NOT EXISTS stops(stop_id TEXT PRIMARY KEY,name TEXT,lon REAL,lat REAL);'+
  'CREATE TABLE IF NOT EXISTS route_stops(route_id TEXT,stop_sequence INTEGER,stop_id TEXT,direction TEXT,boardable INTEGER,source_id TEXT,PRIMARY KEY(route_id,stop_sequence),FOREIGN KEY(route_id) REFERENCES routes(route_id),FOREIGN KEY(stop_id) REFERENCES stops(stop_id));'+
  'CREATE TABLE IF NOT EXISTS route_stop_access(route_id TEXT,stop_sequence INTEGER,stop_id TEXT,boardable INTEGER,alightable INTEGER,reason TEXT,source_id TEXT,source_name TEXT,PRIMARY KEY(route_id,stop_sequence,stop_id));'+
  'CREATE TABLE IF NOT EXISTS scheduled_departures(route_id TEXT,stop_sequence INTEGER,stop_id TEXT,service_type TEXT,departure_seconds INTEGER,valid_from TEXT,source_id TEXT,PRIMARY KEY(route_id,stop_id,service_type,departure_seconds,valid_from));'+
  'CREATE TABLE IF NOT EXISTS observations(event_id TEXT PRIMARY KEY,service_date TEXT,route_id TEXT,stop_id TEXT,stop_sequence INTEGER,vehicle_id TEXT,route_sequence TEXT,run_sequence TEXT,arrival_time TEXT,departure_time TEXT,arrival_seconds REAL,departure_seconds REAL,source_id TEXT);'+
  'CREATE INDEX IF NOT EXISTS observations_lookup ON observations(route_id,service_date,stop_sequence);'+
  'DROP INDEX IF EXISTS observations_service_runs;'+
  'CREATE INDEX IF NOT EXISTS observations_service_runs_cover ON observations(service_date,route_id,vehicle_id,route_sequence,stop_sequence,stop_id,arrival_seconds,departure_seconds,source_id);'+
  'CREATE TABLE IF NOT EXISTS observation_coverage(service_date TEXT,route_id TEXT,stop_id TEXT,stop_sequence INTEGER,status TEXT,event_count INTEGER,collected_at TEXT,source_id TEXT,PRIMARY KEY(service_date,route_id,stop_id,stop_sequence));'+
  'CREATE TABLE IF NOT EXISTS demand_aggregates(id TEXT PRIMARY KEY,route_id TEXT,source_route_id TEXT,stop_id TEXT,stop_sequence INTEGER,period TEXT,day_type TEXT,hour INTEGER,metric TEXT,value REAL,unit TEXT,status TEXT,source_id TEXT,raw_json TEXT);'+
  'CREATE TABLE IF NOT EXISTS scenario_runs(id INTEGER PRIMARY KEY,created_at TEXT,kind TEXT,simulated INTEGER,inputs_json TEXT,result_json TEXT,dataset_version TEXT);'+
  'CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY,created_at TEXT,simulated INTEGER,items_json TEXT,dataset_version TEXT);'+
  'CREATE TABLE IF NOT EXISTS live_snapshots(id INTEGER PRIMARY KEY,station_id TEXT,route_id TEXT,stop_sequence INTEGER,requested_at TEXT,collected_at TEXT,generated_at TEXT,expires_at TEXT,status TEXT,error_code TEXT,items_json TEXT);'+
  'CREATE INDEX IF NOT EXISTS live_lookup ON live_snapshots(station_id,route_id,stop_sequence,id DESC);'
);withImmediateWrite(db,()=>{if(!db.prepare('PRAGMA table_info(reviews)').all().some(c=>c.name==='settings_json'))db.exec('ALTER TABLE reviews ADD COLUMN settings_json TEXT');db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run('schema_version','3');db.exec('SAVEPOINT initialize_stop_access');try{applyStopAccessRules(db);db.exec('RELEASE initialize_stop_access');}catch(error){db.exec('ROLLBACK TO initialize_stop_access;RELEASE initialize_stop_access');throw error;}require('./supplemental-data.cjs').importSupplementalData(db);});}
function importDemand(db, data) {
 const insert=db.prepare('INSERT OR REPLACE INTO demand_aggregates VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
 const routeId=data.route.id,sourceId='dashboard/h404-data.js';
 if(data.ridership)for(const day of data.ridership.dates)for(let seq=0;seq<data.route.stops.length;seq++)for(let h=0;h<data.ridership.hours.length;h++){
  const stop=data.route.stops[seq],value=day.values[seq]?.[h],hour=data.ridership.hours[h],raw={sourceUrl:data.ridership.sourceUrl,sourceFile:data.ridership.sourceFile,providerRouteId:data.ridership.routeId,sourceDate:day.date,sourceStopSequence:seq+1,displayValue:value??null,formula:'원자료 조회 표기값; 개별 편 재차인원 복원 불가'};
  const identity=[routeId,day.date,stop.sequence,hour,'onboard_display'];insert.run(hash(JSON.stringify(identity)),routeId,data.ridership.routeId,stop.id,stop.sequence,day.date,day.dayType,hour,'onboard_display',Number.isFinite(value)?value:null,'명',Number.isFinite(value)?'published_value':'missing',sourceId,JSON.stringify(raw));
 }
 if(data.boardings)for(const day of data.boardings.days)for(let h=0;h<data.boardings.hours.length;h++)for(const metric of ['boardings','alightings']){
  const value=day.values[h]?.[metric],hour=data.boardings.hours[h],raw={sourceUrl:data.boardings.sourceUrl,sourceFile:data.boardings.sourceFile,representativeDay:day.representativeDay,sourceDay:day.sourceDay,scope:'노선 전체 시간대 집계; 정류장 배분하지 않음'};
  insert.run(hash(JSON.stringify([routeId,data.boardings.month,day.dayType,hour,metric])),routeId,null,null,null,data.boardings.month,day.dayType,hour,metric,Number.isFinite(value)?value:null,'명',Number.isFinite(value)?'published_value':'missing',sourceId,JSON.stringify(raw));
 }
 db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run('demand_imported_at',new Date().toISOString());
 return db.prepare('SELECT count(*) n FROM demand_aggregates').get().n;
}

function build(dbPath=DB_PATH) {
 const db=new DatabaseSync(dbPath);initialize(db);const now=new Date().toISOString(), inputs=[];
 function source(rel,kind,valid=''){const buf=fs.readFileSync(path.join(ROOT,rel));const id=rel;inputs.push({path:rel,sha256:hash(buf)});db.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?,?)').run(id,rel,hash(buf),kind,valid,now);return {id,rows:rel.endsWith('.csv')?csv(buf.toString('utf8')):buf.toString('utf8')};}
 db.exec('BEGIN IMMEDIATE');try{
  db.exec("DELETE FROM demand_aggregates;DELETE FROM scheduled_departures;DELETE FROM observations;DELETE FROM observation_coverage;DELETE FROM route_stop_access;DELETE FROM route_stops;DELETE FROM stops;DELETE FROM routes;DELETE FROM sources;DELETE FROM metadata WHERE key LIKE 'supplemental_observations_%';");
  const registry='data/followup/service/manse_route_registry_20261125/';
  let src=source(registry+'manse_route_coverage.csv','reference','2026-11-25'); const route=db.prepare('INSERT OR IGNORE INTO routes VALUES(?,?,?,?)');for(const r of src.rows)route.run(r.route_id,r.route_name,r.route_admin_name,src.id);
  src=source(registry+'manse_route_stations.csv','reference','2026-11-25');const stop=db.prepare('INSERT OR IGNORE INTO stops VALUES(?,?,?,?)'), rs=db.prepare('INSERT OR IGNORE INTO route_stops VALUES(?,?,?,?,?,?)');for(const r of src.rows){route.run(r.route_id,r.route_id,r.adminName,src.id);stop.run(r.stationId,r.stationName,Number(r.x)||null,Number(r.y)||null);rs.run(r.route_id,Number(r.stationSeq),r.stationId,Number(r.stationSeq)<=Number(r.turnSeq)?'up':'down',r.explicit_nonboarding_label==='1'?0:1,src.id);}
  // Include the complete H404 route, including stops outside the district.
  src=source('dashboard/h404-data.js','reference');const ctx={};vm.runInNewContext(src.rows,ctx);importDemand(db,ctx.H404_DATA);for(const r of ctx.H404_DATA.route.stops){stop.run(r.id,r.name,r.lon,r.lat);rs.run('233000378',r.sequence,r.id,r.direction,r.boardable?1:0,src.id);}
  source(ACCESS_SOURCE,'stop_access_reference','2026-11-25');applyStopAccessRules(db);
  src=source('data/followup/service/manse_public_schedules_20261125/h404_published_terminal_departures_20261101.csv','published','2026-11-01');const sched=db.prepare('INSERT OR IGNORE INTO scheduled_departures VALUES(?,?,?,?,?,?,?)');for(const r of src.rows){const seq=db.prepare('SELECT stop_sequence FROM route_stops WHERE route_id=? AND stop_id=? ORDER BY stop_sequence LIMIT 1').get(r.route_id,r.terminal_stop_id)?.stop_sequence??null;const [h,m]=r.departure_time.split(':').map(Number);for(const day of ['weekday','saturday','sunday','holiday'])if(r[day]==='1')sched.run(r.route_id,seq,r.terminal_stop_id,day,h*3600+m*60,r.valid_from,src.id);}
  const obs=db.prepare('INSERT OR IGNORE INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const base='data/followup/service/manse_all_routes_20261125/';
  // Every validated full-district day (district + mobile_delta pair, each with its coverage file).
  const label=f=>f.replace(/^gbis_(district|mobile_delta)_/,'').replace(/\.csv$/,''),files=fs.readdirSync(path.join(ROOT,base));
  const complete=f=>/^gbis_(district|mobile_delta)_[\d-]+(_to_[\d-]+)?\.csv$/.test(f)&&files.includes(f.replace('.csv','_coverage.csv'));
  const periods=[...new Set(files.filter(complete).map(label))].filter(p=>files.includes('gbis_district_'+p+'.csv')&&files.includes('gbis_mobile_delta_'+p+'.csv')).sort();
  const district=periods.flatMap(p=>['gbis_district_'+p+'.csv','gbis_mobile_delta_'+p+'.csv']);
  const obsfiles=[...district,'data/transit/schedules/gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.csv'];
  for(const file of obsfiles){src=source(file.startsWith('data/')?file:base+file,'observed');for(const r of src.rows){const date=r.service_date||r.requested_service_date, arrival=r.arrivalDate||'', departure=r.depatureDate||'';const identity=[date,r.routeId,r.stationId,r.staOrder,r.vehId,r.routeSeq,r.runSeq,arrival,departure];obs.run(hash(JSON.stringify(identity)),date,r.routeId,r.stationId,Number(r.staOrder),r.vehId,r.routeSeq,r.runSeq,arrival||null,departure||null,serviceSeconds(date,arrival),serviceSeconds(date,departure),src.id);}}
  const cov=db.prepare('INSERT OR REPLACE INTO observation_coverage VALUES(?,?,?,?,?,?,?,?)');for(const file of district){src=source(base+file.replace('.csv','_coverage.csv'),'query_status');for(const r of src.rows)cov.run(r.service_date,r.route_id,r.station_id,Number(r.stop_sequence),r.status,Number(r.event_count)||0,r.fetched_at_kst||r.query_time_kst||null,src.id);}
  const baseVersion=hash(JSON.stringify(inputs));db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run('version',baseVersion);require('./supplemental-data.cjs').importSupplementalData(db,{force:true});const version=db.prepare("SELECT value FROM metadata WHERE key='version'").get().value;db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run('built_at',now);db.exec('COMMIT');const counts=Object.fromEntries(['routes','stops','route_stops','scheduled_departures','observations','observation_coverage','demand_aggregates'].map(t=>[t,db.prepare('SELECT count(*) n FROM '+t).get().n]));db.close();return {version,built_at:now,counts,inputs};
 }catch(e){db.exec('ROLLBACK');db.close();throw e;}
}
module.exports={build,initialize,withImmediateWrite,importDemand,csv,serviceSeconds,ROOT,DB_PATH,ACCESS_SOURCE,MOBILE_SOURCE,loadStopAccessRules,applyStopAccessRules};
if(require.main===module)console.log(JSON.stringify(build(),null,2));
