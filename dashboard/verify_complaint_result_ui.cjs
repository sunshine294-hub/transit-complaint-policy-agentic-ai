'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
class Element{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.hidden=false;this.text='';}
 set textContent(value){this.text=String(value);}get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
 append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.text='';this.children=nodes;}
 get childNodes(){return this.children;}click(){}addEventListener(){}
}
const elements=new Map(),blobs=[];
const document={getElementById:id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);},createElement:tag=>new Element(tag)};
const sandbox={document,location:{protocol:'http:'},console,Intl,AbortController,URL:{createObjectURL:b=>{blobs.push(b);return 'blob:test';},revokeObjectURL(){}},Blob,setTimeout:()=>0,fetch:()=>new Promise(()=>{})};
sandbox.window=sandbox;vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'agent-ui.js'),'utf8'),sandbox);
const draft=document.getElementById('agent-draft');draft.value='민원 초안 (공식 접수 전)\n\n사용자가 수정한 본문';document.getElementById('agent-draft-box').hidden=false;
const result={summary:'배차·지연·결행 관련 작성 안내',context:[{label:'노선',value:'10번 버스'},{label:'정류장',value:'창곡주유소앞'},{label:'방향',value:'상행'}],finding:{title:'운행 기록 확인',body:'해당 조건의 기록이 없어 지연·결행 여부를 확인할 수 없습니다.'},guidance:{title:'초안에 보완해 주세요',items:['기다린 시각과 실제 승차 시각을 적어 주세요.','운행 간격 확인을 요청해 주세요.']}};
const response={status:'complete',complaintResult:result,diagnosis:['OLD_DIAGNOSIS'],alternatives:['OLD_ALTERNATIVE'],unknowns:['OLD_UNKNOWNS'],results:[{tool:'get_transit_evidence',status:'no_data',data:{internal:'INTERNAL_JSON'}}]};
const ui=sandbox.ManseAgentUI;ui.render(response);
let content=document.getElementById('agent-answer').textContent;
for(const useful of ['배차·지연·결행 관련 작성 안내','10번 버스','창곡주유소앞','상행','실제 승차'])assert(content.includes(useful));
for(const internal of ['get_transit_evidence','OLD_','INTERNAL_JSON','해결 후보와 악화 사항','미확인 항목'])assert(!content.includes(internal));
assert.equal(draft.value,'민원 초안 (공식 접수 전)\n\n사용자가 수정한 본문');assert.equal(document.getElementById('agent-draft-box').hidden,false);
assert.equal(document.getElementById('agent-case').hidden,true);
assert(!document.getElementById('agent-answer').children.some(n=>n.tagName==='details'),'no empty evidence disclosure');
result.evidence={summary:'기록에서 확인한 시각',items:['도착 12:30 · 출발 12:31','관측 기록 수는 운행 횟수가 아닙니다.']};ui.render(response);
const details=document.getElementById('agent-answer').children.find(n=>n.tagName==='details');assert(details);assert(!details.open);assert(details.textContent.includes('12:30'));
result.guidance.items=['<img src=x onerror=alert(1)>'];ui.render(response);assert(document.getElementById('agent-answer').textContent.includes('<img src=x onerror=alert(1)>'));
document.getElementById('agent-draft-download').onclick();
(async()=>{assert.equal(await blobs[0].text(),draft.value);console.log('PASS: passenger result, no internal output, preserved draft, optional collapsed evidence, literal user text, clean TXT download.');})().catch(e=>{console.error(e);process.exitCode=1;});
