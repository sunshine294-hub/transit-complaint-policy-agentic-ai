'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {withImmediateWrite}=require('./build-db.cjs');
const tmpRoot=path.resolve(__dirname,'../../tmp');fs.mkdirSync(tmpRoot,{recursive:true});
const folder=fs.mkdtempSync(path.join(tmpRoot,'limits_db_lock_'));
const a=new DatabaseSync(path.join(folder,'fixture.sqlite')),b=new DatabaseSync(path.join(folder,'fixture.sqlite'));
try{
 a.exec('PRAGMA journal_mode=WAL; CREATE TABLE sample(id INTEGER PRIMARY KEY,n INTEGER); INSERT INTO sample VALUES(1,0);');
 b.exec('PRAGMA busy_timeout=0');
 withImmediateWrite(a,()=>{
  assert.equal(a.prepare('SELECT n FROM sample').get().n,0);
  // A second collector cannot commit between our read and write.
  assert.throws(()=>b.exec('UPDATE sample SET n=99 WHERE id=1'),/locked|busy/i);
  a.exec('UPDATE sample SET n=1 WHERE id=1');
 });
 b.exec('UPDATE sample SET n=2 WHERE id=1');
 assert.equal(a.prepare('SELECT n FROM sample').get().n,2);
 assert.throws(()=>withImmediateWrite(a,()=>{a.exec('UPDATE sample SET n=3 WHERE id=1');throw Error('abort fixture');}),/abort fixture/);
 assert.equal(a.prepare('SELECT n FROM sample').get().n,2);
 a.exec('BEGIN IMMEDIATE');withImmediateWrite(a,()=>a.exec('UPDATE sample SET n=4 WHERE id=1'));assert.equal(a.isTransaction,true);a.exec('ROLLBACK');
 assert.equal(a.prepare('SELECT n FROM sample').get().n,2);
 console.log('PASS: competing writer blocked, resumed after commit, rollback and caller transaction retained (4 checks)');
}finally{
 a.close();b.close();
 const resolved=path.resolve(folder);if(!resolved.startsWith(tmpRoot+path.sep))throw Error('Unsafe fixture cleanup path');
 fs.rmSync(resolved,{recursive:true});
}
