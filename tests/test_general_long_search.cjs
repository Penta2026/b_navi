const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const c=require('../public-brouter-client.js');
const base=fs.readFileSync(path.join(__dirname,'../profiles/bn_big_general.brf'),'utf8');
const pts=[[34.397,132.459],[34.685,135.804]];
test('long profile modifies global search parameters only, every way and node cost stays identical',()=>{
 const p=c.longGeneralProfile(base);
 assert.equal(p.slice(p.indexOf('---context:way')),base.slice(base.indexOf('---context:way')));
 assert.match(p,/assign pass1coefficient = 2.5/);assert.match(p,/assign pass2coefficient = -1/);
 assert.equal(p.replace('\n# Long-distance search: approximate first pass; no full refinement.\nassign pass1coefficient = 2.5\nassign pass2coefficient = -1',''),base);
 assert.throws(()=>c.longGeneralProfile(p),/安全/);
});
test('use one long-general query with original points, actual cues, no OSRM fallback',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const calls=[];const mock=async(u,o)=>{const s=String(u);calls.push([s,o]);
 if(s.endsWith('.brf'))return new Response(base);
 if(s.endsWith('/profile'))return new Response('{"id":"custom_long_general_test"}');
 return Response.json({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:pts.map(p=>[p[1],p[0]])},properties:{voicehints:[[1,100,0,0,0]],trackLength:400000}}]});
 };
 const result=await c.query(pts,2,1,mock,null,null,{allowLongGeneral:true});
 assert.equal(calls.length,3);assert.equal(calls[1][1].body,c.longGeneralProfile(base));
 assert.equal(new URL(calls[2][0]).searchParams.get('lonlats'),'132.459,34.397|135.804,34.685');
 assert.match(result.profile,/近似探索/);assert.deepEqual(result.track.points,pts);
});
test('no change for shorter trip, lower cc, special or modified routes',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 for(const [points,vehicle,mode,opts] of [[[pts[0],[34.65,133.9]],2,1,{allowLongGeneral:true}],[pts,0,1,{allowLongGeneral:true}],[pts,2,1,{}],[pts,2,1,{allowLongGeneral:true,nogos:[{point:pts[0],radius:100}]}]]){
 const calls=[];const mock=async(u,o)=>{const s=String(u);calls.push([s,o]);if(s.endsWith('.brf'))return new Response(base);if(s.endsWith('/profile'))return new Response('{"id":"custom_normal_general_test"}');return new Response('thread-priority-watchdog',{status:400})};
 await assert.rejects(c.query(points,vehicle,mode,mock,null,null,opts),/watchdog/);
 for(const [url,o] of calls.filter(x=>x[0].endsWith('/profile')))assert.equal(o.body,base);
 }
});

test('reads real BRouter GeoJSON track-length string and keeps voice hints',()=>{
 const data={type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:pts.map(p=>[p[1],p[0]])},properties:{'track-length':'411392',voicehints:[[1,100,0,0,0]]}}]};
 const r=c.trackFromGeoJSON(data);assert.equal(r.meters,411392);assert.equal(r.cues.length,1);
});

const tuning=require('../route-tuning.js'),{uiGeneralSettings}=require('../tools/general_ui_settings.cjs');
test('actual UI standard general settings select lightweight profile with identical compiled way/node costs',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const custom=uiGeneralSettings();
 assert.ok(custom.preferences);assert.equal(tuning.isDefault(custom,2),false);
 const compiled=tuning.tuneProfile(base,custom,2,1);
 const calls=[];const mock=async(u,o)=>{const s=String(u);calls.push([s,o]);
 if(s.endsWith('.brf'))return new Response(base);
 if(s.endsWith('/profile'))return new Response('{"id":"custom_general_ui_default"}');
 return Response.json({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:pts.map(p=>[p[1],p[0]])},properties:{voicehints:[[1,100,0,0,0]],'track-length':'411392'}}]});
 };
 const result=await c.query(pts,'2',1,mock,null,custom,{allowLongGeneral:true,reviewArrival:true,allowCarFallback:true});
 const body=calls[1][1].body;assert.equal(body,c.longGeneralProfile(compiled));
 assert.equal(body.slice(body.indexOf('---context:way')),compiled.slice(compiled.indexOf('---context:way')));
 assert.match(result.profile,/近似探索/);assert.equal(result.track.meters,411392);
});
test('actual UI explicit preferences are not silently lightened or replaced',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const custom=uiGeneralSettings({signalUltra:true});
 let uploaded='';
 await assert.rejects(c.query(pts,2,1,async(u,o)=>{const s=String(u);
 if(s.endsWith('.brf'))return new Response(base);
 if(s.endsWith('/profile')){uploaded=o.body;return new Response('{"id":"custom_general_ui_extra"}')}
 return new Response('thread-priority-watchdog',{status:400});
 },null,custom,{allowLongGeneral:true,reviewArrival:true}),/watchdog/);
 assert.equal(uploaded,tuning.tuneProfile(base,custom,2,1));
 assert.doesNotMatch(uploaded,/assign pass1coefficient = 2.5/);
});
