'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{execFile}=require('node:child_process');
const GENERAL='https://www.epeople.go.kr/nep/gdnc/PttnUtilGdncContent.npaid';
const OMBUDSMAN='https://www.hscity.go.kr/www/simin/ctznOmbudsman/reqstMinwon/reqstMinwon01.jsp';
const FORM='https://www.hscity.go.kr/component/resrce/file/ND_resrceFileDownload.do?fileSn=1&resrceSn=95&resrceVer=1';
const clean=(value,max=12000)=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').trim().slice(0,max);
const fail=message=>{throw Object.assign(Error(message),{status:400});};
function createDocumentExport({root,python=process.env.MANSE_DOCUMENT_PYTHON||process.env.PYTHON||'python',improvement}={}){
 let probePromise=null,probeResult=null,probeTime=0;
 function probe(){if(probeResult&&Date.now()-probeTime<60000)return Promise.resolve(probeResult);if(probePromise)return probePromise;probePromise=new Promise(resolve=>{execFile(python,['-I',path.join(__dirname,'render-document.py'),'--probe'],{encoding:'utf8',windowsHide:true,maxBuffer:1024*1024,timeout:20000},(error,stdout)=>{let result;try{result=JSON.parse(stdout);}catch{}probeResult={pythonConfigured:!error||error.code!=='ENOENT',pdfRenderReady:!error&&result?.ready===true,...(result||{}),error:error?'pdf_probe_failed':null};probeTime=Date.now();probePromise=null;resolve(probeResult);});});return probePromise;}
 let context=null,features=null,loadedStamp='';
 function load(){const files=['output/data.js','output/service.js','output/indicators.js','output/walk_details.js','output/metric_service.js','output/followup.js','metrics-model.js'],stamp=files.map(file=>{const stat=fs.statSync(path.join(root,'vulnerability_map',file));return stat.mtimeMs+':'+stat.size;}).join('|');if(context&&stamp===loadedStamp)return context;const ctx=vm.createContext({window:{}});for(const file of files)vm.runInContext(fs.readFileSync(path.join(root,'vulnerability_map',file),'utf8'),ctx,{filename:file});features=new Map(ctx.window.MANSE_MAP.cells.features.map(f=>[String(f.properties.grid_id),f]));context=ctx.window;loadedStamp=stamp;return context;}
 function complaint(body){
  const c=body.complaint||{},template=c.template==='ombudsman'?'ombudsman':'general';
  if(c.template&&!['general','ombudsman'].includes(c.template))fail('지원하는 민원 양식을 선택해 주세요.');
  if(typeof c.content!=='string'||c.content.length>12000)fail('수정한 민원 내용은 12,000자 이내로 작성해 주세요.');
  const applicant={name:clean(c.name,50),phone:clean(c.phone,30),address:clean(c.address,300),email:clean(c.email,120)};
  if(!applicant.name||!applicant.phone||!applicant.address)fail('성명, 연락처, 주소를 입력해 주세요.');
  const content=clean(c.content);if(!content)fail('민원 내용을 작성해 주세요.');
  const title=clean(c.title,200)||'교통 이용 불편 및 개선 요청';
  return {kind:'complaint',template,title:template==='ombudsman'?'고충민원 신청서':'교통불편 민원신청서',subject:title,applicant,content,
   recipient:template==='ombudsman'?'화성시 시민옴부즈만':clean(c.recipient,100)||'화성특례시',
   notification:clean(c.notification,60)||'신청인이 제출 시 선택',respondent:clean(c.respondent,150),appealStatus:clean(c.appealStatus,400),attachments:clean(c.attachments,1000),
   officialConsent:['agree','decline'].includes(c.officialConsent)?c.officialConsent:'pending',
   occurrence:{date:clean(c.date,30),time:clean(c.time,30),route:clean(c.routeName,80),stop:clean(c.stopName,150),destination:clean(c.destinationName,150)},
   templateDescription:template==='ombudsman'?'화성시 시민옴부즈만 공식 HWP의 항목·순서를 재구성한 작성본입니다. 일반 단순민원은 적용 대상이 아닙니다. 원본 HWP 자체를 수정한 파일은 아닙니다.':'국민신문고 공식 작성 항목을 반영한 일반민원 작성본입니다. 정부가 배포한 고정 종이서식은 아닙니다.',
   sourceUrl:template==='ombudsman'?OMBUDSMAN:GENERAL,originalFormUrl:template==='ombudsman'?FORM:null,
   notices:['문서 다운로드는 공식 접수가 아닙니다. 제출 전 내용과 수신기관을 확인하고 서명해 주세요.','본문은 신청인이 입력·수정한 내용이며, 사실관계와 민원 성립 여부를 자동으로 확정하지 않습니다.'],
   signatureName:applicant.name};
 }
 // 관리자용 민원 검토 보고서: 버디가 서버 계산값으로 만든 검토 결과를 양식(개요→판정→분석→조치→근거→한계)에 맞춰 문서화한다.
 function buddy(body){
  const b=body.buddy||{},list=(v,n)=>Array.isArray(v)?v.slice(0,n).map(x=>clean(x,700)).filter(Boolean):[];
  const question=clean(b.question,1000);if(!question)fail('민원 원문(질문)이 필요합니다.');
  const conditions=(Array.isArray(b.conditions)?b.conditions:[]).slice(0,14).filter(Array.isArray).map(([k,v])=>[clean(k,40),clean(v,300)]).filter(([k])=>k);
  return {kind:'buddy',title:'민원 검토 보고서',typeLabel:clean(b.typeLabel,40)||'교통 민원',question,conditions,
   judgement:list(b.judgement,12),analysis:list(b.analysis,80),actions:list(b.actions,16),evidence:list(b.evidence,16),limits:list(b.limits,16),
   templateDescription:'AI 에이전트 버디가 서버 계산값(관측 운행기록·실시간 도착정보·교통카드 승차)으로 작성한 내부 검토용 보고서입니다. 공식 행정 서식이 아니며 최종 판단은 담당자가 확정합니다.',
   notices:['판정 문장은 관측 자료와 민원 주장을 비교한 자동 검토 결과이며 사실관계를 확정하지 않습니다.','결행·무정차 확정은 운수사 운행기록(BMS)·차량 GPS 대조가 필요합니다.','미확인 값은 0으로 채우지 않았습니다.']};
 }
 function report(body){
  const ctx=load(),id=clean(body.gridId,80),feature=features.get(id);if(!feature)fail('지도의 격자를 먼저 선택해 주세요.');
  const raw=body.controls||{},c={mode:['straight','walk','age'].includes(raw.mode)?raw.mode:'walk',radius:Number(raw.radius)||500,walkLimit:Number(raw.walkLimit)||10,slow:raw.slow===true,populationSource:['sgis','ngii','ngii202604'].includes(raw.populationSource)?raw.populationSource:'sgis',serviceDate:clean(raw.serviceDate,10)||'2026-11-21',serviceHour:raw.serviceHour==null?null:Number(raw.serviceHour),serviceStopId:clean(raw.serviceStopId,30),serviceKeyId:clean(raw.serviceKeyId,80)};
  if(![400,500].includes(c.radius)||![5,10,15].includes(c.walkLimit)||!/^\d{4}-\d{2}-\d{2}$/.test(c.serviceDate)||c.serviceHour!==null&&(!Number.isInteger(c.serviceHour)||c.serviceHour<0||c.serviceHour>23))fail('분석 조건이 유효하지 않습니다.');
  const manifest=ctx.MANSE_WALK_DETAILS?.grids?.[id];let walk=manifest?{...manifest,_detailLoaded:false}:null;
  if(body.walkDetailLoaded===true&&manifest?.detail_url){
   const file=path.resolve(root,'vulnerability_map',manifest.detail_url),base=path.resolve(root,'vulnerability_map','output')+path.sep;
   if(!file.startsWith(base))fail('보행 자료 경로가 유효하지 않습니다.');const bytes=fs.readFileSync(file);
   if(crypto.createHash('sha256').update(bytes).digest('hex')!==manifest.detail_sha256)fail('보행 자료 해시가 변경되었습니다. 지도를 새로고침해 주세요.');
   const payload=JSON.parse(bytes),grid=payload.grid||payload;if(String(payload.grid_id||grid.grid_id)!==id)fail('보행 자료 격자 ID가 일치하지 않습니다.');walk={...manifest,...grid,samples:grid.samples||manifest.samples,_detailLoaded:true};
  }
  const evaluated=ctx.ManseMetrics.evaluateGrid({properties:feature.properties,spatial:ctx.MANSE_INDICATORS.grids[id],walk,controls:c});
  if(body.expectedMetrics&&JSON.stringify(body.expectedMetrics)!==JSON.stringify(evaluated.metrics.map(m=>({code:m.code,value:m.value,status:m.status}))))throw Object.assign(Error('화면과 원자료의 분석 결과가 달라졌습니다. 지도를 새로고침한 뒤 보고서를 다시 작성해 주세요.'),{status:409});
  const original=path.join(root,'data','capstone','00_최종제출물','H404_최종보고서_연구팀.pdf');
  return {kind:'report',title:'대중교통 취약지점 분석 보고서',gridId:id,town:feature.properties.town||'읍면동 미확인',controls:c,result:evaluated,walkDetailLoaded:!!walk?._detailLoaded,
   templateDescription:'기존 H404 최종보고서의 대상·방법·결과·논의·제언·참고문헌 구성을 지점별 분석에 맞춰 축약한 프로젝트 보고서입니다. 공식 행정기관 지정 서식은 아닙니다.',
   reference:{name:'H404 출발 시각 재배치 최종 보고서',path:'data/capstone/00_최종제출물/H404_최종보고서_연구팀.pdf',sha256:fs.existsSync(original)?crypto.createHash('sha256').update(fs.readFileSync(original)).digest('hex'):null},
   improvement:body.includeImprovement===true&&improvement?improvement.evaluate({...body.improvementInputs,gridId:id,walkLimit:c.walkLimit,slow:c.slow}):null,
   notices:['주요 판정은 선택한 지도 기준에 따릅니다. 다른 지표를 합산한 종합 위험점수가 아닙니다.','격자 인구 합계는 실제 피해인원이 아닙니다. 비공개·미확인·미판정 값을 0으로 채우지 않습니다.','관측 출발 간격은 실제 대기시간·결행 확정값이 아니며 현장 확인과 운영자료 대조가 필요합니다.']};
 }
 function build(kind,body){const model={...(kind==='complaint'?complaint(body):kind==='buddy'?buddy(body):report(body)),documentVersion:'2026-12-02.1'},digest=crypto.createHash('sha256').update(JSON.stringify(model)).digest('hex');return {...model,digest,generatedAt:new Date().toISOString(),generatedDate:new Date(Date.now()+9*3600000).toISOString().slice(0,10)};}
 function render(model){return new Promise((resolve,reject)=>{const child=execFile(python,['-I',path.join(__dirname,'render-document.py')],{encoding:'buffer',windowsHide:true,maxBuffer:16*1024*1024,timeout:45000},(error,stdout)=>{if(error||!stdout.subarray(0,5).equals(Buffer.from('%PDF-')))return reject(Object.assign(Error('PDF 문서를 생성하지 못했습니다. 문서용 Python과 ReportLab 설치를 확인해 주세요.'),{status:503}));resolve(stdout);});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(model));});}
 async function handle(req,res,url,send){
  const match=/^\/api\/documents\/(complaint|report|buddy)\/(preview|pdf)$/.exec(url.pathname);if(!match)return false;
  if(req.method!=='POST'){send(res,405,{error:'post_required'});return true;}if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'json_required'});return true;}
  try{const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw Object.assign(Error('문서 요청이 너무 큽니다.'),{status:413});chunks.push(chunk);}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),model=build(match[1],body);
   if(body.expectedDigest&&body.expectedDigest!==model.digest)throw Object.assign(Error('미리보기 이후 원자료가 바뀌었습니다. 문서를 다시 작성해 주세요.'),{status:409});
   if(match[2]==='preview'){send(res,200,model);return true;}const pdf=await render(model),name=(model.kind==='report'?'취약지점분석_'+model.gridId:model.kind==='buddy'?'민원검토보고서':'민원신청서')+'_'+model.generatedDate+'.pdf';
   res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':pdf.length,'Content-Disposition':"attachment; filename=\"document.pdf\"; filename*=UTF-8''"+encodeURIComponent(name),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(pdf);
  }catch(error){send(res,error.status||400,{error:'document_generation_failed',message:error.status?error.message:'문서 입력을 확인해 주세요.'});}return true;
 }
 return {build,render,handle,probe};
}
module.exports={createDocumentExport,GENERAL,OMBUDSMAN,FORM};
