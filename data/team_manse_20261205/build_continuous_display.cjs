'use strict';
// 표시 전용 자료입니다. 위험 판정·대체노선 수용력 원자료를 수정하지 않습니다.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const SOURCE=process.argv[2]||path.join(ROOT,'teams/MANSE_Continuous_Display_fixed/continuous_hourly_display.json');
const OUT=process.argv[3]||path.join(ROOT,'vulnerability_map/output/continuous_hourly_display.js');
const DAY={평일:'weekday',토요일:'saturday',일요일:'sunday'};
function build(source){
 const out={schemaVersion:1,days:Object.values(DAY),burdenBasis:'post_alighting_cumulative_net_boardings',displayOnly:true,stops:{}};
 for(const [key,stop] of Object.entries(source.stops||{})){
  if(key.split('|').length!==4)throw Error('Invalid exact stop key: '+key);
  const item={days:{}};
  for(const [day,series] of Object.entries(stop.days||{})){
   const mapped=DAY[day];if(!mapped)throw Error('Unknown day: '+day);
   if(series.hours?.length!==24||series.hours.some((h,i)=>h!==i))throw Error('Invalid hours: '+key);
   const copy={};
   for(const field of ['hours','risk_scores','supply_burden_pct','basis','usable']){
    if(!Array.isArray(series[field])||series[field].length!==24)throw Error('Invalid '+field+': '+key);
    copy[field]=series[field];
   }
   for(let i=0;i<24;i++){
    if(typeof copy.usable[i]!=='boolean')throw Error('Invalid usability: '+key);
    if(copy.usable[i]&&(!Number.isFinite(copy.risk_scores[i])||!Number.isFinite(copy.supply_burden_pct[i])))throw Error('Invalid display number: '+key);
   }
   item.days[mapped]=copy;
  }
  out.stops[key]=item;
 }
 return out;
}
if(require.main===module){
 const bytes=fs.readFileSync(SOURCE),out=build(JSON.parse(bytes.toString('utf8')));
 out.sourceSha256=crypto.createHash('sha256').update(bytes).digest('hex');
 fs.mkdirSync(path.dirname(OUT),{recursive:true});
 fs.writeFileSync(OUT,'// 표시 전용: build_continuous_display.cjs로 생성. 정책 원자료 아님.\nwindow.MANSE_CONTINUOUS_DISPLAY = '+JSON.stringify(out)+';\n');
 console.log(JSON.stringify({output:OUT,stops:Object.keys(out.stops).length,sourceSha256:out.sourceSha256}));
}
module.exports={build};
