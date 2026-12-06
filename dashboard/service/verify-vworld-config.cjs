'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {loadVworldConfig}=require('./vworld-config.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'manse-vworld-test-'));
const write=value=>fs.writeFileSync(path.join(dir,'.env'),value);
try{
 assert.deepEqual(loadVworldConfig({root:dir,env:{}}),{configured:false,apiKey:null});
 write('VWORLD_API_KEY="TEST-BROWSER-KEY-ONE"\nPRIVATE_OTHER_KEY=NEVER_EXPOSE_OTHER\n');
 assert.deepEqual(loadVworldConfig({root:dir,env:{}}),{configured:true,apiKey:'TEST-BROWSER-KEY-ONE'});
 write("\uFEFFexport VWORLD_API_KEY = 'TEST-BROWSER-KEY-TWO' # browser domain key\n");
 assert.equal(loadVworldConfig({root:dir,env:{}}).apiKey,'TEST-BROWSER-KEY-TWO','Must hot-read env changes');
 assert.equal(loadVworldConfig({root:dir,env:{VWORLD_API_KEY:'TEST-ENV-OVERRIDE'}}).apiKey,'TEST-ENV-OVERRIDE');
 write('VWORLD_API_KEY=TEST-BROWSER-KEY-THREE # allowed trailing comment\n');assert.equal(loadVworldConfig({root:dir,env:{}}).apiKey,'TEST-BROWSER-KEY-THREE');
 write('VWORLD_API_KEY="unterminated\n');assert.equal(loadVworldConfig({root:dir,env:{}}).configured,false);
 write('VWORLD_API_KEY=<script>invalid</script>\n');assert.equal(loadVworldConfig({root:dir,env:{}}).configured,false);
 console.log('PASS: VWorld key config absent/quoted/BOM/export/comments/hot-read/env precedence/invalid format; no unrelated credentials.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
