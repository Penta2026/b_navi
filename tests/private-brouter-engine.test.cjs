'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('public-brouter-client.js','utf8');
const create=href=>{const ctx={location:new URL(href),URL,Response,AbortSignal,fetch:global.fetch,setTimeout,Date,console,module:{exports:{}}};vm.runInNewContext(code,ctx);return ctx.module.exports};
const points=[[34.4,132.45],[34.41,132.46]];
test('dedicated origin routes BRF and GeoJSON only through loopback; public origin unchanged',async()=>{
 for(const href of ['http://127.0.0.1:8765/','http://localhost:8765/','https://penta2026.github.io/b_navi/']){
  const c=create(href),u=new URL(href),local=u.protocol==='http:',requests=[];
  assert.equal(c.PRIVATE_ENGINE,local);
  const result=await c.query(points,1,1,async(url,o)=>{
   const x=new URL(url);requests.push(x);
   if(x.pathname.endsWith('.brf'))return new Response('---context:way\n---context:node\n');
   if(x.pathname.endsWith('/profile'))return Response.json({profileid:'custom_private_test'});
   return Response.json({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{'track-length':2000,voicehints:[]}}]});
  });
  assert.equal(result.track.meters,2000);
  assert.equal(requests[1].origin,local?u.origin:'https://brouter.de');
  assert.equal(requests[2].origin,requests[1].origin);
 }
});
test('dedicated watchdog and HTTP400 stop without external fallback or duplicate uploads',async()=>{
 const c=create('http://127.0.0.1:8765/');let n=0;
 await assert.rejects(c.query(points,2,3,async(url)=>{n++;assert.equal(new URL(url).origin,'http://127.0.0.1:8765');return new Response('thread-priority-watchdog',{status:400})},null,null,{allowCarFallback:true}),/専用BRouter/);
 assert.equal(n,1);
 await assert.rejects(c.queryCarFallback(points),/外部自動車経路/);
 let route=0,post=0;await assert.rejects(c.query(points,1,1,async(url)=>{
  const u=new URL(url);assert.equal(u.origin,'http://127.0.0.1:8765');
  if(u.pathname.endsWith('.brf'))return new Response('---context:way\n---context:node\n');
  if(u.pathname.endsWith('/profile')){post++;return Response.json({id:'custom_private_error'})}
  route++;return new Response('invalid route',{status:400});
 }),/専用BRouter/);assert.equal(route,1);assert.equal(post,1);
});
test('private mode requires exact loopback origin; live paths excluded from service worker',()=>{
 for(const url of ['http://127.0.0.1:9999/','https://localhost:8765/','http://192.168.1.10:8765/','https://penta2026.github.io/b_navi/?private=1'])assert.equal(create(url).PRIVATE_ENGINE,false);
 const sw=fs.readFileSync('sw.js','utf8');assert.match(sw,/brouter\(\?:\\\/profile\)\?\|engine-health/);
});

test('private continuous 125cc Dig bypasses artificial seams only after base secured',()=>{
 const a=fs.readFileSync('regional-kanmon.js','utf8');
 assert.match(a,/wholePrivateRoad=client\.PRIVATE_ENGINE===true&&context\.vehicle===1&&context\.journey==='dig'&&stage\.kind==='road'&&!!base/);
 assert.match(a,/if\(!wholePrivateRoad&&splitLongRoad&&repair\?\.shouldSplit/);
 assert.match(a,/if\(!wholePrivateRoad&&context\.journey==='dig'/);
});
