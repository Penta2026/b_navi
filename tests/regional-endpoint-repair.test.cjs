'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const m=require('../regional-endpoint-repair.js'),client=require('../public-brouter-client.js');
const H=[34.397,132.459],K=[33.59,130.4],G=[33.951447,130.969047],S=[33.593606,130.4],M=[33.595,130.41];
const stage={id:'s3',leg:1,kind:'road',from:G,to:K,gateRole:'departure',crossingId:'kanmon-road',referenceOnly:true};
const plan={context:{vehicle:2,journey:'dig',profile:'bn_big_smart'},points:[H,K,H]};
function raw(points,meters,tags='highway=residential'){
 return {type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':meters,voicehints:[[1,2,0,0,0]],messages:[['Longitude','Latitude','WayTags','NodeTags','Distance'],[Math.round(points.at(-1)[1]*1e6),Math.round(points.at(-1)[0]*1e6),tags,'',meters]]}}]};
}
const core=raw([G,M,S],70000),local=raw([S,[33.592,130.401],K],550);
const err=()=>Object.assign(Error('401m mismatch'),{code:'BROUTER_ENDPOINT_MISMATCH',endpointEvidence:core});
const result=(r,profile='bn_big_general')=>({baseProfile:profile,regionalEvidence:r,track:client.trackFromGeoJSON(r)});
test('401m: preserve Dig raw road, add only general-BRF local connector, no pin changes',async()=>{
 const calls=[],original=structuredClone(plan);
 const v=await m.repair(plan,stage,err(),{query:async(...args)=>{calls.push(args);return result(local)}});
 assert.deepEqual(calls[0][0],[S,K]);assert.equal(calls[0][1],2);assert.equal(calls[0][2],1);assert.equal(calls[0][5],null);assert.deepEqual(calls[0][6],{regionalRoad:true,allowCarFallback:false,reviewArrival:false,alternativeIndex:0});
 assert.equal(calls.length,1);assert.equal(v.meters,70550);assert.equal(v.points.length,5);assert.deepEqual(v.points.at(-1),K);assert.deepEqual(plan,original);assert.equal(v.evidence.parts[0].profile,'bn_big_smart');assert.deepEqual(m.track(plan,stage,v).points,v.points);
});
test('reject disjoint seam, prohibited road, long local detour, bad BRF, and fixed gate',async()=>{
 for(const r of [result(raw([[33.593607,130.4],K],550)),result(raw([S,K],550,'highway=motorway')),result(raw([S,K],2501)),result(local,'bn_big_luxury')]){
  await assert.rejects(m.repair(plan,stage,err(),{query:async()=>r}),/401m mismatch/);
 }
 let calls=0;await assert.rejects(m.repair(plan,{...stage,gateRole:'approach'},err(),{query:async()=>{calls++;return result(local)}}),/401m mismatch/);assert.equal(calls,0);
});
test('watchdog and cancellation do not retry or reuse rejected result',async()=>{
 let calls=0;await assert.rejects(m.repair(plan,stage,err(),{query:async()=>{calls++;throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'})}}),/watchdog/);assert.equal(calls,1);
 let current=true;await assert.rejects(m.repair(plan,stage,err(),{isCurrent:()=>current,query:async()=>{current=false;return result(local)}}),/計算条件が変更/);
});
test('tampered composite evidence rejected on restore',async()=>{
 const v=await m.repair(plan,stage,err(),{query:async()=>result(local)});
 const x=structuredClone(v);x.evidence.parts[1].raw.features[0].properties.messages[1][2]='highway=footway';
 assert.throws(()=>m.track(plan,stage,x));
 const y=structuredClone(v);y.meters++;assert.throws(()=>m.track(plan,stage,y));
 const z=structuredClone(v);z.evidence.parts[1].profile='bn_big_smart';assert.throws(()=>m.track(plan,stage,z));
});
test('two mismatched user ends get separate serial general connectors, both exact joins',async()=>{
 const A=[34.1,131.1],B=[34.2,131.2],a=[34.103606,131.1],b=[34.203606,131.2],p={...plan,points:[A,B,A]},st={kind:'road',from:A,to:B};
 const e=Object.assign(Error('mismatch'),{code:'BROUTER_ENDPOINT_MISMATCH',endpointEvidence:raw([a,[34.15,131.15],b],20000)});
 let active=0,calls=[];const v=await m.repair(p,st,e,{query:async(pair)=>{calls.push(pair);assert.equal(++active,1);await Promise.resolve();active--;return result(raw(pair,500))}});
 assert.deepEqual(calls,[[A,a],[b,B]]);assert.deepEqual(v.evidence.parts.map(x=>x.role),['from','core','to']);assert.equal(v.meters,21000);
});
test('UI and record paths maintain planning-only restriction and audit',()=>{
 const read=p=>fs.readFileSync(p,'utf8');
 assert.match(read('regional-kanmon.js'),/repair\.track\(compiled,stage,result\)/);
 assert.match(read('regional-dig.js'),/repair\.track\(p,st,r\)/);
 assert.match(read('regional-dig-record.js'),/repair\.track\(rebuilt,stage,result\)/);
 assert.match(read('regional-dig-adoption.js'),/if\(v\.candidate\.endpointRepaired\)throw/);
 const v=read('index.html').match(/regional-endpoint-repair\.js\?v=([^"]+)"/)[1];assert.ok(read('sw.js').includes('regional-endpoint-repair.js?v='+v+'"'));
});
