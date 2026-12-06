'use strict';
const VERSION='h404-agent-contract-1.0';
const STATUSES=['complete','needs_input','no_data','unverified','stale','error'];
function object(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function validate(schema,value,at='args',depth=0){
 if(depth>16)throw Error('input_depth');if(!schema)return value;
 if(schema.oneOf||schema.anyOf){const choices=schema.oneOf||schema.anyOf;for(const c of choices)try{return validate(c,value,at,depth+1);}catch{}throw Error('invalid_'+at);}
 if(schema.enum&&!schema.enum.includes(value))throw Error('invalid_'+at);
 const t=schema.type;if(Array.isArray(t)){if(value===null&&t.includes('null'))return value;return validate({...schema,type:t.find(x=>x!=='null')},value,at,depth+1);}
 if(t==='object'){if(!object(value))throw Error('object_'+at);for(const k of Object.keys(value)){if(['__proto__','prototype','constructor'].includes(k))throw Error('unsafe_key');if(schema.additionalProperties===false&&!Object.hasOwn(schema.properties||{},k))throw Error('unknown_'+at+'_'+k);if(schema.properties?.[k])validate(schema.properties[k],value[k],at+'.'+k,depth+1);}for(const k of schema.required||[])if(value[k]===undefined)throw Error('required_'+at+'_'+k);}
 if(t==='array'){if(!Array.isArray(value)||value.length>(schema.maxItems??400)||value.length<(schema.minItems??0))throw Error('array_'+at);for(let i=0;i<value.length;i++)validate(schema.items,value[i],at+'.'+i,depth+1);}
 if(t==='string'){if(typeof value!=='string'||value.length>(schema.maxLength??4000)||value.length<(schema.minLength??0)||schema.pattern&&!new RegExp(schema.pattern).test(value))throw Error('string_'+at);}
 if(t==='number'||t==='integer'){if(typeof value!=='number'||!Number.isFinite(value)||t==='integer'&&!Number.isInteger(value)||value<(schema.minimum??-Infinity)||value>(schema.maximum??Infinity))throw Error('number_'+at);}
 if(t==='boolean'&&typeof value!=='boolean')throw Error('boolean_'+at);return value;
}
function redact(value){if(typeof value==='string')return value.replace(/(?:AIza)[A-Za-z0-9_-]{20,}/g,'[키 제거]').replace(/(?:01[016789])[- .]?\d{3,4}[- .]?\d{4}/g,'[연락처 제거]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[이메일 제거]').replace(/\b\d{2,3}[가-힣]\s?\d{4}\b/g,'[차량식별자 제거]').replace(/(?:이름|성명)\s*[:：]\s*[가-힣A-Za-z]{2,20}/g,'성명: [제거]');if(Array.isArray(value))return value.map(redact);if(object(value))return Object.fromEntries(Object.entries(value).filter(([k])=>!/(?:api.?key|secret|password|contact|phone|vehicle_id|vehId|userName)/i.test(k)).map(([k,v])=>[k,redact(v)]));return value;}
function verifyResult(result){if(!object(result)||!STATUSES.includes(result.status))throw Error('result_status');for(const k of ['data','sources','dataVersion','modelVersion','scope','assumptions','warnings'])if(!(k in result))throw Error('result_missing_'+k);if(!Array.isArray(result.sources)||!Array.isArray(result.warnings)||!Array.isArray(result.assumptions)||!object(result.scope))throw Error('result_contract');const check=(v,d=0)=>{if(d>24)throw Error('result_depth');if(typeof v==='number'&&!Number.isFinite(v))throw Error('result_nonfinite');if(Array.isArray(v))v.forEach(x=>check(x,d+1));else if(object(v))Object.values(v).forEach(x=>check(x,d+1));};check(result);if(result.status==='complete'&&!result.sources.length)throw Error('result_sources');return result;}
function getPath(object,path){return path.split('.').reduce((v,k)=>v?.[k],object);}
module.exports={VERSION,STATUSES,object,validate,redact,verifyResult,getPath};
