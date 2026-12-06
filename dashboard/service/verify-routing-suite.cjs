'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {ROOT}=require('./build-db.cjs');
const files=[
 'dashboard/service/verify-routing.cjs',
 'dashboard/service/verify-routing-adversarial.cjs',
 'dashboard/service/verify-routing-regressions.cjs',
 'dashboard/service/verify-nonboarding.cjs',
 'dashboard/service/verify-journey-http.cjs',
 'dashboard/service/verify.cjs',
 'dashboard/service/verify-agent-http.cjs',
 'dashboard/service/verify-supplemental-data.cjs',
 'dashboard/service/verify-journey-evidence.cjs',
 'dashboard/service/verify-comparison-baseline.cjs'
];
const results=files.map(file=>{
 const result=spawnSync(process.execPath,[file],{cwd:ROOT,encoding:'utf8',timeout:300000});
 const row={file,passed:result.status===0,status:result.status,error:result.error?.message||null,stdout:result.stdout||'',stderr:result.stderr||''};
 console.log(JSON.stringify({file,passed:row.passed,status:row.status}));return row;
});
const report={passed:results.every(r=>r.passed),suites:results.length,results};
fs.mkdirSync(path.join(ROOT,'tmp'),{recursive:true});fs.writeFileSync(path.join(ROOT,'tmp/raptor-fix-verification.json'),JSON.stringify(report,null,2));
if(!report.passed)process.exitCode=1;
