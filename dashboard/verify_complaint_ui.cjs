'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const KEY='manse.complaint.draft.v1';
class Element{
 constructor(id='',tag='div'){this.id=id;this.tagName=tag.toUpperCase();this.children=[];this.listeners={};this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.text='';}
 set textContent(v){this.text=String(v);}get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}
 append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;this.value='';}
 after(node){this.afterNode=node;}
 addEventListener(name,fn){this.listeners[name]=fn;}focus(){this.focused=true;}setAttribute(name,value){this[name]=value;}
 get selectedOptions(){return this.children.filter(n=>n.value===this.value);}
}
const stopRows=[{stop_id:'origin',stop_sequence:1,name:'출발 정류장',direction:'up',boardable:1},{stop_id:'destination',stop_sequence:2,name:'도착 정류장',direction:'up',boardable:1},{stop_id:'passing',stop_sequence:3,name:'통과 정류장',direction:'up',boardable:0}];
function harness(initial){
 const elements=new Map(),saved=new Map(initial?[[KEY,JSON.stringify(initial)]]:[]),requests=[];let resetCalls=0;
 const ids=['agent-form','agent-new','agent-message','agent-case','agent-result-state','agent-answer','agent-draft','agent-draft-box','agent-submit','agent-cancel','complaint-name','complaint-phone','complaint-date','complaint-period','complaint-time','complaint-route','complaint-stop','complaint-destination','complaint-consent','complaint-save-state','complaint-delete','complaint-count','complaint-alternatives'];
 for(const id of ids)elements.set(id,new Element(id));
 const get=id=>elements.get(id)||null;
 get('agent-form').reportValidity=()=>true;
 get('agent-form').querySelectorAll=()=>['agent-message','complaint-name','complaint-phone','complaint-date','complaint-period','complaint-time','complaint-route','complaint-stop','complaint-destination','complaint-consent'].map(get);
 get('agent-form').reset=()=>{for(const id of ids)if(id.startsWith('complaint-')||id==='agent-message'){get(id).value='';get(id).checked=false;}};
 get('agent-new').onclick=()=>{resetCalls++;get('agent-draft').value='';get('agent-draft-box').hidden=true;};
 const period=new Element('','option');period.value='afternoon';period.textContent='오후 · 12:00–17:59';get('complaint-period').append(period);
 const sandbox={document:{getElementById:get,createElement:tag=>new Element('',tag)},location:{href:'http://127.0.0.1:8765/vulnerability_map/agent.html'},URL,AbortController,console,
  localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},
  H404_DATA:{route:{id:'233000378',name:'H404',stops:stopRows.map(s=>({id:s.stop_id,sequence:s.stop_sequence,name:s.name,direction:s.direction,boardable:Boolean(s.boardable)}))},connections:{sourceFile:'../data/routes.csv',routes:[{name:'FORWARD',stops:{origin:[4],destination:[9]}},{name:'REVERSE',stops:{origin:[9],destination:[4]}},{name:'H404',stops:{origin:[1],destination:[2]}}]}},
  ManseAgentUI:{render:body=>{get('agent-case').textContent=body.caseId||'';get('agent-draft').value='';get('agent-draft-box').hidden=true;}},
  fetch:async(url,opts)=>{requests.push({url,body:opts?.body?JSON.parse(opts.body):null});if(url==='/api/routes')return {ok:true,json:async()=>({items:[{route_id:'233000378',name:'H404'},{route_id:'233000001',name:'다른 노선'}]})};if(url.startsWith('/api/stops?'))return {ok:true,json:async()=>({items:stopRows})};if(url==='/api/complaints/diagnose')return {ok:true,json:async()=>({answer:{status:'complete',results:[]},label:'배차·지연·결행',summary:'배차 관련 문의',template:'기관 참고 양식',intake:{registered:true,created:true}})};throw Error('unexpected_fetch');}
 };
 sandbox.window=sandbox;sandbox.globalThis=sandbox;vm.createContext(sandbox);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'complaint-ui.js'),'utf8'),sandbox,{filename:'complaint-ui.js'});
 return {sandbox,elements,get,saved,requests,resetCalls:()=>resetCalls};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function valid(h){for(const [k,v]of Object.entries({name:'테스트 신청인',phone:'010-1234-5678',date:'2026-11-27',period:'afternoon',time:'14:35',route:'233000378',stop:'1',destination:'2'}))h.get('complaint-'+k).value=v;h.get('agent-message').value='민원 본문에 포함된 개인 경험 문자열';}
