'use strict';
// Boundary contracts for the existing published fare rules, independent of examples.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {journeyFare}=require('./fare.cjs');
const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'../../data/transit/fare_rules_20261128/published_fare_rules.json'),'utf8'));
const base=new Map(['A','B','C','D','E','F'].map(id=>[id+'|adult|transport_card',{fare:1650,type:13}]));
const tables={rules,base},L=(id,km,b=36000,a=b+600)=>({routeId:id,distanceKm:km,boardSeconds:b,alightSeconds:a});
const fare=legs=>journeyFare(legs,{},tables);
let checks=0;function check(actual,expected){assert.deepEqual(actual,expected);checks++;}
check(fare([L('A',10)]).maxKrw,1650);
check(fare([L('A',10.001)]).maxKrw,1750);
check(fare([L('A',15)]).maxKrw,1750);
check(fare([L('A',15.001)]).maxKrw,1850);
check(fare([L('A',100)]).maxKrw,2350);
check(fare([L('A',4),L('B',6,36600+30*60)]).minKrw,1650);
check(fare([L('A',4),L('B',6,36600+30*60+1)]).minKrw,3300);
check(fare([L('A',4,79200,79800),L('B',6,79800+60*60)]).minKrw,1650);
check(fare([L('A',4,79200,79800),L('B',6,79800+60*60+1)]).minKrw,3300);
check(fare([L('A',4),L('A',6,36700)]).minKrw,3300);
check(fare(['A','B','C','D','E'].map((id,i)=>L(id,1,36000+i*1200))).chains.length,1);
check(fare(['A','B','C','D','E','F'].map((id,i)=>L(id,1,36000+i*1200))).chains.length,2);
check(fare([L('A',NaN)]).status,'unknown');
check(fare([L('A',-1)]).status,'unknown');
check(fare([L('A',4),L('B',6,36700)]).status,'estimate');
check(fare([L('A',4),L('B',6,36700)]).distanceVerified,false);
check(fare([{...L('A',4),distanceVerified:true},{...L('B',6,36700),distanceVerified:true}]).status,'computed');
console.log('PASS: fare boundaries and unverified distance ('+checks+' checks)');
