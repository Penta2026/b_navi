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
 assert.throws(()=>Adopt.adopt(v.record,base,deps),/実走行検証待ち/);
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
 assert.match(s,/一般BRF補完・ディグ条件未反映/);assert.match(a,/灰青色は一般BRF補完/);
});
