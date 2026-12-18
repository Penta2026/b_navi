'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const R=require('../regional-stage-runner.js'),G=require('../regional-gateways.js'),C=require('../public-brouter-client.js'),D=require('../regional-dig.js'),Rec=require('../regional-dig-record.js'),Base=require('../regional-dig-baseline.js'),A=require('../regional-dig-adoption.js'),P=require('../regional-endpoint-preflight.js'),L=require('../dig-loop-core.js');
const H=[34.074044,130.945816],K=[33.883,130.875],h=[34.074144,130.945816],k=[33.8835,130.875];
const catalogue=G.createCatalogue(JSON.parse(fs.readFileSync('data/regional_gateways.json')));
const hint=p=>({region:p[0]>=34?'honshu':'kyushu'}),same=(a,b)=>hint(a).region===hint(b).region,deps={catalogue,hint};
const bindings=[{index:0,requested:H,road:h,meters:Math.round(L.meters(H,h)),wayId:1},{index:1,requested:K,road:k,meters:Math.round(L.meters(K,k)),wayId:2}];
function original(){return R.compile({points:[H,K,H],regions:['honshu','kyushu','honshu'],vehicle:0,journey:'dig',style:'smart',options:{custom:null,request:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',selection:{1:0,2:0},approvals:['kanmon-walk'],profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v3',catalogue});}
function result(s,c,offset=false){
 if(s.kind==='push-walk')return {kind:s.kind,points:[s.from,s.to],meters:780,profile:c.profile,cues:[],gpx:null,referenceOnly:true};
 const from=offset&&s.sharedFrom===1?[s.from[0]+.00001,s.from[1]]:s.from,points=[from,s.to],meters=Math.round(L.meters(from,s.to));
 const evidence={type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':meters,voicehints:[],messages:[['Longitude','Latitude','WayTags','NodeTags','Distance'],[Math.round(s.to[1]*1e6),Math.round(s.to[0]*1e6),'highway=residential','',meters]]}}]};
 return {kind:s.kind,points,meters,profile:c.profile,cues:[],gpx:C.gpxFromTrack({points,cues:[],meters},c.profile),evidence};
}
const bind=()=>R.bindEndpoints(original(),bindings,same);
test('one binding per user point, both directions, original pins and gates remain',()=>{
 const o=original(),p=bind();
 assert.deepEqual(p.points,o.points);assert.deepEqual(p.endpointBindings,bindings);
 assert.deepEqual(p.stages.map(s=>[s.sharedFrom??null,s.sharedTo??null]),[[0,null],[null,null],[null,1],[1,null],[null,null],[null,0]]);
 assert.deepEqual(p.stages.filter(s=>s.kind==='push-walk'),o.stages.filter(s=>s.kind==='push-walk'));
 assert.deepEqual(p.stages[2].to,k);assert.deepEqual(p.stages[3].from,k);
 assert.deepEqual(p.stages[0].from,h);assert.deepEqual(p.stages[5].to,h);
});
test('reject fixed seam, changed original, cross-region, oversized and duplicate bindings',()=>{
 const o=original(),g=o.stages[1].from;
 const bad=[{...bindings[0],requested:k},{...bindings[0],road:[33.9,130.945816],meters:Math.round(L.meters(H,[33.9,130.945816]))},{...bindings[0],road:[34.08,130.945816],meters:Math.round(L.meters(H,[34.08,130.945816]))},{...bindings[0],meters:999}];
 for(const b of bad)assert.throws(()=>R.bindEndpoints(o,[b],same));
 assert.throws(()=>R.bindEndpoints(o,[bindings[0],bindings[0]],same));
 const t=structuredClone(o);t.points[0]=g;t.points[2]=g;t.stages[0].from=g;t.stages[5].to=g;
 assert.throws(()=>R.bindEndpoints(t,[{index:0,requested:g,road:g,meters:0,wayId:1}],()=>true));
});
test('actual endpoints exact match; cache and checkpoints retain only verified prefix',async()=>{
 const p=bind(),cache=R.createCache(),calls=[];
 let a=R.createSession(p,{cache,execute:async(s,c)=>{calls.push(s.id);return result(s,c,true)},verify:()=>true});
 const v=await a.resume();assert.equal(v.status,'needs-verification');assert.equal(v.completed,3);assert.match(v.failure.message,/往路・復路/);
 const cp=a.checkpoint();a=R.createSession(p,{cache,checkpoint:cp,execute:async(s,c)=>result(s,c),verify:()=>true});
 const done=await a.resume();assert.equal(done.status,'complete');assert.deepEqual(R.sharedPoints(p,done.results,{complete:true}),[{index:0,road:h},{index:1,road:k}]);
 assert.equal(done.results.length,6);
});
test('base closure mismatch and distance limit are rejected',async()=>{
 const p=bind();const v=await R.createSession(p,{verify:()=>true,execute:async(s,c)=>{const x=result(s,c);if(s.sharedTo===0)x.points[x.points.length-1]=[h[0]+.00001,h[1]];return x}}).resume();
 assert.equal(v.status,'needs-verification');assert.equal(v.completed,5);
 const s=p.stages[0],x=result(s,p.context);x.points[0]=[h[0]+.0005,h[1]];assert.throws(()=>R.checkResult(s,x,p.context),/30m/);
});
test('planning record, baseline and alternative comparisons retain the same actual points',async()=>{
 const p=bind(),snap=await R.createSession(p,{verify:()=>true,execute:async(s,c)=>result(s,c)}).resume();
 const item=D.candidate({...snap,regionalPlan:p},deps);
 const rec=Rec.create(item,deps);assert.deepEqual(rec.stops,[H,K,H]);assert.deepEqual(rec.record.snapshot.regionalPlan.endpointBindings,bindings);
 assert.deepEqual(Rec.decode(Rec.encode(rec.record,deps),deps).candidate.sharedRoadPoints,item.sharedRoadPoints);
 const baseline=Base.plan(item,deps);assert.deepEqual(baseline.stages,p.stages);assert.deepEqual(baseline.endpointBindings,bindings);
 const b=await R.createSession(baseline,{verify:()=>true,execute:async(s,c)=>result(s,c)}).resume();
 assert.ok(Base.audit(item,deps,b).meters>0);
 assert.throws(()=>D.add(D.add(null,item),{...item,sharedRoadPoints:[{index:0,road:H},{index:1,road:k}]}),/実道路接続点/);
 assert.throws(()=>A.adopt(rec.record,b,deps),/走行案内には対応していません/);
 const forged=structuredClone(rec.record);forged.snapshot.regionalPlan.endpointBindings[0].meters++;
 assert.throws(()=>Rec.validate(forged,deps));
});
test('OSM collection returns all user pins, including offsets above 100m; no change to inputs',async()=>{
 const p=original(),way=(id,q,d)=>({type:'way',id,tags:{highway:'residential'},geometry:[{lat:q[0]+d,lon:q[1]-.001},{lat:q[0]+d,lon:q[1]+.001}]});
 const r=await P.inspect(p,{collectBindings:true,sameRegion:same,netFetch:async()=>({ok:true,text:async()=>JSON.stringify({elements:[way(1,H,.0001),way(2,K,.003606)]})})});
 assert.equal(r.status,'bindings');assert.equal(r.bindings.length,2);assert.equal(r.bindings[1].meters,401);assert.deepEqual(p.points,[H,K,H]);
});
