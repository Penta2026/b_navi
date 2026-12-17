const {test}=require('node:test'),assert=require('node:assert/strict'),S=require('../regional-shikoku.js'),A=require('../regional-akashi.js'),R=require('../regional-stage-runner.js');
test('eastern crossing small motorcycles receive ferry candidate, never automatic Shimanami detour',()=>{
 for(const v of [0,1]){
  const q=S.easternCrossing(v);assert.equal(q.id,'kobe-takamatsu');assert.equal(q.kind,'ferry');assert.equal(q.requiresVerification,true);assert.equal(q.navigable,false);
  const x=S.easternCrossing(v,{ferryPolicy:'avoid'});assert.equal(x.kind,'unresolved');assert.equal(x.id,null);assert.match(x.reason,/自動迂回はしません/);
 }
 assert.equal(S.easternCrossing(2).id,'akashi-naruto');assert.throws(()=>S.easternCrossing(3));assert.throws(()=>S.easternCrossing(0,{ferryPolicy:'invalid'}));
});
test('E28 plan rejects 125cc and missing or untrusted references before network',()=>{
 const p={points:[[34.69,135.5],[34.17,134.6]],regions:['honshu','shikoku'],journey:'guide',style:'general',data:{}};
 for(const v of [0,1])assert.throws(()=>A.compile({...p,vehicle:v}),/125cc超/);
 assert.throws(()=>A.compile({...p,vehicle:2}),/資料が未確認/);
 assert.throws(()=>A.reference({},'honshu-to-shikoku'));
 assert.throws(()=>A.audit({},null,null,'honshu-to-shikoku'));
});
test('E28 common runner rejects endpoints beyond 15m and preserves original profile',()=>{
 const stage={kind:'highway',crossingId:'akashi-naruto',from:[34.659,135.069],to:[34.175,134.578],referenceOnly:true};
 const context={vehicle:2,profile:'bn_big_general'};
 const result={kind:'highway',points:[stage.from,[34.1754,134.578]],meters:80000,profile:context.profile,cues:[],gpx:'test only'};
 assert.throws(()=>R.checkResult(stage,result,context),/端点/);
 assert.throws(()=>R.checkResult(stage,{...result,points:[stage.from,stage.to],profile:'bn_125_general'},context),/BRF/);
});

const data=require('../data/akashi_ic_reference.json');
test('PBF-derived E28 directional references pass both strait checks and preserve distinct ramps',()=>{
 const a=A.reference(data,'honshu-to-shikoku'),b=A.reference(data,'shikoku-to-honshu');
 assert.notDeepEqual(a.line,b.line.slice().reverse());assert.ok(a.e28Meters>=70000&&b.e28Meters>=70000);
 for(const x of [a,b]){assert.ok(x.line.length>500);assert.notDeepEqual(x.entry,x.exit);}
 const invalid=structuredClone(data);invalid.directions['honshu-to-shikoku'].line.reverse();
 assert.throws(()=>A.reference(invalid,'honshu-to-shikoku'));
});
test('E28 all four guide and three Dig profiles preserve separate directional connector stages',()=>{
 const h=[34.69,135.5],k=[34.07,134.55],guide={points:[h,k],regions:['honshu','shikoku'],vehicle:2,journey:'guide',data};
 for(const style of ['beginner','general','explore','fasttravel_priority']){
  const p=A.compile({...guide,style});assert.deepEqual(p.stages.map(x=>x.kind),['road','highway','road']);assert.equal(p.stages[1].direction,'honshu-to-shikoku');assert.equal(p.navigable,false);assert.equal(p.context.profile,'bn_big_'+style);
 }
 for(const style of ['smart','adventure','luxury']){
  const p=A.compile({...guide,points:[h,k,h],regions:['honshu','shikoku','honshu'],journey:'dig',style});assert.deepEqual(p.stages.map(x=>x.kind),['road','highway','road','road','highway','road']);assert.deepEqual(p.stages.filter(x=>x.kind==='highway').map(x=>x.direction),['honshu-to-shikoku','shikoku-to-honshu']);assert.equal(p.context.profile,'bn_big_dig_'+style);
 }
});
