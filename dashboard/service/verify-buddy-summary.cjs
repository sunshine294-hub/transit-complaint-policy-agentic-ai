'use strict';
// 요약은 서버 문장 번호 선택만 허용: 범위 밖 번호·자유 문장은 화면에 나올 수 없음
const assert=require('node:assert/strict');
const {createBuddyLLM}=require('./buddy-llm.cjs');
process.env.GEMINI_API_KEY='test-key';
const reply=obj=>async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(obj)}]}}]}),{status:200});
const facts={conclusion:['[길찾기] 1안 H404 추천 — 대기 7분, 총 52분.'],recommendations:['1안으로 이동하세요.'],unknowns:['정류소 대기인원 실측 자료가 없어요.']};
(async()=>{
 let r=await createBuddyLLM({fetcher:reply({headlineIds:[0],adviceIds:[1,0,99,-1]})}).summarize({question:'q',facts});
 assert.equal(r.verified,true);assert.equal(r.headline,facts.conclusion[0]);assert.deepEqual(r.advice,[facts.recommendations[0]]);
 r=await createBuddyLLM({fetcher:reply({headlineIds:[7],adviceIds:[]})}).summarize({question:'q',facts});
 assert.equal(r.verified,false,'범위 밖 번호만 오면 요약 없음');
 r=await createBuddyLLM({fetcher:reply({headline:'대기 3분으로 줄었어요',advice:['자유 문장']})}).summarize({question:'q',facts});
 assert.equal(r.verified,false,'자유 문장 형식은 버림');
 const all=[...facts.conclusion,...facts.recommendations,...facts.unknowns];
 r=await createBuddyLLM({fetcher:reply({headlineIds:[0,2],adviceIds:[1]})}).summarize({question:'q',facts});
 assert([r.headline,...r.advice].every(s=>s.split(' ').length&&all.some(a=>s.includes(a))));
 console.log('buddy summary selection: PASS');
})();
