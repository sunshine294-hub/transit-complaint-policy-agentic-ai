'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const current=require('./phase4-runtime.cjs'),original=require('./phase2-candidate-model.cjs');
const dates=['2026-11-02','2026-11-03','2026-11-04','2026-11-05'];
test('confirmation runtime has exactly one unchanged phase2 estimator',()=>{
 assert.equal(current.CANDIDATES.length,1);assert.deepEqual(current.CANDIDATES[0],{id:'beta_0.1_clip_0.025',kind:'beta',alpha:.1,clip:.025});
 for(let successes=0;successes<=dates.length;successes++){const rows=dates.map((serviceDate,i)=>({serviceDate,verdict:i<successes?'success':'failure'})),args={rows,queryDate:'2026-11-06'};assert.deepEqual(current.estimate(args),original.estimate(args,current.CANDIDATES[0]));}
});
test('confirmation refuses alternative candidates or changed hyperparameters',()=>{
 const args={rows:dates.map(serviceDate=>({serviceDate,verdict:'success'})),queryDate:'2026-11-06'};
 assert.throws(()=>current.estimate(args,{...current.CANDIDATES[0],alpha:.2}));assert.throws(()=>current.estimate(args,{...current.CANDIDATES[0],clip:.01}));
});
test('confirmation preserves minimum history and causal date exclusion',()=>{
 const rows=dates.map(serviceDate=>({serviceDate,verdict:'success'}));assert.equal(current.estimate({rows:rows.slice(0,2),queryDate:'2026-11-06'}).probability,null);
 assert.equal(current.estimate({rows:[...rows,{serviceDate:'2026-11-06',verdict:'failure'}],queryDate:'2026-11-06'}).probability,current.estimate({rows,queryDate:'2026-11-06'}).probability);
});
test('all original frozen runtime and protocol sources still match phase4 artifact hashes',()=>{
 const root=path.resolve(__dirname,'../../..'),artifact=JSON.parse(fs.readFileSync(path.join(__dirname,'phase4-selected-model.json'),'utf8'));
 for(const f of artifact.files)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f.path))).digest('hex'),f.sha256);
});
