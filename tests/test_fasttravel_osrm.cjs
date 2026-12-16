const {test}=require('node:test'),assert=require('node:assert/strict');
const c=require('../public-brouter-client.js');
const pts=[[34.4,132.45],[34.5,133.2],[34.68,135.8]],coords=pts.map(p=>[p[1],p[0]]);
const step=(type,i,modifier)=>({maneuver:{type,location:coords[i],modifier}});
const fixture=()=>({code:'Ok',waypoints:coords.map(location=>({location})),routes:[{distance:320000,geometry:{type:'LineString',coordinates:coords},legs:[{steps:[step('depart',0),step('arrive',1)]},{steps:[step('depart',1),step('turn',1,'right'),step('arrive',2)]}]}]});
test('watchdog invokes one car fallback only for authorized plain fasttravel',async()=>{
 const calls=[];const mock=async u=>{calls.push(String(u));return calls.length===1?new Response('thread-priority-watchdog',{status:400}):Response.json(fixture())};
 const r=await c.query(pts,2,3,mock,null,null,{allowCarFallback:true});
 assert.equal(calls.length,2);assert.match(calls[1],/routing.openstreetmap.de\/routed-car/);assert.match(r.profile,/OSRM/);assert.deepEqual(r.track.points,pts);assert.match(r.gpx,/<desc>right<\/desc>/);
});
test('no fallback for lower cc, non-default settings, no explicit opt-in, or avoid areas',async()=>{
 for(const [vehicle,mode,opts] of [[2,3,{}],[2,3,{allowCarFallback:true,nogos:[{point:pts[1],radius:100}]}],[2,3,{allowCarFallback:true,alternativeIndex:1}],[1,1,{allowCarFallback:true}]]){
  global.location={href:'https://penta2026.github.io/b_navi/'};let n=0;
  await assert.rejects(c.query(pts,vehicle,mode,async u=>{const s=String(u);if(s.endsWith('.brf'))return new Response('---context:way\n---context:node');if(s.endsWith('/profile'))return new Response('{"id":"custom_test_osrm_guard"}');n++;return new Response('thread-priority-watchdog',{status:400})},null,null,opts),/watchdog/);
  assert.equal(n,1);
 }
});
test('invalid geometry and off-route maneuvers are rejected',()=>{
 let f=fixture();f.waypoints[1].location=[130,30];assert.throws(()=>c.osrmTrack(f,pts),/離れ/);
 f=fixture();f.routes[0].legs[1].steps[1].maneuver.location=[130,30];assert.throws(()=>c.osrmTrack(f,pts),/一致/);
});
test('no second provider retry after failure',async()=>{
 let n=0;await assert.rejects(c.query(pts,2,3,async()=>{n++;return new Response(n===1?'thread-priority-watchdog':'busy',{status:n===1?400:503})},null,null,{allowCarFallback:true}),/OSRM代替も失敗/);assert.equal(n,2);
});
