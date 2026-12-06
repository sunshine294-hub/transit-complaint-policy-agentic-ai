'use strict';
// Promote only the separately frozen confirmation winner; earlier failed gates remain.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'../../..'),OUT=__dirname;
const read=name=>JSON.parse(fs.readFileSync(path.join(OUT,name),'utf8'));
const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
function verifyFile(file){const absolute=path.resolve(ROOT,file.path),relative=path.relative(ROOT,absolute);assert(!relative.startsWith('..')&&!path.isAbsolute(relative));assert.equal(sha(fs.readFileSync(absolute)),file.sha256,'frozen source changed: '+file.path);}
function metrics(rows){
 const dates=new Map();let oldLog=0,newLog=0;
 for(const r of rows){assert([0,1].includes(r.y));assert(r.selectedProbability>=.025&&r.selectedProbability<=.975);if(!dates.has(r.serviceDate))dates.set(r.serviceDate,{n:0,old:0,new:0});const d=dates.get(r.serviceDate);d.n++;d.old+=(r.oldProbability-r.y)**2;d.new+=(r.selectedProbability-r.y)**2;
  oldLog-=r.y*Math.log(r.oldProbability)+(1-r.y)*Math.log(1-r.oldProbability);newLog-=r.y*Math.log(r.selectedProbability)+(1-r.y)*Math.log(1-r.selectedProbability);
 }
 const oldBrier=[...dates.values()].reduce((s,d)=>s+d.old/d.n,0)/dates.size,newBrier=[...dates.values()].reduce((s,d)=>s+d.new/d.n,0)/dates.size;
 return {dateN:dates.size,dates:[...dates.keys()].sort(),queryN:rows.length,oldBrier,newBrier,relativeImprovement:(oldBrier-newBrier)/oldBrier,oldLogLoss:oldLog/rows.length,newLogLoss:newLog/rows.length,logLossRatio:newLog/oldLog};
}
function snapshot(name){
 const folder=path.join(OUT,'adoption-snapshot');fs.mkdirSync(folder,{recursive:true});const src=path.join(OUT,name),dest=path.join(folder,name),raw=fs.readFileSync(src);
 if(fs.existsSync(dest))assert.equal(sha(fs.readFileSync(dest)),sha(raw));else fs.writeFileSync(dest,raw,{flag:'wx'});
 return {path:path.relative(ROOT,dest).replaceAll('\\','/'),sha256:sha(raw)};
}
function main(){
 const selected=read('phase4-selected-model.json'),report=read('phase4-time-report.json'),cumulative=read('phase4-cumulative-report.json');
 selected.files.forEach(verifyFile);assert.equal(report.modelSha256,sha(fs.readFileSync(path.join(OUT,'phase4-selected-model.json'))));
 assert.equal(report.adoptionGate.passed,true);assert.equal(cumulative.phase4PrimaryGateUnchanged.passed,true);
 const holdout=metrics(report.rows);assert(holdout.relativeImprovement>=.1&&holdout.newBrier<.25&&holdout.logLossRatio<=1.1);
 assert(Math.abs(holdout.oldBrier-report.overall.old.dateMacroBrier)<1e-12);assert(Math.abs(holdout.newBrier-report.overall.selected.dateMacroBrier)<1e-12);
 const primary=selected.evaluatedEndpoints.map(e=>{const m=metrics(report.rows.filter(r=>r.endpoint===e.label));assert(m.newBrier<=m.oldBrier+.02);return {...e,evidenceRole:'primary_confirmation',metrics:m};});
 const supportReport=read('phase2-time-report.json'),supportModel=read('phase2-selected-model.json');assert.equal(supportReport.adoptionGate.passed,false);
 const support=supportModel.evaluatedEndpoints.map(e=>({...e,evidenceRole:'supporting_time_checks',metrics:metrics(supportReport.rows.filter(r=>r.endpoint===e.label))})).filter(e=>e.metrics.newBrier<e.metrics.oldBrier&&e.metrics.logLossRatio<=1.1);
 const snapshots=['phase4-selected-model.json','phase4-time-report.json','phase4-cumulative-report.json','phase2-time-report.json'].map(snapshot);
 const runtimeFiles=selected.files.filter(f=>f.path.endsWith('/phase4-runtime.cjs')||f.path.endsWith('/phase2-candidate-model.cjs'));runtimeFiles.forEach(verifyFile);
 const {CANDIDATES}=require('./phase4-runtime.cjs'),candidate=CANDIDATES.find(c=>c.id===selected.selectedCandidate.id);assert.deepEqual(candidate,selected.selectedCandidate);
 const summary=read('phase3-observations.json'),fourth=read('phase4-observations.json');
 const cumulativeMetrics={dateN:cumulative.dateN,queryN:cumulative.coverage.evaluableQueries,oldBrier:cumulative.overall.old.dateMacroBrier,newBrier:cumulative.overall.selected.dateMacroBrier,relativeImprovement:cumulative.overall.relativeImprovement,role:cumulative.role};
 const accepted={acceptedAt:new Date().toISOString(),status:'accepted_after_temporal_holdout',modelVersion:selected.modelVersion,candidate:candidate.id,estimatorModule:'phase4-runtime.cjs',candidateSourceSha256:runtimeFiles.find(f=>f.path.endsWith('/phase4-runtime.cjs')).sha256,candidateConfigHash:sha(JSON.stringify(candidate)),runtimeFiles,selectionTrainingCutoff:selected.trainingMaxDate,runtimeTrainingCutoff:'2026-12-04',dayTypes:['weekday'],limitToEvaluatedScope:true,evaluatedEndpoints:[...primary,...support],evaluatedQueryGrid:{...selected.queryGrid.clock,budgetsMinutes:selected.queryGrid.budgets,maxWaitMinutes:selected.queryGrid.waitLimits},validation:{adoptionGate:report.adoptionGate,holdout,cumulative:cumulativeMetrics,primaryEndpointCount:primary.length,supportingEndpointCount:support.length,supportingScopePolicy:'Same frozen estimator; prior endpoint must have lower Brier and logLoss<=1.10*old. Supporting checks do not retroactively pass their original gate.',previousStages:[{phase:1,gate:read('time-holdout-report.json').adoptionGate},{phase:2,gate:supportReport.adoptionGate},{phase:3,gate:read('phase3-time-report.json').adoptionGate}],limitations:report.limitations,immutableReports:snapshots},observationSummary:{trainingPairs:read('training_observations.json').rows.length,firstTestPairs:read('observations.json').rows.filter(r=>r.serviceDate>selected.trainingMaxDate).length,secondTestPairs:read('phase2-observations.json').rows.length,thirdTestPairs:summary.rows.length,fourthTestPairs:fourth.rows.length},refit:{estimatorParameterRefit:false,historyUpdatedThrough:'2026-12-04',evaluationFitThrough:selected.trainingMaxDate,description:'Frozen alpha/clip are unchanged. Live inputs use available earlier observations through the fixed history cutoff; the confirmation used only the frozen pre-test history.'}};
 const file=path.join(OUT,'accepted-model.json');if(fs.existsSync(file)){const old=read('accepted-model.json');assert.equal(old.modelVersion,accepted.modelVersion);assert.equal(old.candidateSourceSha256,accepted.candidateSourceSha256);}else fs.writeFileSync(file,JSON.stringify(accepted,null,2),{flag:'wx'});
 console.log(JSON.stringify({status:'ACCEPTED',modelVersion:accepted.modelVersion,holdout,cumulative:cumulativeMetrics,primaryEndpoints:primary.length,supportingEndpoints:support.length}));return accepted;
}
if(require.main===module)main();module.exports={main,metrics};
