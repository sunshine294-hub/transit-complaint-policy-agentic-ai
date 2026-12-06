'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {predictModel}=require('./phase3-runtime.cjs');
const model=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-model.json'),'utf8')),input=JSON.parse(fs.readFileSync(path.join(__dirname,'phase3-parity-inputs.json'),'utf8'));
let maxAbsoluteError=0;for(const row of input.rows){const actual=predictModel(row.x,model);maxAbsoluteError=Math.max(maxAbsoluteError,Math.abs(actual-row.expected));}
assert(input.rows.length>=1000);assert(maxAbsoluteError<=1e-8);
const report={checkedAt:new Date().toISOString(),status:'PASS',checkedRows:input.rows.length,maxAbsoluteError,tolerance:1e-8,treeCount:model.trees.length,selectedCandidate:model.selectedCandidate.id,leafLearningRateAlreadyIncluded:true};
const file=path.join(__dirname,'phase3-parity.json');if(fs.existsSync(file)){const prior=JSON.parse(fs.readFileSync(file,'utf8'));for(const key of ['checkedRows','maxAbsoluteError','treeCount','selectedCandidate'])assert.equal(prior[key],report[key]);console.log(JSON.stringify({...prior,reverified:true}));}else{fs.writeFileSync(file,JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
