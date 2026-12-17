const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const policy=require('../regional-route-plan.js'),gate=require('../regional-gateways.js'),runner=require('../regional-stage-runner.js');
const code=fs.readFileSync(require.resolve('../regional-preview.js'),'utf8');
const spec={points:[[34.074044,130.945816],[33.883,130.875],[34.074044,130.945816]],vehicle:0,journey:'dig',style:'adventure',custom:{preferences:{backroad:true}}};
function harness(store,calls,fail,confirms=[],large=false,stable=false){
 const win={BNaviPublicBrouter:{kanmon125Potential:()=>true},confirm:msg=>{confirms.push(msg);return true},localStorage:store,location:{search:'?regionalPhase3=1'}};
 const fetch=async u=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(require.resolve('../'+u.slice(2)),'utf8'))});
 // Load all production UMD modules in the same VM realm, as in a browser.
 // Cross-realm prototypes are correctly rejected by the canonical JSON guard.
 const context=vm.createContext({window:win,fetch,URLSearchParams,AbortController,calls,fail,large,stable,CompressionStream,DecompressionStream,Blob,Response,TextDecoder,Uint8Array,atob,btoa});
 for(const file of ['regional-route-plan.js','regional-gateways.js','regional-stage-runner.js'])vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8'),context);
 vm.runInContext(`window.BNaviRegionalKanmon={create:(p,opts)=>window.BNaviRegionalStageRunner.createSession(p,{...opts,execute:async(s,c)=>{calls.push(s.id);if(s.id==='s6'&&fail)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});return {kind:s.kind,points:[s.from,s.to],meters:s.kind==='push-walk'?780:100,cues:[],gpx:s.kind==='push-walk'?null:'gpx',profile:c.profile,referenceOnly:true,...(large?{evidence:{padding:'abc'.repeat(150000)}}:{})}},verify:async()=>true})}`,context);
 if(stable)vm.runInContext(`{
 const a=window.BNaviRegionalKanmon,create=a.create;
 a.stableBaselinePlan=p=>({...p,context:{...p.context,journey:'guide',style:'general',profile:'base'}}); 
 a.composeStable=(p,b,d)=>({...b,status:'complete',results:b.results.map((x,i)=>d.results[i]??{...x,result:{...x.result,profile:p.context.profile}})});
 a.create=(p,opts)=>window.BNaviRegionalStageRunner.createSession(p,{...opts,execute:async(s,c)=>{
 calls.push(c.journey+':'+s.id);
 if(s.id==='s6'&&fail===c.journey)throw Object.assign(Error('watchdog'),{code:'BROUTER_WATCHDOG'});
 return {kind:s.kind,points:[s.from,s.to],meters:s.kind==='push-walk'?780:100,cues:[],gpx:s.kind==='push-walk'?null:'gpx',profile:c.profile,referenceOnly:true};
 },verify:()=>true});
 }`,context);
 vm.runInContext(code,context);
 return {enabled:search=>{win.location.search=search;return win.BNaviRegionalPreview.enabled()},preview:spec=>vm.runInContext('window.BNaviRegionalPreview.preview(JSON.parse('+JSON.stringify(JSON.stringify(spec))+'),stable?{onBaseReady:()=>calls.push("base-ready")}:undefined)',context)};
}
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m}}
test('Dig reload resumes verified prefix only and clears successful checkpoint',async()=>{
 const st=storage(),calls=[],confirms=[];
 await assert.rejects(harness(st,calls,true).preview(spec),/5\/6/);
 assert.deepEqual(calls,['s1','s2','s3','s4','s5','s6']);assert.equal(st.m.size,1);
 const done=await harness(st,calls,false,confirms).preview(spec);
 assert.equal(done.status,'complete');assert.equal(done.completed,6);assert.deepEqual(calls,['s1','s2','s3','s4','s5','s6','s6']);assert.equal(st.m.size,0);assert.deepEqual(confirms,[],'auto-resume must not show modal');
});
test('changed options and expired checkpoint never restored',async()=>{
 for(const expired of [false,true]){
  const st=storage(),calls=[];
  await assert.rejects(harness(st,calls,true).preview(spec),/5\/6/);
  if(expired){const [k,v]=[...st.m][0],c=JSON.parse(v);c.createdAt=Date.now()-1800001;st.m.set(k,JSON.stringify(c))}
  const changed=expired?spec:{...spec,custom:{preferences:{backroad:false}}};
  const done=await harness(st,calls,false).preview(changed);
  assert.equal(done.status,'complete');assert.deepEqual(calls.slice(6),['s1','s2','s3','s4','s5','s6']);
 }
});
test('storage quota failure does not interrupt the calculation or claim saved',async()=>{
 const st=storage();st.setItem=()=>{throw Error('quota')};const calls=[];
 await assert.rejects(harness(st,calls,true).preview(spec),/端末保存不可/);
 assert.equal(calls.length,6);assert.equal(st.m.size,0);
});

test('15.6.20 defaults regional preview on, explicit zero restores legacy',()=>{const h=harness(storage(),[],false);assert.equal(h.enabled(''),true);assert.equal(h.enabled('?regionalPhase3=1'),true);assert.equal(h.enabled('?regionalPhase3=0'),false)});

test('large failed prefix is losslessly compressed and restored after reload',async()=>{
 const st=storage(),calls=[];
 await assert.rejects(harness(st,calls,true,[],true).preview(spec),/30分以内/);
 const raw=[...st.m.values()][0];assert.ok(raw.startsWith('gzip:'));assert.ok(raw.length<1500000);
 const done=await harness(st,calls,false,[],true).preview(spec);
 assert.equal(done.status,'complete');assert.equal(done.results[0].result.evidence.padding.length,450000);
 assert.deepEqual(calls,['s1','s2','s3','s4','s5','s6','s6']);assert.equal(st.m.size,0);
});

test('stable baseline is shown before optional search; optional watchdog retains completed loop',async()=>{
 const st=storage(),calls=[],r=await harness(st,calls,'dig',[],false,true).preview(spec);
 assert.equal(r.status,'complete');assert.equal(r.completed,6);assert.equal(calls[6],'base-ready');
 assert.deepEqual(calls.slice(0,6),['guide:s1','guide:s2','guide:s3','guide:s4','guide:s5','guide:s6']);
 assert.deepEqual(calls.slice(7),['dig:s1','dig:s2','dig:s3','dig:s4','dig:s5','dig:s6']);assert.equal(st.m.size,0);
});
test('stable base failure restores its own prefix before attempting optional Dig',async()=>{
 const st=storage(),calls=[];
 await assert.rejects(harness(st,calls,'guide',[],false,true).preview(spec),/基本経路 5\/6/);
 assert.equal(calls.length,6);assert.ok([...st.m.keys()][0].endsWith('dig-stable-base'));
 const done=await harness(st,calls,false,[],false,true).preview(spec);
 assert.equal(done.status,'complete');assert.deepEqual(calls.slice(6,8),['guide:s6','base-ready']);assert.equal(st.m.size,0);
});
