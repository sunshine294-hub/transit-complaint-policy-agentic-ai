const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../../../..');
const modulePath=path.join(root,'vulnerability_map/metrics-model.js');
const cellsPath=path.join(root,'vulnerability_map/output/cells.geojson');
const m=require(modulePath);
const cells=JSON.parse(fs.readFileSync(cellsPath,'utf8')).features;
const target=new Set(cells.filter(f=>f.properties.population>0&&f.properties.status_500==='outside').map(f=>f.properties.grid_id));
let sgisNull=0,ngiiNull=0,ageMissing=0;
for(const f of cells){
 const p=f.properties,sg=m.population(p,'sgis'),ng=m.population(p,'ngii'),age=m.ageSummary(p);
 if(p.population===null){assert.equal(sg.value,null);assert.equal(sg.status,'missing');sgisNull++;}
 if(p.ngii_population_total===null){assert.equal(ng.value,null);ngiiNull++;}
 if(target.has(p.grid_id)&&p.ngii_age65_plus_share_pct===null){assert.equal(age.share,null);assert.equal(age.value,null);ageMissing++;}
}
const sgisRank=m.rank(cells,{populationSource:'sgis',mode:'straight',radius:500});
const ngiiRank=m.rank(cells,{populationSource:'ngii',mode:'straight',radius:500});
assert.equal(sgisNull,384);assert.equal(ageMissing,89);assert.equal(sgisRank.counts.missing,384);
assert.equal(ngiiRank.counts.missing,ngiiNull);
assert.equal(sgisRank.total,130);assert.equal(ngiiRank.total,76);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const result={status:'PASS',scope:'Actual UI metrics CommonJS module on all existing cells; browser DOM/rendering not tested',counts:{cells:cells.length,sgisNullPreserved:sgisNull,ngiiNullPreserved:ngiiNull,priorityAgeShareNullPreserved:ageMissing,sgisRankMissing:sgisRank.counts.missing,ngiiRankMissing:ngiiRank.counts.missing,sgisCandidates:sgisRank.total,ngiiCandidates:ngiiRank.total},source_sha256:{'vulnerability_map/metrics-model.js':sha(modulePath),'vulnerability_map/output/cells.geojson':sha(cellsPath)}};
fs.writeFileSync(path.join(__dirname,'ui_metrics_verification.json'),JSON.stringify(result,null,2)+'\n','utf8');
console.log(JSON.stringify(result));
