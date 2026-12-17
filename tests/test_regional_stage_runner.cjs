const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const p=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),r=require('../regional-stage-runner.js');
const raw=JSON.parse(fs.readFileSync('data/regional_gateways.json')),catalogue=g.createCatalogue(raw);
const H=[34.397,132.459],K=[33.883,130.875],S=[33.8,133.4],M=[34.7,132.6];
const options={preferences:{backroad:true,terrain:'mountain'}};
function compile(overrides={}){
 return r.compile({points:[H,K],regions:['honshu','kyushu'],vehicle:0,journey:'guide',style:'general',options,selection:{1:0},approvals:['kanmon-walk'],profileRevision:'BRF-content-revision-fixture',adapterRevision:'fixture-v1',catalogue,...overrides});
}
const fake=(s,c)=>({kind:s.kind,points:[s.from,s.to],meters:1000,profile:c.profile,cues:[],...(s.kind==='road'||s.kind==='road-tunnel'?{gpx:'fixture-not-a-real-gpx'}:{gpx:null,referenceOnly:true})});
test('all 13 crossing catalogue entries: directions, vehicle access, existing refs only, six Shimanami bridges',()=>{
 for(const e of p.CROSSINGS)for(const v of e.vehicles){
  const a=catalogue.crossing(e.id,e.a,e.b,v),b=catalogue.crossing(e.id,e.b,e.a,v);
  assert.equal(a.ready,false);assert.equal(b.ready,false);
  if(a.entry){assert.equal(a.entry.id,b.exit.id);assert.equal(a.exit.id,b.entry.id);}
  else{assert.equal(a.bridges.length,6);assert.equal(b.bridges[0].id,a.bridges[5].id);}
 }
 assert.throws(()=>catalogue.crossing('seto-highway','honshu','shikoku',0));
 assert.throws(()=>catalogue.crossing('kanmon-road','honshu','kyushu',0));
 assert.equal(catalogue.crossing('kobe-takamatsu','honshu','shikoku',2).entry.point,null);
 const c=catalogue.list();assert.ok(c.every(x=>x.status==='existing-reference'||x.point===null));
 const fixture=JSON.parse(fs.readFileSync('tests/fixtures/shimanami_bridge_approaches.json'));
 for(const [i,b] of catalogue.bridgeReferences().entries())for(const d of ['forward','reverse']){
  assert.deepEqual(b.directions[d].entry,fixture.bridges[i].directions[d][0].points[0]);
  assert.deepEqual(b.directions[d].exit,fixture.bridges[i].directions[d][1].points.at(-1));
 }
});
test('coastal classification stays unresolved unless exact named reference is selected; no arbitrary nearby land guessing',()=>{
 const hint=p.makeLandHints(JSON.parse(fs.readFileSync('data/japan_coast_reference.json')));
 assert.equal(catalogue.resolve([34,133.5],hint).region,null);
 const a=raw.gateways.find(x=>x.id==='kanmon-walk-k');
 assert.equal(catalogue.resolve(a.point,hint,a.id).region,'kyushu');
 assert.equal(catalogue.resolve(a.point,hint,a.id).uncertain,true);
 const q=[a.point[0]+0.00001,a.point[1]];
 assert.deepEqual(catalogue.resolve(q,hint,a.id),{...hint(q),referenceOnly:true});
});
test('explicit selection and approval, missing port/IC gates block execution; all ordinary modes retain identity',()=>{
 const good=compile();assert.equal(good.executable,true);assert.deepEqual(good.stages.map(s=>s.kind),['road','push-walk','road']);
 assert.deepEqual(good.context.options,options);assert.equal(good.navigable,false);
 assert.equal(compile({approvals:[]}).executable,false);
 assert.equal(compile({selection:{}}).executable,false);
 const ferry=compile({points:[H,S],regions:['honshu','shikoku'],ferryPolicy:'prefer',approvals:p.CROSSINGS.map(e=>e.id)});
 assert.equal(ferry.executable,false);assert.equal(ferry.stages.length,0);
 for(const v of [0,1,2])for(const j of ['guide','dig'])for(const style of j==='guide'?['beginner','general','explore',...(v===2?['fasttravel_priority']:[])]:['smart','adventure','luxury']){
  const pts=j==='dig'?[H,M,H]:[H,M];const q=compile({points:pts,regions:pts.map(()=> 'honshu'),vehicle:v,journey:j,style});
  assert.equal(q.context.profile,p.profileFor(v,j,style));assert.equal(q.executable,true);
 }
});
test('watchdog on second road retains previous stages, resumes only missing stage, no automatic requests',async()=>{
 const calls=[];let fail=true,peak=0,active=0;
 const session=r.createSession(compile(),{execute:async(s,c)=>{calls.push(s.id);peak=Math.max(peak,++active);await Promise.resolve();active--;if(s.id==='s3'&&fail){const e=Error('watchdog');e.code='BROUTER_WATCHDOG';throw e;}return fake(s,c)},verify:async()=>true});
 const a=await session.resume();assert.equal(a.status,'service-paused');assert.equal(a.completed,2);assert.equal(a.nextStage,'s3');assert.deepEqual(calls,['s1','s2','s3']);
 fail=false;const b=await session.resume();assert.equal(b.status,'complete');assert.equal(b.navigable,false);assert.equal(b.completed,3);assert.deepEqual(calls,['s1','s2','s3','s3']);assert.equal(peak,1);
 await session.resume();assert.equal(calls.length,4);
});
test('cache identity includes exact points, direction, all options and revisions; reuse across sessions revalidates',async()=>{
 const cache=r.createCache();const q=compile();let calls=0,verified=0;
 const run=plan=>r.createSession(plan,{cache,execute:async(s,c)=>{calls++;return fake(s,c)},verify:async()=>{verified++;return true}}).resume();
 await run(q);await run(q);assert.equal(calls,3);assert.equal(verified,6);
 const s=q.stages[0],c=q.context,k=r.key(c,s);
 for(const ctx of [{...c,vehicle:1},{...c,profileRevision:'other'},{...c,adapterRevision:'other'},{...c,catalogueRevision:'other'},{...c,options:{preferences:{backroad:false,terrain:'mountain'}}}])assert.notEqual(r.key(ctx,s),k);
 assert.notEqual(r.key(c,{...s,from:s.to,to:s.from}),k);
 assert.notEqual(r.key(c,{...s,from:[s.from[0]+0.0000001,s.from[1]]}),k);
 assert.equal(r.key({...c,options:{preferences:{terrain:'mountain',backroad:true}}},s),k);
});
test('cache limits and TTL, no failed/unverified/cancelled output committed',async()=>{
 let time=0;const cache=r.createCache({clock:()=>time,ttlMs:10,maxEntries:1,maxPoints:4});
 const q=compile(),s=q.stages[0],c=q.context,k=r.key(c,s);
 cache.put(k,fake(s,c));assert.ok(cache.get(k));time=10;assert.equal(cache.get(k),null);
 cache.put(k,fake(s,c));cache.put('other',fake(s,c));assert.equal(cache.get(k),null);cache.clear();
 let calls=0;const rejected=r.createSession(q,{cache,execute:async(s,c)=>{calls++;return fake(s,c)},verify:async()=>false});
 assert.equal((await rejected.resume()).status,'needs-verification');assert.equal(cache.size(),0);assert.equal(calls,1);
 let finish,started;const entered=new Promise(resolve=>started=resolve);
 const cancelled=r.createSession(q,{cache,execute:(s,c)=>{started();return new Promise(resolve=>finish=()=>resolve(fake(s,c)))},verify:async()=>true});
 const running=cancelled.resume();await entered;await assert.rejects(cancelled.resume(),/実行中/);cancelled.cancel();finish();
 assert.equal((await running).status,'cancelled');assert.equal(cancelled.snapshot().completed,0);assert.equal(cache.size(),0);
});
test('nonroad GPX, bad cues and mismatched endpoints rejected; no partial route adoption',async()=>{
 const q=compile(),c=q.context,s=q.stages[1];assert.throws(()=>r.checkResult(s,{...fake(s,c),gpx:'bad'},c),/混入/);
 assert.throws(()=>r.checkResult(q.stages[0],{...fake(q.stages[0],c),cues:[{offset:9,point:H}]},c),/整合性/);
 assert.throws(()=>r.checkResult(q.stages[0],{...fake(q.stages[0],c),points:[K,S]},c),/端点/);
 assert.throws(()=>r.createSession(compile({approvals:[]}),{execute:async()=>null,verify:async()=>true}),/未解決/);
});

