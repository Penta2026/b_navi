'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),C=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
test('all three general derivatives change only four soft road weights',()=>{
 for(const v of [0,1,2]){
  const src=fs.readFileSync('profiles/'+C.profileName(v,1)+'.brf','utf8'),out=C.stableBasicProfile(src);
  const strip=s=>s.replace(/^(\s*switch highway=(trunk|primary|secondary|tertiary)\|\2_link )([\d.]+)$/gm,'$1VALUE');
  assert.equal(strip(out),strip(src));
  for(const [k,n] of Object.entries({trunk:'1.050',primary:'1.100',secondary:'1.150',tertiary:'1.200'}))assert.ok(out.includes('switch highway='+k+'|'+k+'_link '+n));
  assert.match(out,/switch route=ferry 10000/);assert.match(out,/assign againstOneway/);
 }
});
test('basic road requests use only public BRouter, light derivative, no generic HTTP400 retry',async()=>{
 const src=fs.readFileSync('profiles/bn_125_general.brf','utf8'),calls=[],points=[[34.4,132.45],[34.41,132.46]];
 await assert.rejects(C.query(points,1,1,async(u,o)=>{
  calls.push(String(u));
  if(String(u).endsWith('.brf'))return new Response(src);
  if(String(u).endsWith('/profile')){assert.equal(o.body,C.longGeneralProfile(C.stableBasicProfile(src)));return Response.json({id:'custom_public_basic18'});}
  return new Response('invalid route',{status:400});
 },null,null,{regionalRoad:true,stableBaseRoad:true,allowCarFallback:false}),/HTTP 400/);
 assert.equal(calls.length,3);assert.ok(calls.slice(1).every(s=>s.startsWith('https://brouter.de/brouter')));
 await assert.rejects(C.query(points,1,1,fetch,null,null,{regionalRoad:true,stableBaseRoad:true,digStyle:'luxury'}),/軽量計算条件不正/);
});
test('deployment contains no dedicated runtime or installer',()=>{
 for(const p of ['tools/private_brouter.py','start-private-brouter.cmd','.github/workflows/private-routing-engine.yml'])assert.equal(fs.existsSync(p),false);
 assert.equal(C.SERVER,'https://brouter.de/brouter');
 assert.match(fs.readFileSync('regional-kanmon.js','utf8'),/stableBaseline&&context.journey==='guide'&&stage.kind==='road'\)opts.stableBaseRoad=true/);
});
