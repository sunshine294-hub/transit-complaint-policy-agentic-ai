'use strict';
const dayType=date=>{const n=new Date(date+'T12:00:00Z').getUTCDay();return n===0?'sunday':n===6?'saturday':'weekday';};
const CANDIDATES=Object.freeze([
 ...[0,.05,.1,.25,.5].flatMap(alpha=>[.01,.025].map(clip=>({id:`beta_${alpha}_clip_${clip}`,kind:'beta',alpha,clip}))),
 ...[.05,.1,.25].flatMap(alpha=>[.01,.025].map(clip=>({id:`consensus_${alpha}_clip_${clip}`,kind:'consensus',alpha,clip}))),
 {id:'empirical_bayes',kind:'empirical_bayes',clip:.01,alphaGrid:[.01,.025,.05,.1,.25,.5,1,2,4],minimumClocks:8,minimumMedianDays:3}
]);
const priorCache=new Map();
function logGamma(z){
 const c=[676.5203681218851,-1259.1392167224028,771.32342877765313,-176.61502916214059,12.507343278686905,-.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
 if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-logGamma(1-z);
 z-=1;let x=.99999999999980993;for(let i=0;i<c.length;i++)x+=c[i]/(z+i+1);const t=z+c.length-.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x);
}
const logBeta=(a,b)=>logGamma(a)+logGamma(b)-logGamma(a+b);
function empiricalAlpha(peerCounts,config=CANDIDATES.at(-1)){
 const counts=(peerCounts||[]).filter(c=>Number.isFinite(c.n)&&Number.isFinite(c.success)&&c.n>0&&c.success>=0&&c.success<=c.n);
 const sorted=counts.map(c=>c.n).sort((a,b)=>a-b),median=sorted.length?sorted[Math.floor(sorted.length/2)]:0;
 if(counts.length<config.minimumClocks||median<config.minimumMedianDays)return {alpha:1,fallback:true,clockN:counts.length,medianDays:median};
 const key=JSON.stringify(counts.map(c=>[c.success,c.n]));if(priorCache.has(key))return priorCache.get(key);
 let best=null;for(const alpha of config.alphaGrid){const logLikelihood=counts.reduce((n,c)=>n+logBeta(c.success+alpha,c.n-c.success+alpha)-logBeta(alpha,alpha),0);if(!best||logLikelihood>best.logLikelihood)best={alpha,logLikelihood,fallback:false,clockN:counts.length,medianDays:median};}
 priorCache.set(key,best);return best;
}
function estimate({rows,queryDate,queryDayType=dayType(queryDate),peerCounts,priorAlpha},candidate='beta_1'){
 const c=typeof candidate==='string'?candidate==='beta_1'?{id:'beta_1',kind:'beta',alpha:1,clip:0}:CANDIDATES.find(x=>x.id===candidate):candidate;
 if(!c)throw Error('unknown_phase2_probability_candidate');
 const eligible=rows.filter(r=>r.serviceDate<queryDate&&dayType(r.serviceDate)===queryDayType&&['success','failure'].includes(r.verdict));
 if(eligible.length<3)return {probability:null,sampleDays:eligible.length,reason:'minimum_three_same_day_type_dates'};
 const success=eligible.filter(r=>r.verdict==='success').length;
 let alpha=c.alpha,prior=null;
 if(c.kind==='consensus'&&success!==0&&success!==eligible.length)alpha=1;
 if(c.kind==='empirical_bayes'){prior=Number.isFinite(priorAlpha)&&priorAlpha>0?{alpha:priorAlpha,frozenPrior:true}:empiricalAlpha(peerCounts,c);alpha=prior.alpha;}
 const rawProbability=(success+alpha)/(eligible.length+2*alpha),probability=Math.max(c.clip,Math.min(1-c.clip,rawProbability));
 return {probability,rawProbability,sampleDays:eligible.length,successDays:success,effectiveAlpha:alpha,candidate:c.id,clip:c.clip,empiricalPrior:prior};
}
module.exports={CANDIDATES,estimate,dayType,empiricalAlpha,logGamma,logBeta};
