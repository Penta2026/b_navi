const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),P=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),R=require('../regional-stage-runner.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js');
const ferry=F.createCatalogue(require('../data/ferry_catalogue.json')),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),ferry),audits=require('../data/ferry_port_road_audit.json');
const ctx=vm.createContext({BNaviAndroidApproaches:require('../android-approaches.js')});vm.runInContext(fs.readFileSync('shimanami-geometry.js','utf8'),ctx);
const deps={ferry,ports,audits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json'),geometry:JSON.parse(vm.runInContext('JSON.stringify(BNaviShimanamiGeometry)',ctx)),refs:require('../shimanami-bridge-references.js')};
const H=[34.397,132.459],M=[33.84,132.77],O=[34.665,133.93],T=[34.34,134.05],E=[34.69,135.5],A=[34.35,134.85];
const spec=(points,vehicle=1,journey='guide',style=journey==='dig'?'luxury':'general')=>({points,vehicle,journey,style});
function pick(s,ids){const p=U.prepare(s,ferry,B,deps,S);return U.choose(p,p.legs.map((l,i)=>ids[i]==='road'?'road':l.candidates.find(c=>c.legs[0].routeId===ids[i]).id));}

const L=require('../dig-loop-core.js'),client=require('../public-brouter-client.js'),Guidance=require('../regional-ferry-guidance.js');
const binding=(q,index)=>{const road=[Number((q[0]+.0001).toFixed(6)),q[1]];return {index,requested:q,road,meters:Math.round(L.meters(q,road)),wayId:index+1}};
const bindings=[binding(H,0),binding(M,1)];
function raw(points,meters){return {type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':meters,voicehints:[],messages:[['Longitude','Latitude','WayTags','NodeTags','Distance'],[Math.round(points.at(-1)[1]*1e6),Math.round(points.at(-1)[0]*1e6),'highway=residential','',meters]]}}]};}
const mockQuery=async(points,v,mode,net,progress,custom,opts)=>{
 const meters=Math.max(100,Math.round(L.meters(points[0],points.at(-1)))),e=raw(points,meters),track=client.trackFromGeoJSON(e),baseProfile=opts.digStyle?client.digProfileName(v,opts.digStyle):client.profileName(v,mode);
 return {track,baseProfile,regionalEvidence:e,gpx:client.gpxFromTrack(track,baseProfile)};
};
test('ferry Dig uses approved bindings before routing; pins and all port directions preserved',async()=>{
 const s=spec([H,M,H],1,'dig'),selection=pick(s,['hiroshima-matsuyama','hiroshima-matsuyama']),original=J.compile(s,selection,deps);
 let pre=0,queries=0;
 const out=await J.calculate(s,selection,deps,{preflight:async(p,o)=>{pre++;assert.equal(queries,0);assert.equal(o.collectBindings,true);assert.deepEqual(p,original);return bindings;},query:async(...args)=>{queries++;return mockQuery(...args)}});
 assert.equal(pre,1);assert.equal(queries,8);assert.deepEqual(out.plan.points,s.points);assert.deepEqual(out.plan.endpointBindings,bindings);
 assert.deepEqual(out.plan.stages.filter(x=>x.kind==='ferry'),original.stages.filter(x=>x.kind==='ferry'));
 for(const [i,st] of out.plan.stages.entries())for(const side of ['from','to'])if(st['port'+(side==='from'?'From':'To')])assert.deepEqual(st[side],original.stages[i][side]);
 assert.equal(out.candidates.length,1);const item=out.candidates[0];assert.deepEqual(item.sharedRoadPoints,out.baseline.sharedRoadPoints);
 assert.deepEqual(out.baselinePlan.endpointBindings,bindings);assert.equal(item.closureMeters,0);assert.ok(item.events.every(x=>x.kind==='ferry'));
 const record=J.record(out,item,deps).record,restored=J.decode(J.encode(record,deps),deps);
 assert.deepEqual(restored.record.plan.points,s.points);assert.deepEqual(restored.item.sharedRoadPoints,item.sharedRoadPoints);
 assert.throws(()=>Guidance.create(record,deps),/走行案内には対応していません/);
 const tampered=structuredClone(record);tampered.plan.endpointBindings[0].meters++;assert.throws(()=>J.validateRecord(tampered,deps));
 const extra=await J.additional(out,deps,1,{query:mockQuery});assert.deepEqual(extra.plan.endpointBindings,bindings);assert.ok(extra.attempted.includes(1));
});
test('ferry actual endpoint mismatch on return or baseline fails instead of silently joining',async()=>{
 const s=spec([H,M,H],1,'dig'),selection=pick(s,['hiroshima-matsuyama','hiroshima-matsuyama']);
 let n=0;const mismatch=async(...args)=>{
  const [pts]=args;n++;const p=pts.map(x=>x.slice());if(n===3)p[0][0]+=.00001;return mockQuery(p,...args.slice(1));
 };
 await assert.rejects(J.calculate(s,selection,deps,{preflight:async()=>bindings,query:mismatch}),/往路・復路/);
 const altered=async(...args)=>{const p=args[0].map(x=>x.slice());if(!args[6].digStyle)for(const q of p)if(bindings.some(b=>JSON.stringify(b.road)===JSON.stringify(q)))q[0]+=.00001;return mockQuery(p,...args.slice(1));};
 await assert.rejects(J.calculate(s,selection,deps,{preflight:async()=>bindings,query:altered}),/一般基準・候補間/);
});
test('mixed ferry/moped bridge plan keeps reference seams and R317 forced via points',()=>{
 for(const v of [0,1,2]){
  const s=spec([H,M,H],v,'dig'),p=J.compile(s,pick(s,['road','hiroshima-matsuyama']),deps),q=J.bind(p,bindings);
  assert.deepEqual(q.stages.filter(x=>x.kind!=='road'),p.stages.filter(x=>x.kind!=='road'));
  for(const [i,st] of q.stages.entries())if(st.mopedStage){assert.deepEqual(st.mopedStage.via,p.stages[i].mopedStage.via);assert.deepEqual(st.mopedStage.from,st.from);assert.deepEqual(st.mopedStage.to,st.to);}
 }
});
test('standalone E30/E28/E76 bridge Dig retains direction-specific highway gates and shared pins',()=>{
 for(const [a,b,key] of [[O,T,'seto'],[E,[34.07,134.55],'akashi'],[H,M,'e76']]){
  const api=require('../regional-'+key+'.js'),p=api.compile({points:[a,b,a],regions:['honshu','shikoku','honshu'],vehicle:2,journey:'dig',style:'luxury',data:deps[key]});
  const q=R.bindEndpoints(p,[binding(a,0),binding(b,1)],(x,y)=>S.mainland(x)===S.mainland(y));
  assert.deepEqual(q.stages.filter(x=>x.kind==='highway'),p.stages.filter(x=>x.kind==='highway'));assert.deepEqual(q.points,p.points);
  assert.equal(q.stages.filter(x=>x.sharedFrom!==undefined).length,2);assert.equal(q.stages.filter(x=>x.sharedTo!==undefined).length,2);
 }
});
test('new ferry assets and preflight wiring are consistent',()=>{
 const a=fs.readFileSync('app.js','utf8'),h=fs.readFileSync('index.html','utf8'),w=fs.readFileSync('sw.js','utf8');
 assert.match(a,/ferryJourney\(\{points,\.\.\.profile,journey:'dig'/);
 assert.match(a,/if\(!result\.plan\.endpointBindings&&!result\.plan\.stages\.some\(/);
 for(const name of ['regional-ferry-journey.js','regional-ferry-guidance.js']){const v=h.match(new RegExp(name.replace(/\./g,'\\.')+'\\?v=([^"]+)"'))[1];assert.ok(w.includes(name+'?v='+v+'"'));}
});
