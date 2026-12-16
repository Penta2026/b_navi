const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const c=require('../public-brouter-client.js'),t=require('../route-tuning.js'),{uiGeneralSettings}=require('../tools/general_ui_settings.cjs');
const base=fs.readFileSync(path.join(__dirname,'../profiles/bn_125_general.brf'),'utf8');
const S=[34.397,132.459],G=[33.5902,130.4017],N=[33.975192,130.947495],M=[33.967231,130.952826],Q=[33.951447,130.969047];
const pts=[S,N,[33.9705,130.950425],M,[33.959324,130.965791],Q,G];
function fixture(reverse=false){
 const points=reverse?[...pts].reverse():pts,ends=reverse?[Q,N,S]:[N,Q,G];
 const rows=[['Longitude','Latitude','Distance','WayTags','NodeTags'],...ends.map((p,i)=>[String(Math.round(p[1]*1e6)),String(Math.round(p[0]*1e6)),String([170000,3439,130000][i]),i===1?'highway=trunk toll=yes':'highway=tertiary',''])];
 return {type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':'303439',voicehints:[[2,2,0,0,0]],messages:rows}}]};
}
test('candidate BRF retains all other original 125cc road expressions and toll detection',()=>{
 const compiled=t.tuneProfile(base,uiGeneralSettings(null,false,1),1,1);
 const p=c.kanmon125Profile(compiled);
 assert.equal(p.replace('    switch and toll=yes not highway=trunk 10000','    switch toll=yes 10000'),compiled);
 assert.match(p,/switch highway=motorway 10000/);assert.match(p,/switch motorroad=yes 10000/);
});
test('audit one actual tunnel both directions; reject outside toll, motorway, absent coverage and repeat',()=>{
 for(const rev of [false,true]){
  const f=fixture(rev),tr=c.trackFromGeoJSON(f);
  assert.deepEqual(c.auditKanmon125(f,tr,rev?[G,S]:[S,G]),{rows:3,tollRows:1,tunnelRows:1});
 }
 for(const kind of ['otherToll','motorway','missing','repeat','short']){
  const f=fixture(),p=f.features[0].properties;
  if(kind==='otherToll')p.messages[1][3]='highway=trunk toll=yes';
  if(kind==='motorway')p.messages[2][3]='highway=motorway';
  if(kind==='missing')p.messages=[];
  if(kind==='repeat')f.features[0].geometry.coordinates=[...f.features[0].geometry.coordinates,...f.features[0].geometry.coordinates];
  if(kind==='short')p.messages[2][2]='100';
  assert.throws(()=>c.auditKanmon125(f,c.trackFromGeoJSON(f),[S,G]),/照合/);
 }
});
test('actual 125cc UI long crossing uses audited candidate and never OSRM',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const custom=uiGeneralSettings(null,false,1),calls=[];
 const mock=async(u,o)=>{const s=String(u);calls.push([s,o]);if(s.endsWith('.brf'))return new Response(base);if(s.endsWith('/profile'))return new Response('{"id":"custom_kanmon125_audit"}');return Response.json(fixture())};
 const r=await c.query([S,G],1,1,mock,null,custom,{allowLongGeneral:true,reviewArrival:true,allowCarFallback:true});
 assert.equal(calls.length,3);assert.equal(calls[1][1].body,c.longGeneralProfile(c.kanmon125Profile(t.tuneProfile(base,custom,1,1))));
 assert.match(r.profile,/関門トンネル車道照合/);assert.equal(r.kanmonAudit.tunnelRows,1);
});
test('same-island and 50cc searches do not get toll exception',async()=>{
 assert.equal(c.kanmon125Potential([S,[34.2,131.5]]),false);
 global.location={href:'https://penta2026.github.io/b_navi/'};
 for(const [points,v] of [[[S,[35.4,135.8]],1],[[S,G],0]]){
  const calls=[];await assert.rejects(c.query(points,v,1,async(u,o)=>{const s=String(u);if(s.endsWith('.brf'))return new Response(base);if(s.endsWith('/profile')){calls.push(o.body);return new Response('{"id":"custom_kanmon_guard_123"}')}return new Response('thread-priority-watchdog',{status:400})},null,null,{allowLongGeneral:true}),/watchdog/);
  assert.equal(calls.length,1);assert.match(calls[0],/switch toll=yes 10000/);
 }
});

test('126cc ordinary crossing preserves motorway and motorroad gates',()=>{
 const big=fs.readFileSync(path.join(__dirname,'../profiles/bn_big_general.brf'),'utf8');
 const p=c.kanmon125Profile(big);assert.match(p,/switch highway=motorway\|motorway_link 10000/);
 assert.equal(p.replace('    switch and toll=yes not highway=trunk 10000','    switch toll=yes 10000'),big);
});
test('50cc road audit refuses motorways, toll and vehicle tunnel',()=>{
 const f=fixture();assert.throws(()=>c.auditPushRoad(f,c.trackFromGeoJSON(f)),/確認できません/);
});
test('50cc push route composes two separate GPX and one non-riding reference',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const b=fs.readFileSync(path.join(__dirname,'../profiles/bn_50_general.brf'),'utf8');
 const req=[];
 const r=await c.queryKanmonPush([S,G],async(u,o)=>{
  const url=String(u);
  if(url.endsWith('.brf'))return new Response(b);
  if(url.endsWith('/profile')){assert.match(o.body,/switch toll=yes 10000/);return new Response('{"id":"custom_push_mock"}');}
  const pair=new URL(url).searchParams.get('lonlats').split('|').map(v=>v.split(',').map(Number).reverse());req.push(pair);
  const end=pair[1],row=[String(Math.round(end[1]*1e6)),String(Math.round(end[0]*1e6)),'150000','highway=tertiary',''];
  return Response.json({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:pair.map(p=>[p[1],p[0]])},properties:{'track-length':'150000',messages:[['Longitude','Latitude','Distance','WayTags','NodeTags'],row],voicehints:[[1,100,0,0,0]]}}]});
 });
 assert.equal(req.length,2);assert.equal(r.legs.length,2);assert.equal(r.walk.length,4);assert.notEqual(r.legs[0].gpx,r.legs[1].gpx);
});
test('app separates pedestrian reference from road GPX and pauses road guidance',()=>{
 const a=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 assert.match(a,/routeView\('kanmon50',\[roads\[0\],walk,roads\[1\]\],null/);
 assert.match(a,/state\.routeType==='kanmon50'&&\(state\.awaitingBridge\|\|state\.islandIndex!==1\)/);
 assert.match(a,/エンジンを止めて押し歩き/);
});

test('large bike tunnel search adds verified vehicle portal stops, not the pedestrian path',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const big=fs.readFileSync(path.join(__dirname,'../profiles/bn_big_general.brf'),'utf8'),calls=[];
 const r=await c.query([S,G],2,1,async(u,o)=>{
  const s=String(u);if(s.endsWith('.brf'))return new Response(big);
  if(s.endsWith('/profile'))return new Response('{"id":"custom_big_kanmon_via"}');
  calls.push(new URL(u).searchParams.get('lonlats'));return Response.json(fixture());
 },null,uiGeneralSettings(null,false,2),{allowLongGeneral:true});
 assert.equal(calls[0],[S,N,Q,G].map(p=>p[1]+','+p[0]).join('|'));
 assert.equal(r.kanmonAudit.tunnelRows,1);
});
