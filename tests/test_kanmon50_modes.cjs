const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const t=require('../route-tuning.js'),{uiGeneralSettings}=require('../tools/general_ui_settings.cjs');
const start=[34.397,132.459],goal=[33.883,130.875],header=['Longitude','Latitude','Distance','WayTags','NodeTags'];
const fresh=()=>{delete require.cache[require.resolve('../public-brouter-client.js')];return require('../public-brouter-client.js')};
test('50cc each guide mode and extra settings preserve selected BRF, two roads and separate walking',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 for(const mode of [0,1,2])for(const reverse of [false,true]){
  const c=fresh(),calls=[],opts={preferences:t.normalizePreferences({backroad:true,view:'scenic',coast:true})};
  const base=fs.readFileSync(path.join(__dirname,'../profiles',c.profileName(0,mode)+'.brf'),'utf8');
  const result=await c.queryKanmonPush(reverse?[goal,start]:[start,goal],async(u,o)=>{
   const s=String(u);calls.push([s,o]);if(s.endsWith('.brf'))return new Response(base);
   if(s.endsWith('/profile'))return new Response('{"id":"custom_kanmon_mode_fixture"}');
   const pair=new URL(s).searchParams.get('lonlats').split('|').map(x=>x.split(',').map(Number).reverse()),end=pair[1];
   return Response.json({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:pair.map(p=>[p[1],p[0]])},properties:{'track-length':'12000',messages:[header,[Math.round(end[1]*1e6),Math.round(end[0]*1e6),12000,'highway=tertiary','']],voicehints:[[1,100,0,0,0]]}}]});
  },null,opts,()=>true,mode);
  assert.equal(calls.length,4);assert.ok(calls[0][0].endsWith(c.profileName(0,mode)+'.brf'));
  assert.equal(calls[1][1].body,c.longGeneralProfile(t.tuneProfile(base,opts,0,mode)));
  assert.match(calls[1][1].body,/switch toll=yes 10000/);assert.match(calls[1][1].body,/switch motorroad=yes 10000/);
  assert.equal(result.legs.length,2);assert.equal(result.walk.length,4);
  assert.deepEqual(result.legs[0].track.points[0],reverse?goal:start);
  assert.deepEqual(result.legs[1].track.points.at(-1),reverse?start:goal);
 }
});
test('failed first human-tunnel road reports stage and never submits second leg',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const c=fresh();let queries=0;
 await assert.rejects(c.queryKanmonPush([start,goal],async u=>{const s=String(u);if(s.endsWith('.brf'))return new Response(fs.readFileSync('profiles/bn_50_explore.brf','utf8'));if(s.endsWith('/profile'))return new Response('{"id":"custom_push_failure"}');queries++;return new Response('operation killed by thread-priority-watchdog after 0 seconds',{status:400})},null,null,()=>true,2),e=>e.code==='BROUTER_WATCHDOG'&&/道路区間 1\/2/.test(e.message));
 assert.equal(queries,1);
});
test('actual guide dispatcher accepts all 50 modes and does not silently fall through',()=>{
 const a=fs.readFileSync('app.js','utf8');
 assert.match(a,/if\(state.activeRoutingVehicle===0&&\[0,1,2\]\.includes\(state.activeRoutingMode\)&&BNaviPublicBrouter.kanmon125Potential\(points\)\)\{\s*await calculateKanmonPush/);
 assert.match(a,/state.activeRouteTuning,\(\)=>version===routePlanVersion,state.activeRoutingMode/);
});
