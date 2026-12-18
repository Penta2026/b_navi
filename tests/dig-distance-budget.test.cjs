const {test}=require('node:test');const assert=require('node:assert/strict');const C=require('../dig-loop-core.js');const make=(meters,ratio,alternative=0)=>({meters,overlap:{ratio,repeatedMeters:meters*ratio},alternative});test('target remains 150%; exact 200% ceiling',()=>{const r=C.applyDistanceBudget(100000,[make(95000,.1),make(120000,.1),make(130000,.1),make(150000,.1),make(170000,.1),make(190000,.1),make(200000,.1),make(200000.01,0)]);assert.equal(r.accepted.length,7);assert.equal(r.rejected.length,1);assert.equal(r.maxMeters,200000);assert.equal(r.accepted.find(x=>x.meters===150000).distanceBand,'target');assert.equal(r.accepted.find(x=>x.meters===170000).distanceBand,'extended');assert.equal(r.accepted.find(x=>x.meters===200000).distanceBand,'extended');assert.equal(r.policy.target,1.5);assert.equal(r.policy.max,2);assert.equal(r.accepted.find(x=>x.meters===95000).distanceBand,'compact')});test('meaningfully better overlap can justify +60%; near-equivalent prefers <=50%',()=>{assert.equal(C.applyDistanceBudget(100,[make(145,.3,0),make(160,.1,1)]).accepted[0].alternative,1);assert.equal(C.applyDistanceBudget(100,[make(145,.11,0),make(160,.105,1)]).accepted[0].alternative,0)});test('all over ceiling yields empty accepted list, never baseline fallback',()=>{const r=C.applyDistanceBudget(100,[make(201,0)]);assert.equal(r.accepted.length,0);assert.equal(r.rejected.length,1);assert.throws(()=>C.applyDistanceBudget(0,[]));assert.throws(()=>C.applyDistanceBudget(100,[make(NaN,0)]))});test('generate excludes over-budget geometry and reports it',async()=>{const b=[34.4,132.4],v=[34.41,132.4],p=[b,v,b];const x=await C.generate({points:p,vehicle:1,style:'smart',query:async(stops,vehicle,style,kind)=>({track:{points:kind==='baseline'?p:[b,[34.5,132.5],v,b]}})});assert.equal(x.candidates.length,0);assert.equal(x.rejected.length,1);assert.ok(x.rejected[0].meters>x.maxMeters)});

test('normal, small-island and large-island adoption share the 200% ceiling',()=>{
 const R=require('../dig-ride.js'),I=require('../dig-island-ride.js'),B=require('../dig-big.js');
 const a=[34.39,133.2],b=[34.38,133.2],stops=[a,b,a],p=[a,b,a],meters=C.length(p),track={points:p,cues:[]};
 const common={style:'smart',stops};
 const smallStages=[{type:'road',from:a,to:b,checkpointEnd:true,checkpoint:1},{type:'road',from:b,to:a,checkpointEnd:true,checkpoint:2}];
 const smallRouter={plan:()=>smallStages,validateRoad(){},verifyPlan:()=>({ok:true})};
 const smallSections=smallStages.map(s=>({type:'road',points:[s.from,s.to],cues:[]}));
 // Model the large-bike composer stages with actual IC connections.
 const router={journeyRegion:()=>0},big={plan:()=>({bridgeCount:2,legs:[{index:1,from:0,to:0,bridges:[0]},{index:2,from:0,to:0,bridges:[0]}]}),checkBridgeProximity(){}};
 const gates=[{point:a,region:0},{point:b,region:0}];
 const largeSections=B.plan(stops,router,big,gates).map(s=>({type:s.type,points:[s.from,s.to],cues:[]}));
 const validate=baselineMeters=>[
  ()=>R.validate({...common,version:1,vehicle:2,track,baselineMeters}),
  ()=>I.validate({...common,version:2,vehicle:1,sections:smallSections,baselineMeters},smallRouter,null,null),
  ()=>B.validate({...common,version:3,vehicle:2,sections:largeSections,gates,baselineMeters},router,big,[])
 ];
 for(const ratio of [1.5,1.9,2])for(const f of validate(meters/ratio))assert.ok(Math.abs(f().meters-meters)<1e-6);
 for(const f of validate(meters/2.001))assert.throws(f,/上限/);
});
test('reverse rebuild permits 190% but rejects over 200%',async()=>{
 const D=require('../dig-reverse.js'),a=[34.39,133.2],b=[34.38,133.2],p=[a,b,a],track={points:p,cues:[]},meters=C.length(p);
 const record={version:1,vehicle:2,style:'smart',stops:p,track,baselineMeters:meters/1.9};
 const query=async requested=>({track:{points:requested,cues:[]}});
 assert.ok((await D.rebuild(record,query)).meters>0);
 await assert.rejects(D.rebuild({...record,baselineMeters:meters/2.001},query),/上限/);
});
