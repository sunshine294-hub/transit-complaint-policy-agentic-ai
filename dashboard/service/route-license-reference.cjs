'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {csv}=require('./build-db.cjs');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const numeric=value=>value==null||String(value).trim()===''?null:Number(value);
const definitions={'화성시 시내버스노선현황':['hs_city_routes_20260201.source.csv','15041828'],'화성시 마을버스노선현황':['hs_village_routes_20260201.source.csv','15052048'],'수원시 시내버스노선현황':['suwon_city_routes_20260915.source.csv','15040660'],'안산시 시내버스노선 정보(운행대수)':['ansan_city_routes_20260205.source.csv','3035822']};
const norm=value=>String(value||'').replace(/[\s.·()（）\-]/g,'');
const company=value=>String(value||'').replace(/^화성-|\(주\)|㈜|\s/g,'');
const routeName=value=>String(value||'').replace(/\s/g,'').replace('번(','(').replace(/번+$/,'');
function decode(bytes){try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('euc-kr',{fatal:true}).decode(bytes);}}
function validateSemantics(row,record,catalog,rawSources){
 const check=valid=>{if(!valid)throw Error('reference_semantic_mismatch');},label=row['인가자료'],id=String(row.route_id),gb=catalog.get(id)||{};
 let matchStatus='missing',kind=null,labelText='미확보';
 if(label){
  const definition=definitions[label];check(!!definition);const proof=rawSources.get(definition[0]);check(!!proof);
  const suwon=label.startsWith('수원'),ansan=label.startsWith('안산');kind=ansan?'reported_operating_count':'licensed_count';labelText=ansan?'공개 운행대수':'인가대수';
  const a=norm(row['인가기점']),b=norm(row['인가종점']),x=norm(gb.startStationName),y=norm(gb.endStationName),both=!!(x&&y&&((a===x&&b===y)||(a===y&&b===x))),sameCompany=!!gb.companyName&&company(gb.companyName)===company(row['인가업체']);
  matchStatus=suwon?'exact_id':both&&sameCompany?'exact_route_company_endpoints':both?'candidate_company_mismatch':sameCompany&&[x,y].some(endpoint=>endpoint===a||endpoint===b)?'candidate_partial_endpoint':sameCompany?'candidate_endpoint_mismatch':'candidate_unconfirmed';
  const original=proof.rows[record.rawCsvRow-2];check(Number.isInteger(record.rawCsvRow)&&!!original);
  check((original['운행업체']||original['업체명'])===row['인가업체']&&(suwon?original['기점정류소']:original['기점'])===row['인가기점']&&(suwon?original['종점정류소']:original['종점'])===row['인가종점']&&numeric(original[ansan?'운행대수':'인가대수'])===record.count);
  if(suwon)check(String(original['노선아이디'])===id&&numeric(original['등록대수'])===record.registeredCount);else check(routeName(original['노선번호'])===routeName(row['노선']==='22-3(화성의과대)'?'22-3(신경대)':row['노선']));
  check(record.sourcePath===proof.path&&record.sourceSha256===proof.sha256&&record.sourceUrl==='https://www.data.go.kr/data/'+definition[1]+'/fileData.do');
 }else check(record.sourcePath===null&&record.sourceSha256===null&&record.sourceUrl===null);
 const strong=['exact_id','exact_route_company_endpoints'].includes(matchStatus),grade=label?(kind==='licensed_count'?'A':'B'):numeric(row['관측평일일수'])>0?'C':'D',finalKind={A:'licensed_count',B:'reported_operating_count',C:'observed_weekday_median',D:'missing'}[grade];
 check(record.countKind===kind&&record.countLabel===labelText&&record.sourceTitle===(label||null)&&record.sourceDate===(row['인가자료기준일']||null)&&record.matchMethod===(row['매칭방법']||null));
 check(record.matchStatus===matchStatus&&record.matchVerified===strong&&record.reportedZeroUnexplained===(!!label&&record.count===0)&&record.evidenceGrade===grade&&record.finalCountKind===finalKind);
 check(record.finalCount===(grade==='A'||grade==='B'?record.count:grade==='C'?numeric(row['관측평일중앙']):null)&&record.periodUniqueVehicles===numeric(row['기간고유차량'])&&record.sharedRoutes===row['차량공유노선']);
 check(Array.isArray(record.warnings));if(label&&!strong)check(record.warnings.some(w=>typeof w==='string'&&w.includes('후보')));if(record.reportedZeroUnexplained)check(record.warnings.some(w=>typeof w==='string'&&w.includes('미운행')));
}
function createRouteLicenseReference({db,root,profilePath=path.join(root,'data/transit/route_license_20261202/verified_profile.json')}={}){
 db.exec('CREATE TABLE IF NOT EXISTS route_license_references(route_id TEXT PRIMARY KEY,reference_json TEXT NOT NULL,source_sha256 TEXT NOT NULL,imported_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS route_license_imports(source_sha256 TEXT PRIMARY KEY,imported_at TEXT NOT NULL,profile_sha256 TEXT NOT NULL,catalog_json TEXT NOT NULL)');
 let status={status:'unavailable',reason:'reference_not_checked'},activeHash=null,expectedRecords=new Map();
 function local(relative){const target=path.resolve(root,relative);if(target!==path.resolve(root)&&!target.startsWith(path.resolve(root)+path.sep))throw Error('source_outside_workspace');return target;}
 function refresh(){
  try{
   const bytes=fs.readFileSync(profilePath),profile=JSON.parse(bytes),profileHash=hash(bytes);
   const version=db.prepare("SELECT value FROM metadata WHERE key='version'").get()?.value;
   if(profile.verified!==true||profile.kind!=='dated_route_vehicle_reference'||profile.dataVersion!==version)throw Error('unverified_or_stale_profile');
   const sourceBytes=fs.readFileSync(local(profile.sourcePath));if(hash(sourceBytes)!==profile.sourceSha256)throw Error('summary_hash_mismatch');
   const catalogBytes=fs.readFileSync(local(profile.routeCatalogPath));if(hash(catalogBytes)!==profile.routeCatalogSha256)throw Error('route_catalog_hash_mismatch');
   const catalog=new Map(csv(decode(catalogBytes)).map(row=>[String(row.routeId),row]));
   if(!Array.isArray(profile.rawSources)||profile.rawSources.length!==4||profile.rawSources.some(s=>s.verified!==true||hash(fs.readFileSync(local(s.path)))!==s.sha256))throw Error('raw_source_hash_mismatch');
   const rawSources=new Map(profile.rawSources.map(source=>[path.basename(source.path),{...source,rows:csv(decode(fs.readFileSync(local(source.path))))}]));
   const rows=csv(sourceBytes.toString('utf8')),ids=new Set();
   if(rows.length!==profile.sourceRows||Object.keys(profile.routes||{}).length!==rows.length)throw Error('reference_row_count_mismatch');
   for(const row of rows){const id=String(row.route_id),record=profile.routes[id];if(ids.has(id)||!record||record.routeId!==id||record.routeName!==row['노선']||record.referenceOnly!==true||record.allocationKnown!==false||record.count!==numeric(row['인가대수'])||record.finalCount!==numeric(row['대수_최종'])||record.evidenceGrade!==row['근거등급']?.slice(0,1)||record.evidenceLabel!==row['근거등급'])throw Error('reference_value_mismatch');validateSemantics(row,record,catalog,rawSources);ids.add(id);}
   const prepared=Object.entries(profile.routes).map(([id,value])=>[id,{...value,catalogCoverage:profile.catalogCoverage,sourceCsvPath:profile.sourcePath,sourceCsvSha256:profile.sourceSha256,referenceValidation:'raw_bytes_and_summary_reconciled'}]);
   const receipt=db.prepare('SELECT profile_sha256 FROM route_license_imports WHERE source_sha256=?').get(profile.sourceSha256);
   if(receipt?.profile_sha256!==profileHash){
    const now=new Date().toISOString(),insert=db.prepare('INSERT INTO route_license_references(route_id,reference_json,source_sha256,imported_at) VALUES(?,?,?,?) ON CONFLICT(route_id) DO UPDATE SET reference_json=excluded.reference_json,source_sha256=excluded.source_sha256,imported_at=excluded.imported_at');
    db.exec('BEGIN');try{for(const [id,record]of prepared)insert.run(id,JSON.stringify(record),profile.sourceSha256,now);db.prepare('INSERT INTO route_license_imports VALUES(?,?,?,?) ON CONFLICT(source_sha256) DO UPDATE SET imported_at=excluded.imported_at,profile_sha256=excluded.profile_sha256,catalog_json=excluded.catalog_json').run(profile.sourceSha256,now,profileHash,JSON.stringify(profile.catalogCoverage));db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
   }
   expectedRecords=new Map(prepared);activeHash=profile.sourceSha256;status={status:'verified',sourceSha256:activeHash,profileSha256:profileHash,catalogCoverage:profile.catalogCoverage};
  }catch(error){activeHash=null;expectedRecords.clear();status={status:'unavailable',reason:error.code==='ENOENT'?'reference_file_missing':error.message};}
  return status;
 }
 function get(id){refresh();if(!activeHash)return null;const key=String(id),row=db.prepare('SELECT reference_json FROM route_license_references WHERE route_id=? AND source_sha256=?').get(key,activeHash);if(!row)return null;try{const record=JSON.parse(row.reference_json);if(canonical(record)!==canonical(expectedRecords.get(key)))throw Error('stored_reference_mismatch');return record;}catch{status={status:'unavailable',reason:'stored_reference_mismatch',routeId:key};return null;}}
 refresh();return {get,refresh,get status(){return {...status}}};
}
module.exports={createRouteLicenseReference};
