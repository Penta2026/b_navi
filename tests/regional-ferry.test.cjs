const {test}=require('node:test'),assert=require('node:assert/strict'),F=require('../regional-ferry.js'),raw=require('../data/ferry_catalogue.json');
const c=F.createCatalogue(raw),options={fromRegion:'honshu',toRegion:'shikoku',vehicle:1};
test('seven sourced routes and separate physical ports, no fabricated access or sailing',()=>{
 assert.equal(c.routes().length,7);assert.equal(c.ports().length,12);
 assert.notEqual(c.port('takamatsu-east').id,c.port('takamatsu-sunport').id);
 assert.notEqual(c.port('matsuyama').id,c.port('mitsuhama').id);
 assert.ok(c.ports().every(p=>p.roadGate===null));assert.ok(c.routes().every(r=>r.sailingStatus==='unknown'&&r.seaGeometry===null&&r.fare===null));
 const copy=c.port('kobe');copy.region='wrong';assert.equal(c.port('kobe').region,'honshu');
});
test('all three motorcycle classes receive four direct and one same-port transfer candidates',()=>{
 for(const vehicle of [0,1,2]){
  const x=F.candidates(c,{...options,vehicle});
  assert.equal(x.length,5);assert.equal(x.filter(q=>q.transferCount===0).length,4);
  const t=x.find(q=>q.transferCount===1);assert.deepEqual(t.legs.map(l=>l.routeId),['uno-miyanoura','miyanoura-takamatsu']);assert.equal(t.legs[0].to.id,t.legs[1].from.id);assert.equal(t.seaMinutes,80);
  assert.ok(x.every(q=>q.requiresSailingCheck&&q.requiresRoadGateAudit&&!q.executable&&!q.navigable&&q.waitingMinutes===null&&q.fare===null));
  assert.equal(F.candidates(c,{...options,vehicle,maxSailings:1}).length,4);
 }
});
test('reverse direction keeps service order and directional sailing duration',()=>{
 const t=F.candidates(c,{...options,fromRegion:'shikoku',toRegion:'honshu'}).find(q=>q.transferCount===1);
 assert.deepEqual(t.legs.map(l=>l.routeId),['miyanoura-takamatsu','uno-miyanoura']);assert.equal(t.seaMinutes,70);
});
test('Awaji ferry only for small motorcycles, no illegal Naruto or implicit cross-port transfer',()=>{
 for(const vehicle of [0,1]){
  const q=F.candidates(c,{...options,vehicle,toRegion:'awaji'});assert.equal(q.length,1);assert.equal(q[0].legs[0].routeId,'akashi-iwaya');assert.equal(q[0].legs[0].vessel,'まりん・あわじ');
 }
 assert.deepEqual(F.candidates(c,{...options,vehicle:2,toRegion:'awaji'}),[]);
 assert.deepEqual(F.candidates(c,{...options,fromRegion:'awaji'}),[]);
 assert.deepEqual(F.candidates(c,{...options,ferryPolicy:'avoid'}),[]);
 assert.deepEqual(F.candidates(c,{...options,toRegion:'honshu'}),[]);
});
test('guide and Dig plans retain exact original stops and ordered directional candidates',()=>{
 const h=[34.397,132.459],m=[33.84,132.77],n=[34.07,134.55];
 for(const vehicle of [0,1,2]){
  for(const style of vehicle===2?['beginner','general','explore','fasttravel_priority']:['beginner','general','explore']){
   const p=F.plan(c,{points:[h,m],regions:['honshu','shikoku'],vehicle,journey:'guide',style});assert.equal(p.legs[0].candidates.length,5);
  }
  for(const style of ['smart','adventure','luxury']){
   const p=F.plan(c,{points:[h,m,n,h],regions:['honshu','shikoku','shikoku','honshu'],vehicle,journey:'dig',style});
   assert.deepEqual(p.legs.map(l=>l.kind),['crossing','road','crossing']);assert.equal(p.legs[1].candidates.length,0);assert.deepEqual(p.legs.at(-1).to,h);assert.equal(p.navigable,false);
  }
 }
 assert.throws(()=>F.plan(c,{points:[h,m,n],regions:['honshu','shikoku','shikoku'],vehicle:1,journey:'dig',style:'luxury'}),/帰着/);
});
test('unverified coordinates, fabricated sailing, duplicate, banned and malformed vehicle data rejected',()=>{
 for(const mutate of [x=>x.ports[0].roadGate=[34,132],x=>x.routes[0].sailingStatus='available',x=>x.routes[0].seaGeometry=[[34,132],[33,132]],x=>x.routes[0].vehicleClasses=[3],x=>x.routes[0].id='uno-seto',x=>x.routes.push(x.routes[0]),x=>x.routes.at(-1).vehicleClasses.push(2),x=>x.routes[0].ports[1]='unknown-port']){
  const copy=structuredClone(raw);mutate(copy);assert.throws(()=>F.createCatalogue(copy));
 }
});
