'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../public-brouter-client.js'),T=require('../route-tuning.js'),IC=require('../regional-ic.js'),P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),S=require('../regional-stage-runner.js'),A=require('../regional-kanmon.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const src=fs.readFileSync('profiles/bn_big_fasttravel_priority.brf','utf8');
const opts={preferences:{view:'normal',ride:'cruise',cruiseWidth:'onehalf',backroad:true,coast:false,signalUltra:false}};
const dir='honshu-to-kyushu',ref=IC.reference(dir),H=[34.397,132.459],K=[31.2528,130.6331],pair=[ref.exit,K];
const raw=(points,tags='highway=motorway toll=yes',node='',meters=320000)=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':meters,voicehints:[],messages:[['Longitude','Latitude','Distance','WayTags','NodeTags'],[Math.round(points.at(-1)[1]*1e6),Math.round(points.at(-1)[0]*1e6),meters,tags,node]]}}]});
test('Kanmon Fasttravel sides preserve tuned costs and hard access gates, permit motorway and toll only in special derivative',()=>{
 const tuned=T.tuneProfile(src,opts,2,3),ordinary=C.regionalFasttravelProfile(tuned),fast=C.regionalFasttravelProfile(tuned,false,true);
 assert.match(ordinary,/if highway=motorway\|motorway_link then 10000/);
 assert.match(ordinary,/else if toll=yes then 10000/);
 assert.doesNotMatch(fast,/if highway=motorway\|motorway_link then 10000|else if toll=yes then 10000|else if motorroad=yes then 10000|switch barrier=toll_booth 1000000/);
 for(const s of [ordinary,fast]){assert.match(s,/motorcycle=no\|private/);assert.match(s,/route=ferry then 10000/);assert.match(s,/considerTurnRestrictions = true/);assert.match(s,/assign isbadoneway/);}
 const soft=s=>s.slice(s.indexOf('assign fasttravel_road_penalty ='),s.indexOf('assign costfactor ='));
 assert.equal(soft(fast),soft(tuned));assert.match(fast,/assign pass1coefficient    = 2\.5/);assert.match(fast,/assign pass2coefficient = -1/);assert.doesNotMatch(ordinary,/assign pass2coefficient/);
 assert.throws(()=>C.regionalFasttravelProfile(tuned,true,true));
});
test('highway side audit accepts tolls for big bikes only, rejects access and extra crossings including sparse segments',()=>{
 const r=raw(pair),t=C.trackFromGeoJSON(r);assert.equal(C.auditRegionalRoad(r,t,2,true).fastRoad,true);
 assert.throws(()=>C.auditRegionalRoad(r,t,2));assert.throws(()=>C.auditRegionalRoad(r,t,1,true));
 for(const bad of ['highway=motorway motorcycle=no','highway=primary route=ferry','highway=construction','highway=motorway access=private']){
  const r=raw(pair,bad);assert.throws(()=>C.auditRegionalRoad(r,C.trackFromGeoJSON(r),2,true));
 }
 const b=raw(pair,'highway=motorway','barrier=bollard');assert.throws(()=>C.auditRegionalRoad(b,C.trackFromGeoJSON(b),2,true));
 const crosses=[ref.entry,ref.exit],c=raw(crosses);assert.throws(()=>C.auditRegionalRoad(c,C.trackFromGeoJSON(c),2,true));
 for(const {point:g} of C.fastRoadNoGos()){
  const x=raw([[g[0]+.006,g[1]],[g[0]-.006,g[1]]]);assert.throws(()=>C.auditRegionalRoad(x,C.trackFromGeoJSON(x),2,true));
 }
});
test('actual fast side query uses public custom motorcycle profile and both crossing guards, no car fallback',async()=>{
 const calls=[];const r=await C.query(pair,2,3,async(u,o)=>{
  const url=new URL(u);calls.push(url);
  if(url.pathname.endsWith('.brf')){assert.match(url.pathname,/bn_big_fasttravel_priority\.brf$/);return new Response(src);}
  if(url.pathname.endsWith('/profile')){assert.equal(o.body,C.regionalFasttravelProfile(T.tuneProfile(src,opts,2,3),false,true));return Response.json({id:'custom_fast_side_test'});}
  assert.equal(url.searchParams.get('profile'),'custom_fast_side_test');
  const guards=url.searchParams.get('nogos').split('|');assert.equal(guards.length,4);
  assert.ok(guards.includes('130.500000,32.500000,100'));
  for(const n of C.fastRoadNoGos())assert.ok(guards.includes(n.point[1].toFixed(6)+','+n.point[0].toFixed(6)+',200'));
  return Response.json(raw(pair));
 },null,opts,{regionalRoad:true,regionalFastRoad:'departure',nogos:[{point:[32.5,130.5],radius:100}],allowCarFallback:false});
 assert.equal(r.regionalRoadAudit.fastRoad,true);assert.equal(calls.length,3);
 for(const [q,v,m,o] of [[pair,1,1,{regionalRoad:true,regionalFastRoad:'departure'}],[pair,2,1,{regionalRoad:true,regionalFastRoad:'departure'}],[[H,K],2,3,{regionalRoad:true,regionalFastRoad:'departure'}],[pair,2,3,{regionalRoad:true,regionalFastRoad:'approach'}],[pair,2,3,{regionalRoad:true,regionalFastRoad:'departure',allowCarFallback:true}]]){
  await assert.rejects(C.query(q,v,m,async()=>{throw Error('unexpected network')},null,opts,o),/条件.*不正/);
 }
});
test('guide adapter selects fast sides only on authorized Kanmon highway; watchdog stops without another request',async()=>{
 const catalogue=G.createCatalogue(require('../data/regional_gateways.json')),spec={points:[H,K],regions:['honshu','kyushu'],vehicle:2,journey:'guide',style:'fasttravel_priority',options:{custom:opts,request:{}},ferryPolicy:'avoid',highwayPolicy:'ask',profileRevision:'fast-side-test',adapterRevision:'phase3-ic-preview-v5',catalogue,enableKanmonIC:true};
 const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-highway')]));
 const plan=S.compile({...spec,selection,approvals:['kanmon-highway']});
 assert.equal(plan.executable,true);assert.equal(plan.stages.length,3);let calls=[];
 const q=async(points,v,m,net,progress,custom,o)=>{
  calls.push(o);assert.equal(v,2);assert.equal(m,3);assert.deepEqual(custom,opts);
  if(o.regionalIC)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});
  const e=raw(points),track=C.trackFromGeoJSON(e);return {baseProfile:C.profileName(v,m),regionalEvidence:e,track,gpx:C.gpxFromTrack(track,'test')};
 };
 const a=await A.create(plan,{query:q}).resume();
 assert.equal(a.completed,1,a.failure?.message);assert.equal(a.status,'service-paused');
 assert.equal(calls.length,2);assert.equal(calls[0].regionalFastRoad,'approach');assert.equal(calls[1].regionalFastRoad,undefined);assert.equal(calls[1].regionalIC,dir);
});
