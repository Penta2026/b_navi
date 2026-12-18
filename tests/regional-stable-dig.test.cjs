'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),S=require('../regional-stage-runner.js'),C=require('../public-brouter-client.js'),A=require('../regional-kanmon.js'),R=require('../regional-endpoint-repair.js'),D=require('../regional-dig.js'),Rec=require('../regional-dig-record.js'),Adopt=require('../regional-dig-adoption.js');
const H=[34.074044,130.945816],K=[33.883,130.875],catalogue=G.createCatalogue(require('../data/regional_gateways.json'));
const hint=p=>({region:p[0]>=34?'honshu':'kyushu'}),deps={hint,catalogue};
const gates=[[33.975192,130.947495],[33.9705,130.950425],[33.967231,130.952826],[33.959324,130.965791],[33.951447,130.969047]];
function plan(v=1,style='luxury',shift=0){
 const h=[H[0]+shift,H[1]],points=[h,K,h],regions=['honshu','kyushu','honshu'],id=v===0?'kanmon-walk':'kanmon-road',spec={points,regions,vehicle:v,journey:'dig',style,options:{custom:{preferences:{view:'distance',ride:'efficient'}},request:{}},ferryPolicy:'avoid',highwayPolicy:v===2?'ask':'avoid',profileRevision:'phase6-20261217-v1',adapterRevision:'phase3-ic-preview-v3',catalogue};
 const p=P.plan(spec),selection=Object.fromEntries(p.legs.map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id===id)]));
 return S.compile({...spec,selection,approvals:[id]});
}
const raw=(p,meters,tags)=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:p.map(q=>[q[1],q[0]])},properties:{'track-length':meters,voicehints:[],messages:[['Longitude','Latitude','WayTags','NodeTags','Distance'],[Math.round(p.at(-1)[1]*1e6),Math.round(p.at(-1)[0]*1e6),tags,'',meters]]}}]});
function reply(q,v,opts,meters=10000){
 const tunnel=opts.regionalTunnel,pts=tunnel?(q[0][0]>q[1][0]?gates:gates.slice().reverse()):q;
 const e=raw(pts,tunnel?3439:meters,tunnel?'highway=trunk toll=yes':'highway=secondary'),t=C.trackFromGeoJSON(e);
 return {baseProfile:opts.digStyle?C.digProfileName(v,opts.digStyle):C.profileName(v,1),regionalEvidence:e,track:t,gpx:C.gpxFromTrack(t,'mock road')};
}
async function fixture(v=1,style='luxury',shift=0,failAt=6){
 const p=plan(v,style,shift),bp=A.stableBaselinePlan(p),calls=[];
 assert.equal(bp.context.profile,C.profileName(v,1));assert.equal(bp.context.options.custom,null);assert.deepEqual(bp.stages,p.stages);
 let baseCalls=0,digCalls=0;
 const query=async(q,v,m,net,progress,custom,opts)=>{
  calls.push({q,v,style:opts.digStyle??null});assert.equal(opts.allowCarFallback,false);
  if(opts.digStyle){assert.deepEqual(custom,p.context.options.custom);if(++digCalls===failAt)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});}
  else{assert.equal(custom,null);baseCalls++;}
  return reply(q,v,opts);
 };
 const base=await A.create(bp,{query}).resume();
 assert.equal(base.status,'complete',base.failure?.message);assert.equal(base.completed,6);
 const dig=await A.create(p,{query}).resume();
 return {p,base,dig,calls,baseCalls,digCalls,chosen:A.composeStable(p,base,dig)};
}
test('125cc last return watchdog retains complete base, verified prefix, real raw evidence, save and restore',async()=>{
 const {p,base,dig,calls,chosen}=await fixture();
 assert.equal(dig.status,'service-paused');assert.equal(dig.completed,5);assert.equal(chosen.completed,6);assert.equal(chosen.status,'complete');
 assert.ok(calls.slice(0,6).every(x=>x.style===null));assert.equal(calls.length,12);
 const r=chosen.results[5].result;assert.equal(r.evidence.kind,R.GENERAL);assert.equal(r.evidence.sourceProfile,'bn_125_general');assert.equal(r.evidence.reason,'service-paused');
 assert.deepEqual(r.points,base.results[5].result.points);assert.deepEqual(R.track(p,p.stages[5],r).points,r.points);
 const item=D.candidate({...chosen,regionalPlan:p},deps);assert.deepEqual(item.generalFallbackStages,['s6']);assert.equal(item.generalFallbackMeters,10000);
 assert.equal(D.paths(D.add(null,item)).at(-1).color,'#667788');
 const v=Rec.create(item,deps),restored=Rec.decode(Rec.encode(v.record,deps),deps);
 assert.deepEqual(restored.candidate.generalFallbackStages,['s6']);assert.match(Rec.roadGpx(v.record,deps),/general fallback/);
 assert.throws(()=>Adopt.adopt(v.record,base,deps),/走行案内には対応していません/);
 const forged=structuredClone(v.record);forged.snapshot.results[5].result.evidence.raw.features[0].properties.messages[1][2]='highway=motorway';assert.throws(()=>Rec.validate(forged,deps));
});
test('first Dig request watchdog completes all three vehicle classes using their own directional baseline',async()=>{
 for(const v of [0,1,2]){
  const {p,base,dig,calls,chosen}=await fixture(v,'smart',.001+v*.001,1);
  assert.equal(dig.completed,0);assert.equal(chosen.completed,6);
  assert.equal(calls.filter(x=>x.style!==null).length,1);
  const item=D.candidate({...chosen,regionalPlan:p},deps);
  assert.deepEqual(item.generalFallbackStages,['s1','s3','s4','s6']);assert.equal(item.generalFallbackMeters,40000);
  assert.ok(chosen.results.filter(x=>x.stage.kind==='road').every(x=>x.result.evidence.sourceProfile===C.profileName(v,1)));
  assert.throws(()=>A.composeStable(p,{...base,status:'service-paused'},dig),/未確保/);
 }
});
test('all-success Dig is unchanged; nonmatching endpoints or over-budget routes revert to real base',async()=>{
 const {p,base,dig,chosen}=await fixture(2,'adventure',.007,999);
 assert.equal(dig.status,'complete');assert.deepEqual(chosen.results,dig.results);
 const bad=structuredClone(dig);bad.status='failed';bad.results=bad.results.slice(0,1);bad.results[0].result.points[0]=[H[0]+.001,H[1]];
 assert.equal(A.composeStable(p,base,bad).results[0].result.evidence.reason,'endpoint-join');
 const huge=structuredClone(dig);huge.results[0].result.meters=1000000;
 const fallback=A.composeStable(p,base,huge);assert.equal(fallback.results[0].result.evidence.reason,'distance-budget');
 const altered=structuredClone(base);altered.results[5].result.points[1]=[H[0]+.1,H[1]];
 assert.throws(()=>A.composeStable(p,altered,dig));
});
test('production preview builds baseline before optional search; GPX marks fallback and GPS stays blocked',()=>{
 const s=fs.readFileSync('regional-preview.js','utf8'),a=fs.readFileSync('app.js','utf8');
 assert.ok(s.indexOf('stableBase=await baseSession.resume()')<s.indexOf('const result=await session.resume()'));
 assert.match(s,/baseKey='dig-stable-base'/);assert.match(s,/adapter.composeStable\(compiled,stableBase,result\)/);
 assert.match(s,/一般BRF補完・ディグ条件未反映/);assert.match(a,/灰青色の区間は通常の道路ルート/);
});

