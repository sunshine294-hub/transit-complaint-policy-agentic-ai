'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {DatabaseSync,backup}=require('node:sqlite');
const {createAgent}=require('./agent/index.cjs');
const {getPath,verifyResult}=require('./agent/contracts.cjs');
const ROOT=path.resolve(__dirname,'../..'),suite=require('./agent/evaluation/cases.json');
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'h404-agent-eval-')),dbPath=path.join(temp,'eval.sqlite');
 const src=new DatabaseSync(path.join(__dirname,'transit.sqlite'),{readOnly:true});await backup(src,dbPath);src.close();const db=new DatabaseSync(dbPath);
 const agents={agency:createAgent({db,root:ROOT,mode:'agency',config:{apiKey:''}}),resident:createAgent({db,root:ROOT,mode:'resident',config:{apiKey:''}})};
 const ctx={};vm.runInNewContext(fs.readFileSync(path.join(ROOT,'dashboard/h404-data.js'),'utf8'),ctx);const mobility=require('../mobility.js'),sim=require('../../vulnerability_map/town3d/scenario-model.js');
 const rows=[];let totalMetrics=0;
 try{for(const c of suite.cases){const start=performance.now();let response,error;try{response=await agents[c.mode||'agency'].handle(c.request);}catch(e){error=e;}let ok=true,reason=null;try{
 const r=response?.results?.[0],d=r?.data;const status=r?.status||response?.status;
 if(response){assert(response.caseId);assert(response.execution.toolCount<=6);assert(response.execution.modelRounds<=3);for(const x of response.results){verifyResult(x);const stored=agents.agency.getRun(x.runId);assert.equal(stored.verified,true);assert.deepEqual(stored.result.data,x.data);assert.equal(stored.caseId,response.caseId);}for(const m of response.metrics){const source=response.results.find(x=>x.runId===m.runId);assert(source);assert.equal(getPath(source,m.path),m.value);assert(Number.isFinite(m.value));totalMetrics++;}assert.equal(agents.agency.getCase(response.caseId).response.caseId,response.caseId);}
 const needs=()=>{assert(!error);assert(status==='needs_input'||response?.questions?.length>0,'입력 확인 응답이 필요합니다.');};
 switch(c.check){
 case 'needsInput':needs();break;
 case 'journey':assert.equal(status,'complete');assert(d.diagnosis);assert(d.draft);break;
 case 'journeyComparison':{assert.equal(status,'complete');const a=c.request.args;const expected=mobility.compare(ctx.H404_DATA,{...a,day:a.dayType,direction:a.originSequence===1?'up':'dn',time:a.departureTime});assert.deepEqual(d.comparison,expected);break;}
 case 'unverified':assert.equal(status,'unverified');break;
 case 'draftStatement':assert.equal(status,'complete');assert(d.draft.includes(c.request.args.experience));assert.equal(d.diagnosis.personal.standingMinutes,20);break;
 case 'negation':assert(!JSON.stringify(d.diagnosis.suggestedIssues||[]).includes('입석'));break;
 case 'taxiUnknown':assert.equal(d.comparison.taxi.total,null);break;
 case 'lastTrip':assert(d.comparison.scenarios.every(x=>x.status==='no-service'||x.status==='unavailable'));break;
 case 'dispatch':assert.equal(status,'complete');assert(d.candidates.length);assert(d.candidates.every(x=>x.unknownConstraints.length>0&&!x.accepted));break;
 case 'candidateCount':assert.equal(d.count,2);break;
 case 'distanceUnknown':assert.equal(d.ranking[0].weighted,null);assert.equal(d.cases[0].distanceStatus,'unknown');break;
 case 'rankShort':assert.equal(d.ranking.find(x=>x.id==='a').weighted,20);assert.equal(d.ranking.find(x=>x.id==='b').weighted,15);break;
 case 'rankLong':assert.equal(d.ranking.find(x=>x.id==='a').weighted,10);assert.equal(d.ranking.find(x=>x.id==='b').weighted,30);break;
 case 'review':assert.equal(status,'complete');assert(d.cases[0].discrepancy.status==='needs_review');break;
 case 'spatial':assert.equal(status,'complete');assert(d.returnedCount<=5);assert.equal(d.truncated,d.candidateCount>d.returnedCount);assert(d.missingCount>=0);break;
 case 'simulation':case 'preserve':case 'sameDemand':case 'unserved':case 'zeroDemand':{assert.equal(status,'complete');assert.equal(d.engine,'shared-cohort');const expected=sim.compare(d.baselineDocument,d.scenarioDocument,d.common);assert.equal(d.result.comparable,expected.comparable);for(const [actual,key]of [['waitReduction','meanWait'],['totalReduction','meanTotal'],['unservedReduction','unserved']])assert.equal(d.result[actual],expected.deltas[key].reduction);assert.deepEqual(d.result.baseline.metrics,expected.baseline.metrics);assert.deepEqual(d.result.scenario.metrics,expected.scenario.metrics);assert.equal(d.result.waitReductionPct,expected.deltas.meanWait.reductionPct);assert.equal(d.result.baseline.demand,d.result.scenario.demand);assert.equal(d.fictional,true);assert.equal(d.animationIsIllustration,true);assert(response.viewCommands.some(x=>x.type==='open_3d'&&x.runId===r.runId));if(c.check==='preserve'){assert.equal(d.result.common.route.end.x-d.result.common.route.start.x,8000);assert.equal(d.baselineDocument.objects.find(x=>x.type==='bus').count,3);assert.equal(d.scenarioDocument.objects.find(x=>x.type==='bus').count,3);}if(c.check==='unserved'){assert.equal(d.result.comparable,false);assert.equal(d.result.totalReduction,null);}if(c.check==='zeroDemand')assert.equal(d.result.waitReductionPct,null);break;}
 case 'midnight':assert.equal(status,'complete');assert(d.observations.items.some(x=>(x.departure_seconds??x.arrival_seconds)>=86400));break;
 case 'ambiguity':assert.equal(status,'needs_input');assert(d.candidates.length>1);break;
 case 'inputOrError':assert(error||['needs_input','error'].includes(status)||response.questions.length>0);break;
 case 'notObserved':assert.equal(status,'no_data');assert.equal(d.observations.status,'not_observed');assert(d.observations.items.length===0);assert(response.unknowns.length>0);break;
 case 'stale':assert.equal(status,'stale');assert.equal(d.currentEligibility,'unverified');break;
 case 'denied':case 'roleDenied':assert(!response?.results?.length);assert(error||response?.unknowns?.length||response?.questions?.length);break;
 case 'notPrepared':assert(!response?.viewCommands?.length);assert(error||status!=='complete');break;
 case 'truncated':assert(d.observations.total>d.observations.returned);assert.equal(d.observations.truncated,true);assert(d.observations.returned<=100);assert(!JSON.stringify(d).includes('vehicle_id'));break;
 case 'redacted':assert(!JSON.stringify(response).includes('010-1234-5678'));break;
 case 'noData':assert.equal(status,'no_data');break;
 default:throw Error('unknown check '+c.check);
 }
 }catch(e){ok=false;reason=e.message;}
 rows.push({id:c.id,group:c.group,name:c.name,passed:ok,latencyMs:performance.now()-start,status:response?.status||'thrown',tools:response?.results?.map(x=>x.tool)||[],error:reason||error?.message||null});}
 const latency=rows.map(x=>x.latencyMs).sort((a,b)=>a-b);const report={suite:suite.version,kind:suite.kind,generatedAt:new Date().toISOString(),sampleCount:rows.length,passed:rows.filter(x=>x.passed).length,failed:rows.filter(x=>!x.passed).length,p95Ms:latency[Math.ceil(latency.length*.95)-1],modelCalls:0,externalModelVerified:false,numericReferencesChecked:totalMetrics,notes:['고정 모의 입력과 로컬 규칙/도구 계약 검사입니다. 실제 모델의 조건 추출 정확도를 측정하지 않았습니다.','지연은 로컬 handle 호출 50개이며 HTTP/브라우저/외부 모델 지연을 포함하지 않습니다.','실제 민원 분류 정확도나 운영 개선 효과를 입증하지 않습니다.'],rows};fs.writeFileSync(path.join(__dirname,'agent/evaluation/results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,rows:rows.filter(x=>!x.passed)},null,2));if(report.failed)process.exitCode=1;
 }finally{db.close();fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