async function submit(h){await h.get('agent-form').onsubmit({preventDefault(){}});await flush();}
async function main(){let checks=0;const h=harness();await flush();
 assert.equal(h.get('complaint-route').children.length,3);checks++;
 h.get('complaint-route').value='233000378';h.get('complaint-route').listeners.change();await flush();
 assert(h.requests.some(r=>r.url==='/api/stops?routeId=233000378'));checks++;
 assert.equal(h.get('complaint-stop').children.length,3);assert.equal(h.get('complaint-stop').disabled,false);checks++;
 valid(h);h.get('complaint-consent').checked=false;await submit(h);
 assert.equal(h.saved.has(KEY),false);assert.equal(h.requests.filter(r=>r.url==='/api/agent').length,0);checks++;
 h.get('complaint-period').value='morning';h.get('complaint-consent').checked=true;await submit(h);
 assert(h.get('complaint-save-state').textContent.includes('자동 1차 분류'));assert(h.get('complaint-save-state').textContent.includes('미확인 상태'));assert(h.get('complaint-save-state').textContent.includes('담당자가 검토·수정한 뒤 최종 승인'));checks++;
 const saved=JSON.parse(h.saved.get(KEY));assert.equal(saved.name,'테스트 신청인');assert.equal(saved.phone,'010-1234-5678');assert(saved.consentedAt);assert.equal(saved.message,'민원 본문에 포함된 개인 경험 문자열');checks++;
 const posted=h.requests.find(r=>r.url==='/api/complaints/diagnose').body;assert.equal(posted.routeId,'233000378');assert.equal(posted.date,'2026-11-27');assert.equal(posted.sequence,1);assert.equal(posted.stopId,'origin');assert.equal(posted.time,'14:35');checks++;
 assert.equal(posted.startHour,12);assert.equal(posted.endHour,18);assert.equal(saved.period,'afternoon');checks++;
 for(const secret of [saved.name,saved.phone])assert.equal(JSON.stringify(posted).includes(secret),false);assert.equal(posted.text,saved.message);assert.equal(h.requests.filter(r=>r.url==='/api/agent'||r.url==='/api/complaints/classify').length,0);checks++;
 assert(h.get('agent-draft').value.includes(saved.name));assert(h.get('agent-draft').value.includes(saved.phone));assert.equal(h.get('agent-draft-box').hidden,false);checks++;
 h.sandbox.ComplaintUI.alternatives();let displayed=h.get('complaint-alternatives').textContent;assert(displayed.includes('FORWARD'));assert(!displayed.includes('REVERSE'));checks++;
 h.get('complaint-stop').value='2';h.get('complaint-destination').value='1';h.sandbox.ComplaintUI.alternatives();displayed=h.get('complaint-alternatives').textContent;assert(displayed.includes('REVERSE'));assert(!displayed.includes('FORWARD'));checks++;
 // Retrying one draft keeps its ID; a new complaint starts a separate intake.
 await submit(h);assert.equal(h.requests.filter(r=>r.url==='/api/complaints/diagnose').at(-1).body.intakeId,saved.intakeId);checks++;
 const beforeNew=h.saved.get(KEY);h.get('agent-new').onclick();await flush();assert.equal(h.saved.get(KEY),beforeNew,'new form must retain the previously saved draft');checks++;
 h.get('complaint-route').value='233000378';h.get('complaint-route').listeners.change();await flush();valid(h);h.get('complaint-consent').checked=true;h.get('agent-message').value='Second separate complaint';await submit(h);
 const secondId=h.requests.filter(r=>r.url==='/api/complaints/diagnose').at(-1).body.intakeId;assert.notEqual(secondId,saved.intakeId,'a new complaint must not overwrite the first intake');assert.equal(JSON.parse(h.saved.get(KEY)).intakeId,secondId);checks++;
 await submit(h);assert.equal(h.requests.filter(r=>r.url==='/api/complaints/diagnose').at(-1).body.intakeId,secondId,'retrying the second complaint must be idempotent');checks++;
 h.get('complaint-delete').onclick();await flush();assert.equal(h.saved.has(KEY),false);assert.equal(h.get('complaint-name').value,'');assert.equal(h.get('complaint-phone').value,'');assert.equal(h.get('complaint-consent').checked,false);checks++;
 const restored=harness(saved);await flush();await flush();assert.equal(restored.get('complaint-name').value,saved.name);assert.equal(restored.get('complaint-stop').value,'1');assert.equal(restored.get('complaint-consent').checked,false);assert.equal(restored.requests.filter(r=>r.url==='/api/agent').length,0);checks++;
 restored.get('complaint-consent').checked=true;await submit(restored);assert.equal(restored.requests.filter(r=>r.url==='/api/complaints/diagnose').at(-1).body.intakeId,saved.intakeId,'restored draft retries keep the existing intake ID');checks++;
 restored.get('complaint-consent').checked=true;const previousFetch=restored.sandbox.fetch;let release;
 restored.sandbox.fetch=async(url,opts)=>url==='/api/complaints/diagnose'?new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({answer:{status:'complete',results:[]},label:'배차',summary:'문의',template:'참고 양식'})});}):previousFetch(url,opts);
 const pending=restored.get('agent-form').onsubmit({preventDefault(){}});
 assert.equal(restored.get('complaint-delete').disabled,true);assert.equal(restored.get('complaint-name').disabled,true);assert.equal(restored.get('complaint-route').disabled,true);assert.equal(restored.get('agent-new').disabled,true);checks++;
 restored.get('agent-draft').value+='\n운행 근거 조회 중 사용자가 수정한 최신 본문';restored.get('agent-draft').listeners.input();
 release();await pending;assert.equal(restored.get('complaint-delete').disabled,false);assert.equal(restored.get('complaint-name').disabled,false);assert.equal(restored.get('agent-new').disabled,false);assert(restored.get('agent-draft').value.includes('도착 정류장: 도착 정류장'));assert(restored.get('agent-draft').value.includes('시간대: 오후'));checks++;
 assert(restored.get('agent-draft').value.includes('운행 근거 조회 중 사용자가 수정한 최신 본문'));checks++;
 console.log(JSON.stringify({passed:checks,scope:'민원 UI DOM 모의 계약 검증: 동의, 개인정보 요청 분리, 노선·정류장, 대체노선 순서, 삭제·복원. 실제 브라우저 렌더링 검증과 구분합니다.'}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
