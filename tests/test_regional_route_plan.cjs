const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const p=require('../regional-route-plan.js');
const H=[34.8,132.5],S=[33.8,133.4],K=[32.8,130.8],N=[43.5,142.4];
test('all existing 10 guide and 9 DIG BRFs resolve exactly; unknown 10th DIG not invented',()=>{
 const names=[];for(const vehicle of [0,1,2]){
 for(const mode of ['beginner','general','explore',...(vehicle===2?['fasttravel_priority']:[])])names.push(p.profileFor(vehicle,'guide',mode));
 for(const style of ['smart','adventure','luxury'])names.push(p.profileFor(vehicle,'dig',style));
 }
 assert.equal(new Set(names).size,19);for(const name of names)assert.ok(fs.existsSync('profiles/'+name+'.brf'),name);
 assert.throws(()=>p.profileFor(0,'guide','fasttravel_priority'));assert.throws(()=>p.profileFor(2,'dig','fasttravel_priority'));
});
test('all 19 profiles, additional options and reverse direction obey same vehicle crossing matrix',()=>{
 for(const v of [0,1,2])for(const journey of ['guide','dig'])for(const style of journey==='guide'?['beginner','general','explore',...(v===2?['fasttravel_priority']:[])]:['smart','adventure','luxury']){
  const opts={backroad:true,coast:true,terrain:'mountain',allowMotorway:true,allowToll:true};
  const points=journey==='dig'?[H,S,K,H]:[H,S,K],regions=journey==='dig'?['honshu','shikoku','kyushu','honshu']:['honshu','shikoku','kyushu'];
  const plan=p.plan({points,regions,vehicle:v,journey,style,options:opts});
  assert.deepEqual(plan.options,opts);assert.deepEqual(plan.legs.map(l=>l.to),points.slice(1));
  assert.ok(plan.legs.every(l=>l.candidates.length));assert.equal(plan.navigable,false);
  for(const leg of plan.legs)for(const candidate of leg.candidates){
   assert.equal(candidate.navigable,false);
   for(const edge of candidate.crossings){
    assert.ok(edge.vehicles.includes(v));if(v<2)assert.notEqual(edge.kind,'highway');
    if(v===0)assert.notEqual(edge.kind,'road-tunnel');
    if(v===2)assert.notEqual(edge.kind,'moped-bridge');
   }
  }
 }
});
test('Seto, Akashi and Kanmon bridge only 126+; 50 push and 125 road tunnel in both directions',()=>{
 for(const [a,b] of [['honshu','shikoku'],['shikoku','honshu'],['honshu','kyushu'],['kyushu','honshu']])for(const v of [0,1,2]){
  const direct=p.candidates(a,b,v,{ferryPolicy:'avoid'}).filter(x=>x.crossings.length===1).map(x=>x.crossings[0]);
  assert.ok(direct.length);assert.ok(direct.every(e=>e.from===a&&e.to===b));
  const ids=direct.map(e=>e.id);if([a,b].includes('shikoku'))assert.equal(ids.includes('seto-highway'),v===2);
  else{assert.equal(ids.includes('kanmon-walk'),v===0);assert.equal(ids.includes('kanmon-road'),v!==0);assert.equal(ids.includes('kanmon-highway'),v===2);}
 }
});
test('avoid ferry finds overland Shikoku-Kyushu via Honshu; Hokkaido requires ferry; prefer and exclusion work',()=>{
 for(const v of [0,1,2]){
  const a=p.candidates('shikoku','kyushu',v,{ferryPolicy:'avoid'});
  assert.ok(a.length&&a.every(x=>x.crossings.length===2&&x.crossings[0].to==='honshu'&&x.ferryCount===0));
  assert.deepEqual(p.candidates('honshu','hokkaido',v,{ferryPolicy:'avoid'}),[]);
  assert.equal(p.candidates('honshu','shikoku',v,{ferryPolicy:'prefer'})[0].ferryCount,1);
  assert.ok(p.candidates('honshu','shikoku',v,{highwayPolicy:'avoid',excluded:['hiroshima-matsuyama']}).every(x=>x.crossings.every(e=>e.kind!=='highway'&&e.id!=='hiroshima-matsuyama')));
 }
});
test('coarse island hints recognize four inland regions but reject water and unresolved points',()=>{
 const hint=p.makeLandHints(JSON.parse(fs.readFileSync('data/japan_coast_reference.json')));
 for(const [point,region] of [[H,'honshu'],[S,'shikoku'],[K,'kyushu'],[N,'hokkaido']])assert.equal(hint(point).region,region);
 assert.equal(hint([34.0,133.5]).region,null);
 const plan=p.plan({points:[H,S],regions:['honshu',null],vehicle:0,journey:'guide',style:'general'});
 assert.equal(plan.legs[0].type,'unresolved');assert.equal(plan.legs[0].candidates.length,0);
});
test('same island routes stay unchanged; closed DIG required; ferry port names are not navigation coordinates',()=>{
 const plan=p.plan({points:[H,[35,135]],regions:['honshu','honshu'],vehicle:0,journey:'guide',style:'general'});
 assert.equal(plan.legs[0].type,'road');assert.deepEqual(plan.legs[0].candidates,[]);
 assert.throws(()=>p.plan({points:[H,S],regions:['honshu','shikoku'],vehicle:0,journey:'dig',style:'smart'}));
 for(const edge of p.CROSSINGS){assert.equal(edge.operatingStatus,'unverified');assert.equal(edge.confirmationRequired,true);assert.equal(typeof edge.ports[0],'string');}
});

test('Kanmon coastal interior hint does not classify water or other islands',()=>{
 const h=p.makeLandHints(JSON.parse(fs.readFileSync('data/japan_coast_reference.json')));
 const hint=x=>p.kanmonLandHint(h,x);
 for(const [x,region] of [[[34.397,132.459],'honshu'],[[34.38,132.46],'honshu'],[[33.883,130.875],'kyushu']])assert.equal(hint(x).region,region);
 assert.equal(hint([34,133.5]).region,null);
 const q=[34.38,132.46],k=[33.883,130.875],points=[q,k,q];
 const plan=p.plan({points,regions:points.map(x=>hint(x).region),vehicle:2,journey:'dig',style:'luxury',ferryPolicy:'avoid',highwayPolicy:'avoid'});
 assert.equal(plan.legs.length,2);assert.ok(plan.legs.every(l=>l.candidates.some(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-road')));
});
