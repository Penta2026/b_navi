'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const c=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const gates=[[33.975192,130.947495],[33.9705,130.950425],[33.967231,130.952826],[33.959324,130.965791],[33.951447,130.969047]];
function raw(reverse=false,tags='highway=trunk toll=yes'){
 const p=reverse?[...gates].reverse():gates,e=p.at(-1);
 return {type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:p.map(q=>[q[1],q[0]])},properties:{'track-length':3439,voicehints:[],messages:[['Longitude','Latitude','Distance','WayTags','NodeTags'],[Math.round(e[1]*1e6),Math.round(e[0]*1e6),3439,tags,'']]}}]};
}
test('both Dig vehicle classes all styles use fixed general-derived audited tunnel, both directions',async()=>{
 for(const v of [1,2])for(const style of ['smart','adventure','luxury']){
  const key=v===1?'125':'big',source='bn_'+key+'_general',base=fs.readFileSync('profiles/'+source+'.brf','utf8'),custom={preferences:{view:'scenic',ride:'efficient'}};
  const expected=c.longGeneralProfile(c.kanmon125Profile(base).replace('assign costfactor\n','assign costfactor\n    switch not highway=trunk 10000\n').replace('switch highway=trunk|trunk_link '+(v===1?'3.850':'2.050'),'switch highway=trunk|trunk_link 1.010'));
  let posts=0;
  for(const reverse of [false,true]){
   const pair=reverse?[gates.at(-1),gates[0]]:[gates[0],gates.at(-1)];
   const r=await c.query(pair,v,1,async(u,o)=>{
    const s=String(u);if(s.endsWith('.brf')){assert.ok(s.endsWith('/'+source+'.brf'));return new Response(base);}
    if(s.endsWith('/profile')){posts++;assert.equal(o.body,expected);return new Response(JSON.stringify({id:'custom_fixed_'+key+'_'+style}));}
    assert.equal(new URL(u).searchParams.get('lonlats'),pair.map(p=>p[1]+','+p[0]).join('|'));
    return Response.json(raw(reverse));
   },null,custom,{regionalTunnel:true,digStyle:style,allowCarFallback:false});
   assert.equal(r.baseProfile,c.digProfileName(v,style));assert.equal(r.connectorProfile,source+' (audited trunk tunnel only)');assert.equal(r.kanmonAudit.tunnelRows,1);
  }
  assert.equal(posts,1);
 }
});
test('fixed tunnel keeps raw legal audit and no retry after watchdog',async()=>{
 const p=[gates[0],gates.at(-1)],base=fs.readFileSync('profiles/bn_big_general.brf','utf8');
 for(const kind of ['illegal','watchdog']){
  let routes=0;await assert.rejects(c.query(p,2,1,async(u,o)=>{
   const s=String(u);if(s.endsWith('.brf'))return new Response(base);if(s.endsWith('/profile'))return new Response('custom_fixed_guard');
   routes++;return kind==='watchdog'?new Response('thread-priority-watchdog',{status:400}):Response.json(raw(false,'highway=motorway'));
  },null,{preferences:{view:'normal',ride:'efficient'}},{regionalTunnel:true,digStyle:'smart',allowCarFallback:false}),kind==='watchdog'?/watchdog/:/照合/);
  assert.equal(routes,1);
 }
});
test('ordinary Dig road still uses selected scenic BRF',async()=>{
 const base=fs.readFileSync('profiles/bn_big_dig_luxury.brf','utf8'),pair=[[34.2,132.2],[34.3,132.3]];
 let posts=0;await assert.rejects(c.query(pair,2,1,async(u,o)=>{
  const s=String(u);if(s.endsWith('.brf')){assert.ok(s.endsWith('/bn_big_dig_luxury.brf'));return new Response(base);}
  if(s.endsWith('/profile')){posts++;assert.doesNotMatch(o.body,/switch not highway=trunk 10000/);assert.match(o.body,/additive_scenic_bias/);return new Response('custom_dig_road_unchanged');}
  return new Response('thread-priority-watchdog',{status:400});
 },null,{preferences:{view:'scenic',ride:'efficient'}},{regionalRoad:true,digStyle:'luxury',allowCarFallback:false}),/watchdog/);
 assert.equal(posts,1);
});
