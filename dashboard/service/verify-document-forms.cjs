'use strict';
// 민원·보고서 PDF가 양식 항목과 순서대로 작성되는지 검사한다: node dashboard/service/verify-document-forms.cjs
//  - 고충민원 신청서: data/document_templates/official_complaint_20261202 의 화성시 공식 HWP 추출 항목·순서
//  - 일반 민원: 국민신문고 이용안내의 신청서 항목(성명·주소·연락처·통지방식·민원제목·내용·처리기관)
//  - 분석 보고서: H404 최종보고서 구성(대상·방법·결과·논의/제언·한계·참고/출처)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{execFileSync}=require('node:child_process');
const {createDocumentExport}=require('./document-export.cjs');
const root=path.resolve(__dirname,'../..'),api=createDocumentExport({root}),out=path.join(root,'tmp','document-forms');fs.mkdirSync(out,{recursive:true});
const PY='import sys,pypdf\nr=pypdf.PdfReader(sys.argv[1])\nsys.stdout.buffer.write(\"\\n\".join(p.extract_text() or \"\" for p in r.pages).encode(\"utf-8\"))';
const textOf=file=>execFileSync('python',['-I','-c',PY,file],{encoding:'utf8'}).replace(/\s+/g,'');
function inOrder(text,labels,name){labels=labels.map(l=>String(l).replace(/\s+/g,''));let at=-1;const missing=[],order=[];for(const l of labels){const i=text.indexOf(l,at+1);if(i<0){const any=text.indexOf(l);if(any<0)missing.push(l);else order.push(l);continue;}at=i;}
 assert.deepEqual(missing,[],name+': 빠진 항목 '+missing.join(', '));assert.deepEqual(order,[],name+': 순서가 다른 항목 '+order.join(', '));}
const metricText=m=>String(m.formatted??m.value).replace(/\s+/g,'');
async function render(name,model){const bytes=await api.render(model),file=path.join(out,name+'.pdf');fs.writeFileSync(file,bytes);return textOf(file);}
(async()=>{
 const results=[];
 const base={name:'홍길동',phone:'010-1234-5678',address:'경기도 화성시 만세구 남양읍 시청로 159',email:'test@example.com',title:'400번 배차 간격 개선 요청',recipient:'화성특례시',notification:'문자메시지',
  content:'[길찾기 연계] 2026-12-02 08:10 남양사거리 → 화성시청 이동\n안내 경로: 400: 남양사거리 → 화성시청\n불편 내용: 40분 넘게 기다렸습니다.',date:'2026-12-02',time:'08:10',routeName:'400',stopName:'남양사거리',destinationName:'화성시청',attachments:'정류장 사진 1매',respondent:'화성특례시 대중교통과',appealStatus:'없음',officialConsent:'agree'};
 // 1) 일반 민원(국민신문고 항목)
 const general=api.build('complaint',{complaint:{...base,template:'general'}}),gText=await render('complaint-general',general);
 inOrder(gText,['교통불편 민원신청서','신청인 성명','홍길동','전화번호','010-1234-5678','주소','시청로 159','전자우편','test@example.com','처리 희망기관','화성특례시','결과 통지방식','문자메시지','민원제목','400번 배차 간격 개선 요청','민원내용','이용일: 2026-12-02','노선: 400','발생 정류장: 남양사거리','40분 넘게 기다렸습니다','첨부 예정 자료','정류장 사진','신청인 홍길동','서명 또는 날인','화성특례시 귀중'],'일반 민원');
 results.push('일반 민원: 국민신문고 항목(성명·주소·연락처·통지방식·제목·내용·처리기관)과 입력값 순서 일치');
 // 2) 고충민원 신청서(화성시 공식 HWP 항목 순서)
 const hwp=fs.readFileSync(path.join(root,'data/document_templates/official_complaint_20261202/hscity_ombudsman_application.extracted.txt'),'utf8');
 for(const l of ['고충민원 신청서','신청인','대표자 (대리인)','피 신 청 인','민 원 제 목','민 원 내 용','기타 참고사항','소송 또는 다른 불복구제절차','증거․참고자료','제6조제1항','개인정보 보호법','동의함','구술한 내용','시민옴부즈만 귀중','유의사항'])assert(hwp.includes(l),'원본 HWP 추출본에 '+l+' 없음');
 const official=api.build('complaint',{complaint:{...base,template:'ombudsman'}}),oText=await render('complaint-ombudsman',official);
 inOrder(oText,['고충민원 신청서','신청인','성명','홍길동','전화번호','010-1234-5678','주소','시청로 159','대표자(대리인)','신청인과의 관계','피신청인','화성특례시 대중교통과','민원제목','400번 배차 간격 개선 요청','민원내용','40분 넘게 기다렸습니다','기타 참고사항','1. 소송 또는 다른 불복구제절차의 신청유무: 없음','2. 증거·참고자료 기타 조사방법에 관한 의견: 정류장 사진','제6조제1항','신청인 홍길동','서명 또는 날인','개인정보 수집·이용 동의','개인정보 보호법','■ 동의함','구술한 내용','화성시 시민옴부즈만 귀중','유의사항','① 민원내용','② 신청인이 단체','③ ‘피신청인’','④ 신청인이 5명'],'고충민원 신청서');
 assert(!oText.includes('test@example.com'),'고충민원 신청서에 원본 서식에 없는 전자우편이 들어감');
 results.push('고충민원 신청서: 화성시 공식 HWP의 항목 15개와 순서 일치, 원본에 없는 전자우편 미포함');
 // 3) 분석 보고서(격자)
 const ctx=vm.createContext({window:{}});vm.runInContext(fs.readFileSync(path.join(root,'vulnerability_map/output/data.js'),'utf8'),ctx);
 const cell=ctx.window.MANSE_MAP.cells.features.find(f=>f.properties.population>0&&f.properties.status_walk_10==='outside'&&!f.properties.boundary),id=cell.properties.grid_id;
 const report=api.build('report',{gridId:id,controls:{mode:'walk',radius:500,walkLimit:10,populationSource:'sgis',serviceDate:'2026-11-21'}}),rText=await render('report',report);
 const reasons=(report.result.decision.primaryReasons||[]).slice(0,3).map(r=>(r.text||String(r)).replace(/\s+/g,'').slice(0,18));
 inOrder(rText,['대중교통 취약지점 분석 보고서',id,'1. 분석 대상과 요약 판정',...reasons,'2. 자료와 분석 방법','분석 모드','선택 기준','인구자료','운행 관측 조건','3. 정량지표와 판정 결과','지표','값','비교 기준','4. 개선 검토안과 확인할 사항','5. 한계와 미확인 자료','6. 출처와 재현 정보','보고서 내용 지문'],'분석 보고서');
 const pop=report.result.metrics.find(m=>m.code==='population');assert(rText.includes(Number(pop.value).toLocaleString('en-US'))||rText.includes(String(pop.value))||rText.includes(metricText(pop)),'보고서에 격자 인구값이 없음');
 results.push('분석 보고서('+id+'): H404 최종보고서 구성(대상→방법→결과→개선 검토→한계→출처) 6개 장 순서, 취약 사유 '+reasons.length+'개와 인구값 포함');
 console.log(JSON.stringify({passed:true,results,pdfs:out},null,1));
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1;});
