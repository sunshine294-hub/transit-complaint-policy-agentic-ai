'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createDocumentExport}=require('./document-export.cjs');
async function main(){
 const root=path.resolve(__dirname,'../..'),api=createDocumentExport({root}),out=path.join(root,'tmp','document-export');fs.mkdirSync(out,{recursive:true});const checks=[];
 const check=(name,test)=>{test();checks.push(name);};
 const complaint={template:'general',name:'문서검증용',phone:'010-0000-0000',address:'경기도 화성시 마도면 (검증용)',title:'문서 생성 검증',content:'수정한 민원 본문 <특수문자 & 확인>\n정류장 접근과 배차를 확인해 주세요.',date:'2026-12-02',time:'08:00',routeName:'H404'};
 const general=api.build('complaint',{complaint}),official=api.build('complaint',{complaint:{...complaint,template:'ombudsman'}});
 check('general form is explicitly field-based, not a fake official paper form',()=>assert(general.templateDescription.includes('고정 종이서식은 아닙니다')));
 check('official recipient and pending consent retained',()=>{assert.equal(official.recipient,'화성시 시민옴부즈만');assert.equal(official.officialConsent,'pending');});
 check('identity and edited content preserved',()=>{assert.equal(general.applicant.address,complaint.address);assert.equal(general.content,complaint.content);});
 check('local storage consent never sets official consent',()=>assert.equal(api.build('complaint',{complaint:{...complaint,template:'ombudsman',consent:true}}).officialConsent,'pending'));
 check('missing fields and overlong edited content rejected',()=>{assert.throws(()=>api.build('complaint',{complaint:{...complaint,address:''}}));assert.throws(()=>api.build('complaint',{complaint:{...complaint,content:'가'.repeat(12001)}}));});
 const context=vm.createContext({window:{}});vm.runInContext(fs.readFileSync(path.join(root,'vulnerability_map/output/data.js'),'utf8'),context);
 const selected=context.window.MANSE_MAP.cells.features.find(f=>f.properties.population>0&&f.properties.status_walk_10==='outside'&&!f.properties.boundary),id=selected.properties.grid_id;
 const input={gridId:id,controls:{mode:'walk',radius:500,walkLimit:10,populationSource:'sgis',serviceDate:'2026-11-21'},walkDetailLoaded:true},report=api.build('report',input);
 check('report uses authoritative stored metrics and current decision',()=>{assert.equal(report.gridId,id);assert.equal(report.result.population.value,selected.properties.population);assert(report.result.decision.summary.includes('취약 후보'));assert.equal(report.walkDetailLoaded,true);});
 check('forged client metrics ignored',()=>{const forged=api.build('report',{...input,result:{population:{value:99999999}},metrics:[{value:999999}]});assert.equal(forged.digest,report.digest);});
 check('changed criteria change document fingerprint',()=>assert.notEqual(api.build('report',{...input,controls:{...input.controls,walkLimit:5}}).digest,report.digest));
 check('stale or mismatched displayed metrics rejected',()=>assert.throws(()=>api.build('report',{...input,expectedMetrics:[{code:'population',value:99999,status:'published'}]}),error=>error.status===409));
 check('invalid grid and criteria rejected',()=>{assert.throws(()=>api.build('report',{...input,gridId:'../../.env'}));assert.throws(()=>api.build('report',{...input,controls:{...input.controls,radius:999}}));});
 const missing=context.window.MANSE_MAP.cells.features.find(f=>f.properties.population==null),unknown=api.build('report',{gridId:missing.properties.grid_id,controls:input.controls});
 check('unknown population stays null',()=>assert.equal(unknown.result.metrics.find(m=>m.code==='population').value,null));
 check('age ratio keeps its own same-month denominator',()=>assert.equal(report.result.metrics.find(m=>m.code==='age65_share').denominator,selected.properties.ngii_population_total));
 const long=api.build('complaint',{complaint:{...complaint,content:Array.from({length:65},(_,i)=>'장문 문단 '+(i+1)+': '+('민원 사실과 요청사항을 확인합니다. '.repeat(5))).join('\n')}});
 for(const [name,model]of [['complaint-general',general],['complaint-ombudsman',official],['report-candidate',report],['report-missing',unknown],['complaint-long',long]]){
  const bytes=await api.render(model);check('valid PDF '+name,()=>{assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert(bytes.length>1000);});fs.writeFileSync(path.join(out,name+'.pdf'),bytes);fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(model,null,2));
 }
 fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({passed:true,checks,candidate:id,missing:missing.properties.grid_id},null,2));console.log(JSON.stringify({passed:true,checks:checks.length,candidate:id,missing:missing.properties.grid_id}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
