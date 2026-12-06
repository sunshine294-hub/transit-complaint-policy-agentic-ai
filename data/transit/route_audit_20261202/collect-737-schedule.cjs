'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),file=n=>path.join(__dirname,n);
async function save(url,name){const at=new Date().toISOString(),r=await fetch(url,{signal:AbortSignal.timeout(20000)}),b=Buffer.from(await r.arrayBuffer());fs.writeFileSync(file(name),b);return {url,requested_at:at,response_at:new Date().toISOString(),http_status:r.status,path:name,sha256:sha(b),bytes:b.length,contentType:r.headers.get('content-type')};}
async function main(){
 const sources=[],url='https://kwbus.imweb.me/28/?bmode=view&idx=167319181';
 const page=await save(url,'operator_737.source.html');sources.push(page);
 const html=fs.readFileSync(file(page.path),'utf8');
 const images=[...new Set([...html.matchAll(/https:\/\/cdn\.imweb\.me\/[^\s"'<>]+\.(?:jpg|png|jpeg)(?:\?[^\s"'<>]*)?/gi)].map(m=>m[0].replace(/&amp;/g,'&')))];
 const selected=images.filter(u=>u.includes('4145723c033bf')||u.includes('e5f9cb4743d7b')||u.includes('69b567e6194c8'));
 for(let i=0;i<selected.length;i++)sources.push(await save(selected[i],'operator_schedule_'+selected[i].split('/').at(-1)));
 const report={generated_at:new Date().toISOString(),page,matchedImages:selected,allImageCandidates:images,searchSource:'https://kwbus.imweb.me/28/?bmode=view&idx=167319181',sources,scope:'Operator-posted schedules require manual image transcription and effective-date/current-application verification before use.'};
 fs.writeFileSync(file('operator_737_schedule_sources.json'),JSON.stringify(report,null,2));
 const provenance=JSON.parse(fs.readFileSync(file('provenance.json'),'utf8'));provenance.sources.push(...sources);provenance.files=Object.fromEntries(fs.readdirSync(__dirname).filter(n=>n!=='provenance.json').map(n=>[n,sha(fs.readFileSync(file(n)))]));fs.writeFileSync(file('provenance.json'),JSON.stringify(provenance,null,2));
 console.log(JSON.stringify({page,images:selected,sources}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
