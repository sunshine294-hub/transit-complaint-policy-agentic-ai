'use strict';
const dayType=date=>{const n=new Date(date+'T12:00:00Z').getUTCDay();return n===0?'sunday':n===6?'saturday':'weekday';};
const CANDIDATES=Object.freeze([
 {id:'beta_0.5',kind:'beta',alpha:.5},{id:'beta_1',kind:'beta',alpha:1},{id:'beta_2',kind:'beta',alpha:2},{id:'beta_4',kind:'beta',alpha:4},
 {id:'decay_14',kind:'beta',alpha:1,halfLife:14},{id:'decay_28',kind:'beta',alpha:1,halfLife:28},
 {id:'weekday_pool_4',kind:'pooled',alpha:1,pseudoDays:4},{id:'weekday_pool_8',kind:'pooled',alpha:1,pseudoDays:8},
 {id:'kernel_30',kind:'kernel',alpha:1,bandwidth:30},{id:'kernel_60',kind:'kernel',alpha:1,bandwidth:60},
 {id:'kernel_30_decay14',kind:'kernel',alpha:1,bandwidth:30,halfLife:14},{id:'kernel_60_pool4',kind:'kernel',alpha:1,bandwidth:60,pseudoDays:4}
]);
const known=r=>r.verdict==='success'||r.verdict==='failure';
function estimate({rows,queryDate,queryDayType=dayType(queryDate),nearbyRows=[]},candidate='beta_1'){
 const config=typeof candidate==='string'?CANDIDATES.find(c=>c.id===candidate):candidate;
 if(!config)throw Error('unknown_probability_candidate');
 const eligible=rows.filter(r=>r.serviceDate<queryDate&&known(r));
 const exact=eligible.filter(r=>dayType(r.serviceDate)===queryDayType);
 if(exact.length<3)return {probability:null,sampleDays:exact.length,reason:'minimum_three_same_day_type_dates'};
 const weight=date=>config.halfLife?2**(-((Date.parse(queryDate+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000)/config.halfLife):1;
 let successes=0,total=0;
 const aux=new Map();
 if(config.kind==='kernel')for(const r of nearbyRows){
  if(r.serviceDate>=queryDate||!known(r)||dayType(r.serviceDate)!==queryDayType||!Number.isFinite(r.offsetMinutes)||Math.abs(r.offsetMinutes)>config.bandwidth)continue;
  if(!aux.has(r.serviceDate))aux.set(r.serviceDate,[]);aux.get(r.serviceDate).push(r);
 }
 for(const r of exact){
  let y=r.verdict==='success'?1:0;
  if(config.kind==='kernel'){
   let sum=y,den=1;
   for(const a of aux.get(r.serviceDate)||[]){const w=Math.exp(-.5*(a.offsetMinutes/config.bandwidth)**2);sum+=w*(a.verdict==='success'?1:0);den+=w;}
   y=sum/den;
  }
  const w=weight(r.serviceDate);successes+=w*y;total+=w;
 }
 let priorProbability=.5,priorMass=2*config.alpha;
 if(config.kind==='pooled'||config.pseudoDays){
  const other=eligible.filter(r=>dayType(r.serviceDate)!==queryDayType);
  if(other.length){priorProbability=(other.filter(r=>r.verdict==='success').length+1)/(other.length+2);priorMass=config.pseudoDays;}
 }
 return {probability:(successes+priorMass*priorProbability)/(total+priorMass),sampleDays:exact.length,weightedDays:total,weightedSuccessDays:successes,priorProbability,priorMass,candidate:config.id};
}
module.exports={CANDIDATES,estimate,dayType};