test('checkpoint restores only verified prefix and sends only missing stage',async()=>{
 const q=compile(),calls=[],clock=()=>1000;
 const first=r.createSession(q,{clock,execute:async(s,c)=>{calls.push(s.id);if(s.id==='s3')throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});return fake(s,c)},verify:async()=>true});
 assert.equal((await first.resume()).completed,2);
 const saved=first.checkpoint();assert.equal(saved.results.length,2);assert.equal(saved.createdAt,1000);
 const verified=[],second=r.createSession(q,{clock,checkpoint:saved,execute:async(s,c)=>{calls.push(s.id);return fake(s,c)},verify:async(s)=>{verified.push(s.id);return true}});
 const done=await second.resume();assert.equal(done.status,'complete');assert.equal(done.completed,3);assert.equal(done.navigable,false);
 assert.deepEqual(calls,['s1','s2','s3','s3']);assert.deepEqual(verified,['s1','s2','s3']);
});
test('checkpoint rejects changed settings, expired and reordered records',async()=>{
 const q=compile(),clock=()=>1000;
 const s=r.createSession(q,{clock,execute:async(st,c)=>{if(st.id==='s3')throw Error('watchdog');return fake(st,c)},verify:async()=>true});await s.resume();
 const saved=s.checkpoint(),opts={execute:async()=>{throw Error('unexpected network')},verify:async()=>true,checkpoint:saved,clock};
 assert.throws(()=>r.createSession({...q,context:{...q.context,options:{custom:{backroad:false}}}},opts),/条件/);
 assert.throws(()=>r.createSession(q,{...opts,clock:()=>1801000}),/期限/);
 assert.throws(()=>r.createSession(q,{...opts,checkpoint:{...saved,results:[...saved.results].reverse()}}),/順序/);
 let requests=0;
 const bad=r.createSession(q,{...opts,execute:async()=>{requests++;return null},verify:async(st)=>st.id!=='s2'});
 const result=await bad.resume();assert.equal(result.status,'needs-verification');assert.equal(result.completed,0);assert.equal(requests,0);
});

test('re-audited checkpoint prefix enters shared cache without extending original expiry',async()=>{
 const q=compile(),cache=r.createCache({clock:()=>time});let time=1000;
 const first=r.createSession(q,{clock:()=>time,execute:async(s,c)=>{if(s.id==='s3')throw Error('watchdog');return fake(s,c)},verify:async()=>true});
 await first.resume();const saved=first.checkpoint();time=2000;
 let requests=0;
 const second=r.createSession(q,{cache,checkpoint:saved,clock:()=>time,execute:async(s,c)=>{requests++;return fake(s,c)},verify:async()=>true});
 assert.equal((await second.resume()).status,'complete');assert.equal(requests,1);
 const third=r.createSession(q,{cache,execute:async(s,c)=>{requests++;return fake(s,c)},verify:async()=>true});await third.resume();assert.equal(requests,1);
 time=1801000;assert.equal(cache.get(r.key(q.context,q.stages[0])),null);assert.ok(cache.get(r.key(q.context,q.stages[2])));
});
