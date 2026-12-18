const {test}=require('node:test');const assert=require('node:assert/strict');const A=require('../dig-access.js');const S=require('../shimanami-web-router.js'),B=require('../shimanami-big-router.js');const fs=require('node:fs'),path=require('node:path'),T=require('../route-tuning.js');
test('ordinary Hiroshima road remains eligible, Kanmon and true island trips remain protected',()=>{
 for(const v of [0,1,2]){
  assert.equal(A.check([[34.39,132.45],[34.4,132.46]],v,S,B),true);
  for(const p of [[34.3,133.1],[33.95,130.95]])assert.throws(()=>A.check([[34.39,132.45],p],v,S,B));
  assert.throws(()=>A.check([[33.85,130.95],[34.1,130.95]],v,S,B,{track:true}));
  if(v<2)assert.throws(()=>A.check([[33.9,133.1],[34.5,133.1]],v,S,B,{track:true}));
 }
});
test('large SMART mainland transit towards Kojima is not blocked by Shimanami rectangle',async()=>{
 const start=[34.39,132.45],kojima=[34.46,133.8],stops=[start,kojima,start];
 const outward=[start,[34.34,132.91],[34.4,133.08],[34.405,133.193],[34.45,133.26],[34.49,133.36],kojima];
 const track={points:[...outward,[34.48,133.36],[34.42,133.18],[34.42,133.02],[34.4,132.88],start],cues:[]};
 assert.equal(B.potential(stops,2),false);
 assert.equal(A.check(stops,2,S,B),true);
 assert.equal(A.check(track.points,2,S,B,{track:true}),true);
 const C=require('../dig-loop-core.js'),D=require('../dig-ride.js');
 const result=await C.generate({points:stops,vehicle:2,style:'smart',query:async(p,v,style)=>{assert.equal(v,2);assert.equal(style,'smart');A.check(p,v,S,B);A.check(track.points,v,S,B,{track:true});return {track}}});
 assert.ok(result.candidates.length);
 const chosen=result.candidates[0],restored=D.validate({version:1,vehicle:2,style:'smart',stops,baselineMeters:result.baseline.meters,track:chosen.track},(p,v,track)=>A.check(p,v,S,B,{track}));
 assert.deepEqual(restored.stops,stops);
});
test('large ordinary road points near Onomichi and on the same island are permitted',()=>{
 for(const p of [[[34.404838,133.193008],[34.4,133.08]],[[34.29,133.095],[34.285,133.09]],[[34.404838,133.193008],[34.389,133.2]]]){
  assert.equal(B.potential(p,2),false);
  assert.equal(A.check(p,2,S,B),true);
  assert.equal(A.check(p,2,S,B,{track:true}),true);
 }
});
test('all six bridge span midpoints still reject unexpected crossings in returned large-bike tracks',()=>{
 const vm=require('node:vm');
 const geometry=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../shimanami-geometry.js'),'utf8')+'\nBNaviShimanamiGeometry;');
 for(const b of geometry.bridges){
  const a=Array.from(b.directions.forward[0].points.at(-1)),z=Array.from(b.directions.forward[1].points[0]);
  for(const pts of [[a,z],[z,a]])assert.throws(()=>A.check(pts,2,S,B,{track:true}),/橋区間/);
 }
 const trip=[[34.404838,133.193008],[34.29,133.095],[34.404838,133.193008]];
 assert.equal(B.potential(trip,2),true);
 assert.throws(()=>A.check(trip,2,S,B),/専用ディグ計算/);
});
test('all option combinations preserve restricted path, motorway, toll, node and one-way rules',()=>{for(const [i,v] of ['50','125','big'].entries())for(const style of ['smart','adventure','luxury']){const p=fs.readFileSync(path.join(__dirname,'../profiles/bn_'+v+'_dig_'+style+'.brf'),'utf8');for(const view of ['normal','scenic','distance'])for(const ride of ['normal','cruise','efficient'])for(const mask of Array.from({length:8},(_,j)=>j)){const x=T.tuneDigPreferences(p,{view,ride,backroad:!!(mask&1),coast:!!(mask&2),signalUltra:!!(mask&4)},i,style);assert.match(x,/switch motorroad=yes 10000/);assert.match(x,/switch toll=yes 10000/);assert.match(x,/switch highway=motorway(?:\|motorway_link)? 10000/);assert.match(x,/switch access=no\|private 10000/);assert.match(x,/switch motorcycle=no\|private 10000/);assert.match(x,/switch route=ferry 10000/);assert.match(x,/assign considerTurnRestrictions = true/);assert.match(x,/switch oneway=-1 10000 0/);if(i<2)assert.match(x,/switch highway=path\|cycleway 10000/);else assert.match(x,/switch highway=footway\|pedestrian\|cycleway\|steps\|path/);}}});
