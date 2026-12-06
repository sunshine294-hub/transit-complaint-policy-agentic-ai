'use strict';
const dayType=date=>{const n=new Date(date+'T12:00:00Z').getUTCDay();return n===0?'sunday':n===6?'saturday':'weekday';};
const FEATURE_NAMES=Object.freeze(['history_days','history_successes','history_success_rate','history_beta1_probability','wait_q10','wait_q50','wait_q90','wait_std','wait_recent3_median','total_q10','total_q50','total_q90','total_std','total_recent3_median','ride_q50','ride_q90','last_outcome','days_since_last_observation','history_span_days','budget_minutes','wait_limit_minutes','no_wait_limit','budget_minus_total_q10','budget_minus_total_q50','budget_minus_total_q90','wait_limit_minus_q10','wait_limit_minus_q50','wait_limit_minus_q90','clock_sin','clock_cos','weekday','saturday','sunday']);
function quantile(values,q){if(!values.length)return 0;const a=[...values].sort((x,y)=>x-y),pos=(a.length-1)*q,lo=Math.floor(pos),f=pos-lo;return a[lo]+f*((a[lo+1]??a[lo])-a[lo]);}
function std(values){if(!values.length)return 0;const m=values.reduce((a,b)=>a+b,0)/values.length;return Math.sqrt(values.reduce((a,b)=>a+(b-m)**2,0)/values.length);}
const dayGap=(a,b)=>(Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000;
function buildFeatures({rows,queryDate,context}){
 if(!context||!Number.isFinite(context.departureSeconds)||!Number.isFinite(context.budgetMinutes)||context.budgetMinutes<0)throw Error('hgb_feature_context_invalid');
 const queryType=dayType(queryDate);if(context.queryDayType&&context.queryDayType!==queryType)throw Error('hgb_query_day_type_mismatch');
 const known=rows.filter(r=>r.serviceDate<queryDate&&dayType(r.serviceDate)===queryType&&['success','failure'].includes(r.verdict)&&Number.isFinite(r.firstWaitMinutes)&&Number.isFinite(r.arrivalSeconds)).sort((a,b)=>a.serviceDate.localeCompare(b.serviceDate));
 const n=known.length,s=known.filter(r=>r.verdict==='success').length,waits=known.map(r=>r.firstWaitMinutes),totals=known.map(r=>(r.arrivalSeconds-context.departureSeconds)/60),rides=totals.map((v,i)=>v-waits[i]);
 const w10=quantile(waits,.1),w50=quantile(waits,.5),w90=quantile(waits,.9),t10=quantile(totals,.1),t50=quantile(totals,.5),t90=quantile(totals,.9),budget=context.budgetMinutes,noWait=context.maxWaitMinutes===null||context.maxWaitMinutes===undefined,limit=noWait?0:context.maxWaitMinutes;
 if(!Number.isFinite(limit)||limit<0)throw Error('hgb_wait_limit_invalid');
 const features=[n,s,n?s/n:0,(s+1)/(n+2),w10,w50,w90,std(waits),quantile(waits.slice(-3),.5),t10,t50,t90,std(totals),quantile(totals.slice(-3),.5),quantile(rides,.5),quantile(rides,.9),n?(known.at(-1).verdict==='success'?1:0):0,n?dayGap(queryDate,known.at(-1).serviceDate):0,n?dayGap(known.at(-1).serviceDate,known[0].serviceDate):0,budget,limit,noWait?1:0,budget-t10,budget-t50,budget-t90,noWait?0:limit-w10,noWait?0:limit-w50,noWait?0:limit-w90,Math.sin(2*Math.PI*context.departureSeconds/86400),Math.cos(2*Math.PI*context.departureSeconds/86400),queryType==='weekday'?1:0,queryType==='saturday'?1:0,queryType==='sunday'?1:0];
 if(features.length!==FEATURE_NAMES.length||features.some(v=>!Number.isFinite(v)))throw Error('nonfinite_causal_features');
 return {features,sampleDays:n,successDays:s,beta1Probability:n>=3?(s+1)/(n+2):null,pastDates:known.map(r=>r.serviceDate),queryDayType:queryType};
}
module.exports={FEATURE_NAMES,buildFeatures,dayType,quantile,std};
