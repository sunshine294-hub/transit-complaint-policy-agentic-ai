'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {loadWalkNetwork}=require('./walk-network.cjs'),{createRouting}=require('./routing.cjs'),{DatabaseSync}=require('node:sqlite');
let passed=0;function test(name,f){f();passed++;console.log('PASS',name);}
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'walk-direction-'));
try{
  const graphPath=path.join(temporary,'graph.js'),attrPath=path.join(temporary,'attributes.json');
  fs.writeFileSync(graphPath,'window.G='+JSON.stringify({origin:[127,37],x:[0,1000,2000],y:[0,0,0],edges:[0,1,1,2]})+';');
  fs.writeFileSync(attrPath,JSON.stringify({slope_pct:[10,10],speed_factor_ab:[0.5,0.5],speed_factor_ba:[1,1],crossing_wait_s:[7,11]}));
  const net=loadWalkNetwork({graphPath,attrPath}),a={lat:37,lon:127},b={lat:37,lon:127.002};
  const forward=()=>net.times(a,[b],1000,1).get(0).seconds,reverse=()=>net.times(a,[b],1000,1,{reverse:true}).get(0).seconds;
  test('reverse search equals forward journey in opposite direction',()=>{
    const r=reverse(),opposite=net.times(b,[a],1000,1).get(0).seconds;
    assert(Math.abs(r-opposite)<1e-6);assert(forward()>r);
  });
  test('forward and reverse caches remain separate',()=>{
    const f=forward();reverse();assert.equal(forward(),f);
    assert.equal(f,net.times(a,[b],1000,1,{reverse:false}).get(0).seconds);
  });
  test('symmetric crossing waits are retained when slopes transpose',()=>{
    assert(Math.abs((forward()-18)-2*(reverse()-18))<1e-4);
  });
  test('reverse costs use their own reachability cutoff',()=>{
    const limit=(forward()+reverse())/2;
    assert.equal(net.times(a,[b],limit,1).has(0),false);
    assert.equal(net.times(a,[b],limit,1,{reverse:true}).has(0),true);
  });
  test('existing downhill speedup is not clipped to flat walking time',()=>{
    fs.writeFileSync(attrPath,JSON.stringify({slope_pct:[-3,-3],speed_factor_ab:[1.2,1.2],speed_factor_ba:[0.5,0.5],crossing_wait_s:[0,0]}));
    const downhill=loadWalkNetwork({graphPath,attrPath});assert.equal(downhill.maxSpeedFactor,1.2);
    const reached=downhill.times(a,[b],160,1).get(0);
    assert(reached&&reached.seconds<160);assert.equal(downhill.times(a,[b],160,1,{reverse:true}).has(0),false);
  });
  test('malformed directional attribute arrays are rejected instead of producing NaN paths',()=>{
    fs.writeFileSync(attrPath,JSON.stringify({slope_pct:[0,0],speed_factor_ab:[1,1],speed_factor_ba:[1],crossing_wait_s:[0,0]}));
    assert.equal(loadWalkNetwork({graphPath,attrPath}).attributes,false);
  });
  test('router reverses only alighting, leaving board and generic walking forward',()=>{
    const db=new DatabaseSync(':memory:');
    db.exec('CREATE TABLE stops(stop_id TEXT,name TEXT,lat REAL,lon REAL);CREATE TABLE routes(route_id TEXT,name TEXT);CREATE TABLE route_stops(route_id TEXT,stop_id TEXT,stop_sequence INTEGER,boardable INTEGER);CREATE TABLE observations(service_date TEXT,route_id TEXT);');
    db.exec("INSERT INTO stops VALUES('s','stop',37,127.00075);INSERT INTO routes VALUES('r','route');INSERT INTO route_stops VALUES('r','s',1,1);");
    const calls=[],mock={nodes:1,edges:1,attributes:true,maxSpeedFactor:1.2,times:(origin,targets,limit,speed,options)=>{calls.push(options);return new Map(targets.map((_,i)=>[i,{seconds:60,method:'network'}]));}};
    try{
      const router=createRouting(db,{walkNetwork:mock,calibrationPath:path.join(temporary,'missing')});
      router._nearby(a,15,'board');router._nearby(a,15,'alight');router._nearby(a,15,'any');
      assert.deepEqual(calls.map(c=>c.reverse),[false,true,false]);
      assert.equal(router._nearby(a,1,'board',1).length,1,'downhill radius retains stop at about67m within a1min,1.2x bound');
    }finally{db.close();}
  });
  console.log('PASS:',passed,'directed walking tests');
}finally{
  const resolved=path.resolve(temporary);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));
  assert(path.basename(resolved).startsWith('walk-direction-'));fs.rmSync(resolved,{recursive:true,force:true});
}
