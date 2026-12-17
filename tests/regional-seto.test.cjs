const {test}=require('node:test'),assert=require('node:assert/strict'),s=require('../regional-seto.js'),data=require('../data/seto_ic_reference.json'),runner=require('../regional-stage-runner.js');
const h=[34.397,132.459],k=[33.8,133.4],guide={points:[h,k],regions:['honshu','shikoku'],vehicle:2,journey:'guide',style:'general',data};
test('actual collected E30 references retain distinct direction, endpoints and source',()=>{
 const a=s.reference(data,'honshu-to-shikoku'),b=s.reference(data,'shikoku-to-honshu');
 assert.notDeepEqual(a.line,b.line.slice().reverse());assert.ok(a.e30Meters>10000&&b.e30Meters>10000);
 assert.throws(()=>s.reference({...data,sourceSha256:''},'honshu-to-shikoku'));assert.throws(()=>s.reference(data,'honshu-to-kyushu'));
});
test('all larger bike guide and Dig styles compile directional IC stages only',()=>{
 for(const style of ['beginner','general','explore','fasttravel_priority']){
  const p=s.compile({...guide,style});assert.deepEqual(p.stages.map(x=>x.kind),['road','highway','road']);assert.equal(p.stages[1].direction,'honshu-to-shikoku');assert.equal(p.navigable,false);
 }
 for(const style of ['smart','adventure','luxury']){
  const p=s.compile({...guide,points:[h,k,h],regions:['honshu','shikoku','honshu'],journey:'dig',style});assert.deepEqual(p.stages.map(x=>x.kind),['road','highway','road','road','highway','road']);assert.deepEqual(p.stages.filter(x=>x.kind==='highway').map(x=>x.direction),['honshu-to-shikoku','shikoku-to-honshu']);
 }
 for(const v of [0,1])assert.throws(()=>s.compile({...guide,vehicle:v}),/125cc超/);
 assert.throws(()=>s.compile({...guide,regions:['honshu','kyushu']}));
});
test('Seto rejects incomplete road evidence and wrong direction',()=>{
 const r=s.reference(data,'honshu-to-shikoku'),track={points:r.line,meters:r.meters};
 assert.throws(()=>s.audit(data,{},track,'honshu-to-shikoku'),/道路タグ|道路形状/);
 assert.throws(()=>s.audit(data,{},track,'shikoku-to-honshu'));
 const p=s.compile(guide),stage=p.stages[1],bad={kind:'highway',points:[stage.from,[stage.to[0]+.001,stage.to[1]]],meters:r.meters,profile:p.context.profile,gpx:'x',cues:[]};
 assert.throws(()=>runner.checkResult(stage,bad,p.context),/端点/);
});

test('ordinary user pin and IC gate tolerances are independent',()=>{
 const p=s.compile(guide),a=p.stages[0],d=p.stages[2],make=(stage,points)=>({kind:'road',points,meters:100,profile:p.context.profile,gpx:'test',cues:[]});
 const shift=(q,lat)=>[q[0]+lat,q[1]];
 assert.doesNotThrow(()=>runner.checkResult(a,make(a,[shift(a.from,.0008),a.to]),p.context));
 assert.doesNotThrow(()=>runner.checkResult(d,make(d,[d.from,shift(d.to,.0008)]),p.context));
 assert.throws(()=>runner.checkResult(a,make(a,[a.from,shift(a.to,.0008)]),p.context),/端点/);
 assert.throws(()=>runner.checkResult(d,make(d,[shift(d.from,.0008),d.to]),p.context),/端点/);
 assert.throws(()=>runner.checkResult(d,make(d,[d.from,shift(d.to,.004)]),p.context),/端点/);
});
