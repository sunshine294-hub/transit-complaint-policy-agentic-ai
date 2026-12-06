'use strict';
function parseScenarioMessage(message){
 const baseline={},changes={},common={},questions=[];let remaining=message.replace(/3D/gi,' ');
 const specs=[['vehicles','(?:운행\\s*대수|차량|버스)','대'],['capacity','정원','명'],['seats','좌석','(?:개|석|명)'],['speedKph','(?:도로\\s*)?속도','(?:km\\s*\\/\\s*h|kmh|킬로미터|키로)'],['dwellSeconds','정차(?:\\s*시간)?','초'],['turnaroundSeconds','회차(?:\\s*시간)?','초'],['signalCycleSeconds','(?:신호\\s*)?주기','초'],['signalRedSeconds','적색(?:\\s*시간)?','초'],['signalOffsetSeconds','신호\\s*위상','초'],['crossingDelaySeconds','횡단\\s*지체','초']];
 for(const [key,label,unit]of specs){const prefix=label+'(?:을|를|는|은|수)?\\s*',number='(-?\\d+(?:\\.\\d+)?)',transition=new RegExp(prefix+number+'\\s*'+unit+'\\s*(?:에서|대신|→|->)\\s*'+number+'\\s*'+unit,'i'),single=new RegExp(prefix+number+'\\s*'+unit,'ig');const m=message.match(transition);if(m){remaining=remaining.replace(m[0],' ');baseline[key]=Number(m[1]);changes[key]=Number(m[2]);continue;}const values=[...message.matchAll(single)];for(const value of values)remaining=remaining.replace(value[0],' ');if(values.length>1)questions.push('서로 다른 '+key+' 값이 있습니다. 기준과 변경 조건을 확인해 주세요.');else if(values.length)changes[key]=Number(values[0][1]);}
 for(const [key,re]of [['demand',/(?:공통\s*)?수요(?:를|는|은)?\s*(-?\d+(?:\.\d+)?)\s*명/],['arrivalMinutes',/수요\s*발생(?:\s*시간)?\s*(-?\d+(?:\.\d+)?)\s*분/],['observationMinutes',/관측(?:\s*(?:종료|시간))?\s*(-?\d+(?:\.\d+)?)\s*분/],['walkMinutes',/(?:공통\s*)?보행(?:\s*시간)?\s*(-?\d+(?:\.\d+)?)\s*분/]]){const m=message.match(re);if(m){common[key]=Number(m[1]);remaining=remaining.replace(m[0],' ');}}
 if(/신호\s*(?:제거|없애|없음)/.test(message))changes.signals=[];
 if(/인구|통행률|혼잡|차로|CCTV|요금|택시|교통비|자동.*최적/.test(message))questions.push('이 명령의 인구·혼잡·차로·자동 최적화 효과는 지원하지 않습니다. 공통 수요와 운행·신호 조건을 지정해 주세요.');
 if(/[-+]?\d+(?:\.\d+)?/.test(remaining))questions.push('해석하지 못한 숫자 조건이 있습니다. 지원하는 운행·공통 조건과 단위로 입력해 주세요.');
 if(!Object.keys(changes).length)questions.push('변경할 차량 수·정원·속도·정차·회차·신호 조건을 숫자와 단위로 입력해 주세요.');
 return {args:{...(Object.keys(baseline).length?{baseline}:{}),...(Object.keys(common).length?{common}:{}),changes},questions};
}
module.exports={parseScenarioMessage};