test('long Kanmon baseline splits into real reference vertices, fresh directional general requests and no long Dig seed',async()=>{
 const H=[34.397,132.459],points=[H,K,H],v=1,id='kanmon-road',spec={points,regions:['honshu','kyushu','honshu'],vehicle:v,journey:'dig',style:'luxury',options:{custom:{preferences:{view:'distance',ride:'efficient'}},request:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',profileRevision:'phase6-20261217-v1',adapterRevision:'phase3-ic-preview-v3',catalogue};
 const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id===id)]));
 const p=S.compile({...spec,selection,approvals:[id]}),bp=A.stableBaselinePlan(p),calls=[];
 const geo=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos(a[0]*Math.PI/180));
 const query=async(q,v,m,net,progress,custom,opts)=>{
  calls.push({q,style:opts.digStyle??null});
  assert.ok(geo(q[0],q.at(-1))<40000,'no long request in covered corridor');
  return reply(q,v,opts,Math.max(1000,Math.round(geo(q[0],q.at(-1))*1.2)));
 };
 const baseline=await A.create(bp,{query,stableBaseline:true}).resume();
 assert.equal(baseline.status,'complete',baseline.failure?.message);
 for(const i of [0,5]){
  const x=baseline.results[i];assert.equal(x.result.evidence.kind,R.BASE_SPLIT);assert.ok(x.result.evidence.parts.length>=5);
  assert.deepEqual(R.track(bp,x.stage,x.result).points,x.result.points);
 }
 assert.deepEqual(baseline.results[0].result.evidence.indexes,baseline.results[5].result.evidence.indexes.slice().reverse());
 const baseCalls=calls.length;
 const dig=await A.create(p,{query,stableBase:baseline,splitLongRoad:true}).resume();
 assert.equal(dig.status,'complete',dig.failure?.message);assert.ok(calls.slice(baseCalls).every(x=>x.style==='luxury'));
 assert.equal(dig.results[0].result.evidence.kind,R.CORRIDOR_DIG);
 assert.deepEqual(A.composeStable(p,baseline,dig).results,dig.results);
 const fallback=A.composeStable(p,baseline,{status:'service-paused',results:[]});
 const item=D.candidate({...fallback,regionalPlan:p},deps);assert.deepEqual(item.generalFallbackStages,['s1','s3','s4','s6']);
 const rec=Rec.create(item,deps);assert.deepEqual(Rec.decode(Rec.encode(rec.record,deps),deps).candidate.generalFallbackStages,item.generalFallbackStages);
 const forged=structuredClone(rec.record);forged.snapshot.results[0].result.evidence.raw.indexes[0]+=3;assert.throws(()=>Rec.validate(forged,deps));
 const bad=structuredClone(rec.record);bad.snapshot.results[0].result.evidence.raw.parts[0].raw.features[0].properties.messages[1][2]='highway=motorway';assert.throws(()=>Rec.validate(bad,deps));
});
test('baseline short search watchdog stops immediately without requesting next subsegment',async()=>{
 const h=[34.397,132.459],p=plan(1),bp=A.stableBaselinePlan(p),s={...bp.stages[0],from:h};let calls=0;
 assert.ok(R.corridorPlan(bp,s));
 await assert.rejects(R.baseCorridor(bp,s,{query:async()=>{calls++;throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'})}}),e=>e.code==='BROUTER_WATCHDOG'&&/基本道路 1\//.test(e.message));
 assert.equal(calls,1);
});

function prefixStore(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m}}
function prefixFixture(){const p=plan(1),bp=A.stableBaselinePlan(p),s={...bp.stages[0],from:[34.397,132.459]};return {bp,s}}
test('watchdog at 8/9: save each audited baseline subsegment, reload and request only remaining two',async()=>{
 const {bp,s}=prefixFixture(),st=prefixStore(),calls=[];let now=10000;
 const mock=async(q,v,m,net,progress,custom,opts)=>{calls.push(q);if(calls.length===8)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});return reply(q,v,opts,24000)};
 await assert.rejects(R.baseCorridor(bp,s,{query:mock,checkpointStore:st,clock:()=>now}),e=>e.code==='BROUTER_WATCHDOG'&&/7\/9 を端末保存/.test(e.message));
 assert.equal(calls.length,8);assert.equal(st.m.size,1);
 const rec=JSON.parse([...st.m.values()][0]);assert.equal(rec.evidence.parts.length,7);
 now+=20000;
 const done=await R.baseCorridor(bp,s,{query:mock,checkpointStore:st,clock:()=>now});
 assert.equal(calls.length,10);assert.deepEqual(calls[8],calls[7]);assert.equal(done.evidence.parts.length,9);assert.equal(st.m.size,0);
 assert.deepEqual(R.track(bp,s,done).points,done.points);
});
test('expired, altered, illegal or different-vehicle subsegment checkpoint is not reused',async()=>{
 for(const bad of ['expired','illegal','key','index','malformed']){
  const {bp,s}=prefixFixture(),st=prefixStore();let n=0,now=10000;
  const mock=async(q,v,m,net,progress,custom,opts)=>{if(++n===3)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});return reply(q,v,opts,24000)};
  await assert.rejects(R.baseCorridor(bp,s,{query:mock,checkpointStore:st,clock:()=>now}),/watchdog/);
  const [k,raw]=[...st.m][0],x=JSON.parse(raw);
  if(bad==='expired')now+=1800001;
  if(bad==='illegal')x.evidence.parts[0].raw.features[0].properties.messages[1][2]='highway=motorway';
  if(bad==='key')x.key+='different-vehicle';
  if(bad==='index')x.evidence.indexes[5]++;
  if(bad==='malformed')delete x.evidence;
  st.m.set(k,JSON.stringify(x));const calls=[];
  await R.baseCorridor(bp,s,{checkpointStore:st,clock:()=>now,query:async(q,v,m,net,progress,custom,opts)=>{calls.push(q);return reply(q,v,opts,24000)}});
  assert.equal(calls.length,9);assert.deepEqual(calls[0][0],s.from);
 }
});
test('subsegment storage quota failure never claims durable save',async()=>{
 const {bp,s}=prefixFixture(),st=prefixStore();st.setItem=()=>{throw Error('quota')};let n=0;
 await assert.rejects(R.baseCorridor(bp,s,{checkpointStore:st,query:async(q,v,m,net,progress,custom,opts)=>{if(++n===2)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});return reply(q,v,opts,24000)}}),e=>e.code==='BROUTER_WATCHDOG'&&!/端末保存/.test(e.message));
 assert.equal(n,2);assert.equal(st.m.size,0);
});

