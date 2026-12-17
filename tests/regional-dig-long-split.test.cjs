'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const T=require('../route-tuning.js'),C=require('../public-brouter-client.js'),R=require('../regional-endpoint-repair.js'),A=require('../regional-kanmon.js');
const H=[34.397,132.459],G=[33.96,130.95],K=[33.883,130.875];
const stage={id:'s1',leg:1,kind:'road',from:H,to:G,gateRole:'approach',crossingId:'kanmon-road',referenceOnly:true};
const plan={context:{vehicle:1,journey:'dig',style:'luxury',profile:'bn_125_dig_luxury',options:{custom:{preferences:{view:'scenic',ride:'efficient'}},request:{}}},points:[H,K,H]};
const points=Array.from({length:101},(_,i)=>i===0?H:i===100?G:[Number((H[0]+(G[0]-H[0])*i/100).toFixed(6)),Number((H[1]+(G[1]-H[1])*i/100).toFixed(6))]);
const raw=(p,meters=1000,tags='highway=secondary')=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:p.map(q=>[q[1],q[0]])},properties:{'track-length':meters,voicehints:[],messages:[['Longitude','Latitude','WayTags','NodeTags','Distance'],[Math.round(p.at(-1)[1]*1e6),Math.round(p.at(-1)[0]*1e6),tags,'',meters]]}}]});
const seed=raw(points,150000);
const result=(raw,profile)=>({baseProfile:profile,regionalEvidence:raw,track:C.trackFromGeoJSON(raw)});
const get=(s,re)=>Number(s.match(re)[1]),major=s=>get(s,/switch highway=trunk\|trunk_link ([\d.]+)/),turn=s=>get(s,/assign turncost ([\d.]+)/);
test('efficient Dig soft costs are bounded, scenery remains, legal gates identical for all nine BRFs',()=>{
 for(const [v,k] of ['50','125','big'].entries())for(const style of ['smart','adventure','luxury']){
  const src=fs.readFileSync('profiles/bn_'+k+'_dig_'+style+'.brf','utf8'),a=T.tuneDigPreferences(src,{view:'scenic',ride:'normal'},v,style),b=T.tuneDigPreferences(src,{view:'scenic',ride:'efficient'},v,style);
  const gates=s=>s.slice(s.indexOf('assign costfactor\n'),s.indexOf('    max 1.01'));
  assert.equal(gates(a),gates(b));assert.equal(gates(src),gates(b));
  assert.ok(major(b)<=major(a));assert.ok(major(b)>=1.01);assert.ok(turn(b)-turn(src)<=25);
  assert.match(b,/assign additive_scenic_bias/);assert.match(b,/estimated_forest_class=6 -0\.120/);
  assert.match(b,/max 1\.01/);
 }
 const src=fs.readFileSync('profiles/bn_big_dig_luxury.brf','utf8'),b=T.tuneDigPreferences(src,{view:'scenic',ride:'efficient'},2,'luxury');
 assert.equal(turn(b),120);assert.equal(major(b),3.547);
});
test('long split uses existing seed vertices, preserves custom options, raw parts and exact joins',async()=>{
 const calls=[],custom=plan.context.options.custom;
 const v=await R.split(plan,stage,{custom,opts:{alternativeIndex:1},query:async(...args)=>{
  calls.push(args);const [p]=args;if(calls.length===1)return result(seed,'bn_125_general');
  const a=points.findIndex(q=>JSON.stringify(q)===JSON.stringify(p[0])),b=points.findIndex(q=>JSON.stringify(q)===JSON.stringify(p[1]));
  return result(raw(points.slice(a,b+1),40000),'bn_125_dig_luxury');
 }});
 assert.ok(calls.length>=4&&calls.length<=9);assert.equal(calls[0][5],null);
 for(const q of calls.slice(1)){assert.deepEqual(q[5],custom);assert.equal(q[6].digStyle,'luxury');assert.equal(q[6].alternativeIndex,1);assert.equal(q[6].allowCarFallback,false);}
 assert.deepEqual(v.points,points);assert.equal(v.meters,(calls.length-1)*40000);assert.deepEqual(R.track(plan,stage,v).points,points);
 assert.equal(v.evidence.kind,R.SPLIT);
 const bad=structuredClone(v);bad.evidence.anchors[1][0]+=.001;assert.throws(()=>R.track(plan,stage,bad));
 const bad2=structuredClone(v);bad2.evidence.parts[0].raw.features[0].properties.messages[1][2]='highway=footway';assert.throws(()=>R.track(plan,stage,bad2));
});
test('fixed crossing stages and short road legs not split; all vehicle thresholds',()=>{
 for(const v of [0,1,2]){const p={...plan,context:{...plan.context,vehicle:v}};assert.equal(R.shouldSplit(p,stage),true);assert.equal(R.shouldSplit(p,{...stage,kind:'road-tunnel'}),false);assert.equal(R.shouldSplit(p,{...stage,to:[34.4,132.46]}),false);}
 assert.equal(R.shouldSplit(plan,{...stage,portTo:'x'}),false);assert.equal(R.shouldSplit(plan,{...stage,bridgeFrom:'x'}),false);
});
test('seed watchdog stops all requests; broken seam and subrequest watchdog stop immediately',async()=>{
 let n=0;await assert.rejects(R.split(plan,stage,{query:async()=>{n++;throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'})}}),/watchdog/);assert.equal(n,1);
 n=0;await assert.rejects(R.split(plan,stage,{query:async(p)=>{n++;if(n===1)return result(seed,'bn_125_general');return result(raw([p[0],[p[1][0]+.001,p[1][1]]]),'bn_125_dig_luxury')}}),/接続監査/);assert.equal(n,2);
 n=0;await assert.rejects(R.split(plan,stage,{query:async()=>{n++;if(n===1)return result(seed,'bn_125_general');throw Error('watchdog')}}),/watchdog/);assert.equal(n,2);
});
test('Kanmon adapter opts in only for long road, validates composite results and never retries',async()=>{
 const p={...plan,version:1,executable:true,navigable:false,unresolved:[],stages:[stage]};
 let calls=0;
 const r=await A.create(p,{splitLongRoad:true,query:async(q)=>{calls++;if(calls===1)return result(seed,'bn_125_general');const a=points.findIndex(x=>JSON.stringify(x)===JSON.stringify(q[0])),b=points.findIndex(x=>JSON.stringify(x)===JSON.stringify(q[1]));return result(raw(points.slice(a,b+1),40000),'bn_125_dig_luxury')}}).resume();
 assert.equal(r.status,'complete');assert.equal(r.completed,1);assert.equal(r.results[0].result.evidence.kind,R.SPLIT);
});
test('runtime and worker asset version, record replay, planning-only adoption protection',()=>{
 const read=p=>fs.readFileSync(p,'utf8'),h=read('index.html'),w=read('sw.js'),a=read('app.js'),v=a.match(/BNAVI_RUNNING_VERSION='v([^']+)'/)[1];
 assert.ok(h.includes('route-tuning.js?v=20261217-'+v));assert.ok(w.includes('route-tuning.js?v=20261217-'+v));
 assert.match(read('regional-preview.js'),/splitLongRoad:journey==='dig'/);
 assert.match(read('regional-dig-record.js'),/repair\.track\(rebuilt,stage,result\)/);assert.match(read('regional-dig-adoption.js'),/candidate\.endpointRepaired/);
 assert.match(read('public-brouter-client.js'),/dig-tune-v3/);
});

test('small seed snap offset uses real endpoint as next request, without a fabricated connector',async()=>{
 const calls=[],anchors=R.splitAnchors(plan,stage,seed),snap=[Number((anchors[1][0]+.00001).toFixed(6)),anchors[1][1]];
 const v=await R.split(plan,stage,{query:async(p)=>{
  calls.push(p);if(calls.length===1)return result(seed,'bn_125_general');
  const end=calls.length===2?snap:p[1];
  return result(raw([p[0],end],40000),'bn_125_dig_luxury');
 }});
 assert.deepEqual(calls[2][0],snap);assert.ok(v.points.some(p=>JSON.stringify(p)===JSON.stringify(snap)));
 assert.ok(!v.points.some(p=>JSON.stringify(p)===JSON.stringify(anchors[1])));
 assert.deepEqual(R.track(plan,stage,v).points,v.points);
 const bad=structuredClone(v);bad.evidence.parts[1].raw.features[0].geometry.coordinates[0][1]+=.000001;
 assert.throws(()=>R.track(plan,stage,bad),/実道路端点不一致/);
});
test('even tiny actual track gap is rejected with stage, substage and distance, no auto retry',async()=>{
 let n=0;
 await assert.rejects(R.split(plan,stage,{query:async(p)=>{
  n++;if(n===1)return result(seed,'bn_125_general');
  const from=n===3?[p[0][0]+.000001,p[0][1]]:p[0];
  return result(raw([from,p[1]],40000),'bn_125_dig_luxury');
 }}),/s1 2\/\d+：前区間と次区間の実道路端点不一致/);
 assert.equal(n,3);
});
test('split distinguishes excessive detour and immediate reversal from snap offset',async()=>{
 let n=0;await assert.rejects(R.split(plan,stage,{query:async(p)=>{n++;if(n===1)return result(seed,'bn_125_general');return result(raw(p,140000),'bn_125_dig_luxury')}}),/小区間の迂回距離/);
 n=0;await assert.rejects(R.split(plan,stage,{query:async(p)=>{n++;if(n===1)return result(seed,'bn_125_general');if(n===4)throw Error('watchdog');return result(raw(n===3?[p[0],H,p[1]]:p,40000),'bn_125_dig_luxury')}}),/watchdog/);assert.equal(n,4);
});

test('artificial seam reversal merges just two adjacent subintervals using original Dig profile',async()=>{
 const calls=[],anchors=R.splitAnchors(plan,stage,seed),custom=plan.context.options.custom;
 const v=await R.split(plan,stage,{custom,opts:{alternativeIndex:1},query:async(...args)=>{
  calls.push(args);const [p]=args,n=calls.length;
  if(n===1)return result(seed,'bn_125_general');
  if(n===3)return result(raw([p[0],H,p[1]],40000),'bn_125_dig_luxury');
  return result(raw(p,n===4?75000:40000),'bn_125_dig_luxury');
 }});
 assert.deepEqual(calls[3][0],[H,anchors[2]]);
 assert.ok(calls.slice(1).every(a=>a[5]===custom&&a[6].digStyle==='luxury'&&a[6].alternativeIndex===1));
 assert.equal(v.evidence.parts[0].span,2);assert.equal(v.evidence.parts.length,anchors.length-2);
 assert.ok(!v.points.some(p=>JSON.stringify(p)===JSON.stringify(anchors[1])));
 assert.deepEqual(v.points,[H,...anchors.slice(2)]);
 assert.equal(v.meters,75000+(anchors.length-3)*40000);
 assert.deepEqual(R.track(plan,stage,v).points,v.points);
 const bad=structuredClone(v);bad.evidence.parts[0].span=1;assert.throws(()=>R.track(plan,stage,bad));
 const bad2=structuredClone(v);bad2.evidence.parts[0].span=3;assert.throws(()=>R.track(plan,stage,bad2));
});
test('merge does not allow another immediate reversal, excessive distance, or repeated service retry',async()=>{
 let n=0;
 await assert.rejects(R.split(plan,stage,{query:async(p)=>{
  n++;if(n===1)return result(seed,'bn_125_general');
  return result(raw(n===3?[p[0],H,p[1]]:p,n===4?140000:40000),'bn_125_dig_luxury');
 }}),/小区間の迂回距離/);assert.equal(n,4);
 n=0;
 await assert.rejects(R.split(plan,stage,{query:async(p)=>{
  n++;if(n===1)return result(seed,'bn_125_general');
  if(n===4)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});
  return result(raw(n===3?[p[0],H,p[1]]:p,40000),'bn_125_dig_luxury');
 }}),/watchdog/);assert.equal(n,4);
});

test('125 return reuses verified outbound general vertices, but requests new directional Dig roads',async()=>{
 const back={...stage,id:'s6',leg:2,from:G,to:H,gateRole:'departure'},p={...plan,context:{...plan.context,profileRevision:'return-seed-isolated-test'},version:1,executable:true,navigable:false,unresolved:[],stages:[stage,back]};
 const calls=[];
 const session=A.create(p,{splitLongRoad:true,query:async(q,v,m,net,progress,custom,opts)=>{
  calls.push({q,opts});if(!opts.digStyle)return result(seed,'bn_125_general');
  return result(raw(q,40000),'bn_125_dig_luxury');
 }});
 const snap=await session.resume();assert.equal(snap.status,'complete');
 assert.equal(calls.filter(c=>!c.opts.digStyle).length,1);
 const r=snap.results[1].result;assert.equal(r.evidence.seedDirection,'reverse');
 assert.deepEqual(r.points[0],G);assert.deepEqual(r.points.at(-1),H);assert.deepEqual(R.track(p,back,r).points,r.points);
 const bad=structuredClone(r);delete bad.evidence.seedDirection;assert.throws(()=>R.track(p,back,bad));
});
test('return request watchdog identifies substage and does not retry',async()=>{
 const back={...stage,id:'s6',from:G,to:H};let n=0;
 await assert.rejects(R.split(plan,back,{reverseSeed:seed,query:async()=>{n++;throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'})}}),e=>e.code==='BROUTER_WATCHDOG'&&/s6 1\/\d+ 小区間/.test(e.message));
 assert.equal(n,1);
});

test('125 return seam reversal changes middle vertex, never merges the two long requests',async()=>{
 const back={...stage,id:'s6',leg:2,from:G,to:H},anchors=R.splitAnchors(plan,back,seed,true),calls=[];
 const custom={preferences:{view:'distance',ride:'efficient'}};
 const r=await R.split(plan,back,{reverseSeed:seed,custom,query:async(...args)=>{
  const [p]=args;calls.push(args);
  return result(raw(calls.length===3?[p[0],anchors[1],p[1]]:p,40000),'bn_125_dig_luxury');
 }});
 assert.equal(r.evidence.relocations.length,1);assert.equal(r.evidence.relocations[0].index,2);
 assert.notDeepEqual(r.evidence.anchors[2],anchors[2]);assert.deepEqual(r.evidence.anchors[1],anchors[1]);assert.deepEqual(r.evidence.anchors[3],anchors[3]);
 assert.deepEqual(calls[3][0],[anchors[1],r.evidence.anchors[2]]);
 assert.deepEqual(calls[4][0],[r.evidence.anchors[2],anchors[3]]);
 assert.ok(r.evidence.parts.every(p=>p.span===undefined));
 assert.ok(calls.every(a=>a[5]===custom&&a[6].digStyle==='luxury'));
 assert.deepEqual(R.track(plan,back,r).points,r.points);
 const bad=structuredClone(r);bad.evidence.relocations[0].side=0;assert.throws(()=>R.track(plan,back,bad));
 const bad2=structuredClone(r);delete bad2.evidence.relocations;assert.throws(()=>R.track(plan,back,bad2));
});
test('125 return relocation stops on public watchdog, does not try another point or long merge',async()=>{
 const back={...stage,id:'s6',leg:2,from:G,to:H},anchors=R.splitAnchors(plan,back,seed,true);let n=0;
 await assert.rejects(R.split(plan,back,{reverseSeed:seed,query:async(p)=>{
  n++;if(n===4)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});
  return result(raw(n===3?[p[0],anchors[1],p[1]]:p,40000),'bn_125_dig_luxury');
 }}),e=>e.code==='BROUTER_WATCHDOG'&&/中継点変更/.test(e.message));assert.equal(n,4);
});
