'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const m=require('../regional-endpoint-preflight.js');
const H=[34.397,132.459],K=[33.59,130.40],gate=[33.92,130.96];
const plan={context:{journey:'dig',vehicle:2},executable:true,points:[H,K,H],stages:[{kind:'road',from:H,to:gate,gateRole:'approach'},{kind:'road-tunnel',from:gate,to:gate},{kind:'road',from:gate,to:K,gateRole:'departure'}]};
const way=(id,p,offset=0,tags={})=>({type:'way',id,tags:{highway:'residential',...tags},geometry:[{lat:p[0]+offset,lon:p[1]-.001},{lat:p[0]+offset,lon:p[1]+.001}]});
const response=elements=>({ok:true,text:async()=>JSON.stringify({elements})});
test('nearest road projects to segment, not only nodes; forbidden ways ignored',()=>{
 const ways=[way(1,K,0,{access:'private'}),way(2,K,0,{highway:'motorway'}),way(3,K,0,{bridge:'yes'}),way(4,K,.003606)];
 const r=m.nearest(K,ways,2);assert.equal(r.wayId,4);assert.deepEqual(r.road,[33.593606,130.4]);assert.equal(Math.round(r.distance),401);
 assert.equal(m.allowed({highway:'residential',moped:'no'},0),false);
 assert.equal(m.allowed({highway:'residential',motorcycle:'no'},2),false);
 assert.equal(m.allowed({highway:'primary','access:conditional':'no @ (22:00-06:00)'},2),false);
 assert.equal(m.allowed({highway:'service',service:'driveway'},2),false);
});
test('401m preflight offers review before routing, unique base once, no mutation',async()=>{
 const calls=[];const p=structuredClone(plan);
 const r=await m.inspect(p,{netFetch:async(u,o)=>{calls.push(o.body.get('data'));return response([way(1,H),way(2,K,.003606)])}});
 assert.equal(calls.length,1);assert.equal((calls[0].match(/way\(around:/g)||[]).length,2);assert.ok(!calls[0].includes(gate.join(',')));
 assert.equal(r.status,'review');assert.equal(r.candidate.index,1);assert.equal(r.candidate.meters,401);assert.equal(r.candidate.source,'osm-preflight');assert.deepEqual(p,plan);
});
test('nearby road retains requested pins and yields no adoption',async()=>{
 const r=await m.inspect(plan,{netFetch:async()=>response([way(1,H),way(2,K,.0001)])});
 assert.equal(r.status,'near');assert.equal(r.checked.length,2);assert.equal(r.candidate,undefined);
});
test('incomplete data, missing ways, region mismatch and HTTP outage are not a pass',async()=>{
 for(const mock of [async()=>response([]),async()=>({ok:false,status:429}),async()=>({ok:true,text:async()=>JSON.stringify({remark:'timeout',elements:[]})})]){
  let n=0;const r=await m.inspect(plan,{netFetch:async(...args)=>{n++;return mock(...args)}});assert.equal(r.status,'unavailable');assert.equal(n,1);
 }
 const r=await m.inspect(plan,{netFetch:async()=>response([way(1,H),way(2,K)]),sameRegion:()=>false});assert.equal(r.status,'unavailable');
});
test('fixed gates excluded and stale calculation stops after request',async()=>{
 const p={...plan,points:[H,gate,H]};
 assert.deepEqual(m.stops(p).map(x=>x.index),[0]);
 let current=true;await assert.rejects(m.inspect(plan,{isCurrent:()=>current,netFetch:async()=>{current=false;return response([])}}),/計算条件が変更/);
});
test('batch bounded to 8 unique user pins; no parallel public requests',async()=>{
 const points=Array.from({length:10},(_,i)=>[34.397+i*.02,132.459]);points.push(points[0]);
 let calls=0,active=0;
 const r=await m.inspect({...plan,points,stages:[]},{netFetch:async()=>{calls++;assert.equal(++active,1);await Promise.resolve();active--;return response(points.slice(0,-1).map((p,i)=>way(i+1,p)))}});
 assert.equal(r.status,'near');assert.equal(r.checked.length,10);assert.equal(calls,2);
});
test('initial Dig UI opts in; checkpoint guard and assets are wired',()=>{
 const app=fs.readFileSync('app.js','utf8'),preview=fs.readFileSync('regional-preview.js','utf8'),html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
 assert.match(app,/preflight:endpointAssist\?preflightRegionalDig:null/);assert.match(app,/regionalEndpointTrial=\(\)=>new URLSearchParams\(window.location.search\).get\('regionalEndpointTrial'\)==='1'/);assert.match(preview,/if\(\(!checkpoint\|\|forcePreflight\)&&journey==='dig'&&typeof preflight==='function'&&!compiled.endpointBindings\)/);
 assert.ok(preview.indexOf('await preflight(compiled')<preview.indexOf('const result=await session.resume()'));
 assert.match(app,/道路補助照合が利用できません/);
 const v=html.match(/regional-endpoint-preflight\.js\?v=([^"]+)"/)[1];assert.ok(sw.includes('regional-endpoint-preflight.js?v='+v+'"'));
});
