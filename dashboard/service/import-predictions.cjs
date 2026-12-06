'use strict';
// Imports NDJSON files written by collect-predictions.cjs --out into prediction_log (duplicates ignored).
// usage: node import-predictions.cjs <dir-or-file> [...]
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');const gbis=require('./gbis-live.cjs');
const db=new DatabaseSync(require('./build-db.cjs').DB_PATH);db.exec('PRAGMA busy_timeout=5000');gbis.ensureLog(db);
const files=process.argv.slice(2).flatMap(p=>fs.statSync(p).isDirectory()?fs.readdirSync(p).filter(f=>/^predictions-\d+\.ndjson$/.test(f)).sort().map(f=>path.join(p,f)):[p]);
if(!files.length){console.log('usage: node import-predictions.cjs <dir-or-file>');process.exit(1);}
let total=0,added=0;
for(const f of files){
  const rows=fs.readFileSync(f,'utf8').split('\n').filter(Boolean).flatMap(l=>{try{const r=JSON.parse(l);return Array.isArray(r)&&r.length===8?[r]:[];}catch{return [];}});
  const n=gbis.insertRows(db,rows);total+=rows.length;added+=n;console.log(path.basename(f),rows.length,'rows,',n,'new');
}
console.log('total',total,'new',added);