test('large subsegment evidence uses lossless gzip and restores before continuing',async()=>{
 const {bp,s}=prefixFixture(),st=prefixStore();let n=0;
 const mock=async(q,v,m,net,progress,custom,opts)=>{
  if(++n===8)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});
  const r=reply(q,v,opts,24000);r.regionalEvidence.padding='abc'.repeat(120000);return r;
 };
 await assert.rejects(R.baseCorridor(bp,s,{query:mock,checkpointStore:st}),/7\/9 を端末保存/);
 assert.ok([...st.m.values()][0].startsWith('gzip:'));
 const done=await R.baseCorridor(bp,s,{query:mock,checkpointStore:st});
 assert.equal(n,10);assert.equal(done.evidence.parts[0].raw.padding.length,360000);assert.equal(st.m.size,0);
});

test('direct-first public basic search uses six directional requests and reuses audited crossings in Dig',async()=>{
 const h=[34.397,132.459],spec={points:[h,K,h],regions:['honshu','kyushu','honshu'],vehicle:1,journey:'dig',style:'luxury',options:{custom:{preferences:{view:'distance',ride:'efficient'}},request:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',profileRevision:'phase6-direct-test',adapterRevision:'phase3-ic-preview-v3',catalogue};
 const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id==='kanmon-road')]));
 const p=S.compile({...spec,selection,approvals:['kanmon-road']}),bp=A.stableBaselinePlan(p),calls=[];
 const query=async(q,v,m,net,progress,custom,opts)=>{calls.push({q,opts});return reply(q,v,opts,Math.max(1000,Math.round(Math.hypot((q[0][0]-q[1][0])*111195,(q[0][1]-q[1][1])*92000)*1.2)))};
 const base=await A.create(bp,{query,stableBaseline:true,directBasic:true}).resume();
 assert.equal(base.status,'complete',base.failure?.message);assert.equal(calls.length,6);
 assert.ok(calls.filter(x=>!x.opts.regionalTunnel).every(x=>x.opts.stableBaseRoad));
 const dig=await A.create(p,{query,stableBase:base,directBasic:true,splitLongRoad:true}).resume();
 assert.equal(dig.status,'complete',dig.failure?.message);assert.equal(calls.length,10);
 assert.ok(calls.slice(6).every(x=>x.opts.digStyle==='luxury'&&!x.opts.regionalTunnel));
 assert.equal(dig.results[1].result.evidence.reason,'fixed-crossing');
 assert.equal(dig.results[4].result.evidence.reason,'fixed-crossing');
 assert.equal(D.candidate({...A.composeStable(p,base,dig),regionalPlan:p},deps).generalFallbackMeters,0);
});
test('direct watchdog does not retry automatically; explicit next search uses short corridor',async()=>{
 const h=[34.397,132.459],spec={points:[h,K,h],regions:['honshu','kyushu','honshu'],vehicle:1,journey:'dig',style:'smart',options:{custom:null,request:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',profileRevision:'phase6-direct-resume-test',adapterRevision:'phase3-ic-preview-v3',catalogue};
 const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id==='kanmon-road')]));
 const p=S.compile({...spec,selection,approvals:['kanmon-road']}),bp=A.stableBaselinePlan(p),calls=[];
 const query=async(q,v,m,net,progress,custom,opts)=>{calls.push(q);throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'})};
 const first=await A.create(bp,{query,stableBaseline:true,directBasic:true,clock:()=>10000}).resume();
 assert.equal(first.status,'service-paused');assert.equal(calls.length,1);assert.deepEqual(calls[0],[bp.stages[0].from,bp.stages[0].to]);
 const second=await A.create(bp,{query,stableBaseline:true,directBasic:true,clock:()=>100000}).resume();
 assert.equal(second.status,'service-paused');assert.equal(calls.length,2);assert.notDeepEqual(calls[1][1],calls[0][1]);
});
