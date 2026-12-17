const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const H=[34.397,132.459],M=[33.84,132.77],O=[34.665,133.93],T=[34.34,134.05],E=[34.69,135.5],N=[34.07,134.55];
function harness(){
 const calls=[],files=[],local=new Map();
 const win={location:{search:''},localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},BNaviPublicBrouter:{kanmon125Potential:()=>false}};
 // Parse static data in the same VM realm; no BRouter requests or actual GPS.
 const fileText=u=>{files.push(u);return fs.readFileSync(require.resolve('../'+u.slice(2)),'utf8')};
 const ctx=vm.createContext({window:win,URLSearchParams,AbortController,fileText,calls});
 vm.runInContext("var fetch=async u=>({ok:true,json:async()=>JSON.parse(fileText(u))})",ctx);
 for(const f of ['regional-shikoku.js','regional-route-plan.js','regional-gateways.js','regional-stage-runner.js','regional-seto.js','regional-akashi.js','regional-e76.js'])vm.runInContext(fs.readFileSync(require.resolve('../'+f),'utf8'),ctx);
 vm.runInContext(`for(const [name,id] of [['BNaviRegionalSeto','seto'],['BNaviRegionalAkashiNaruto','akashi'],['BNaviRegionalE76','e76']]){
  const module=window[name];module.create=(p,data,opts)=>{
   calls.push({id,profile:p.context.profile,stages:p.stages.map(s=>s.crossingId||null)});
   return window.BNaviRegionalStageRunner.createSession(p,{...opts,execute:async(s,c)=>({kind:s.kind,profile:c.profile,points:[s.from,s.to],meters:100,cues:[],gpx:'mock only'}),verify:async()=>true});
  };
 }`,ctx);
 for(const f of ['regional-crossing-choice.js','regional-preview.js'])vm.runInContext(fs.readFileSync(require.resolve('../'+f),'utf8'),ctx);
 return {calls,files,preview:p=>vm.runInContext('window.BNaviRegionalPreview.preview(JSON.parse('+JSON.stringify(JSON.stringify(p))+'))',ctx)};
}
test('browser entry dispatches large guide and Dig to selected connector, retaining plan and label',async()=>{
 for(const [a,b,id,bridge] of [[O,T,'seto','seto-highway'],[E,N,'akashi','akashi-naruto'],[H,M,'e76','shimanami-highway']]){
  const h=harness(),g=await h.preview({points:[a,b],vehicle:2,journey:'guide',mode:3});
  assert.equal(g.status,'complete');assert.equal(g.completed,3);assert.equal(g.regionalPlan.stages[1].crossingId,bridge);
  const d=await h.preview({points:[a,b,a],vehicle:2,journey:'dig',style:'luxury'});
  assert.equal(d.status,'complete');assert.equal(d.completed,6);assert.equal(h.calls[0].id,id);assert.equal(h.calls[1].profile,'bn_big_dig_luxury');
 }
});
test('browser entry stops unimplemented ferry and mixed crossings before any adapter request',async()=>{
 const h=harness();
 await assert.rejects(h.preview({points:[E,N],vehicle:1,journey:'guide',mode:1}),/神戸.*高松.*しまなみへの自動迂回なし/);
 await assert.rejects(h.preview({points:[O,T,N,E],vehicle:2,journey:'guide',mode:1}),/複数横断の統合確認待ち/);
 assert.equal(await h.preview({points:[H,M],vehicle:0,journey:'guide',mode:1}),null);
 assert.equal(h.calls.length,0);
});

test('Awaji is a separate island and 125cc ferry boundary does not fall through to road routing',async()=>{
 const h=harness(),a=[34.35,134.85],b=[34.40,134.88];
 for(const vehicle of [0,1]){
  await assert.rejects(h.preview({points:[E,a],vehicle,journey:'guide',mode:1}),/明石～岩屋/);
  await assert.rejects(h.preview({points:[a,N],vehicle,journey:'guide',mode:1}),/大鳴門橋/);
  await assert.rejects(h.preview({points:[E,a,E],vehicle,journey:'dig',style:'luxury'}),/明石～岩屋/);
  assert.equal(await h.preview({points:[a,b],vehicle,journey:'guide',mode:1}),null);
 }
 assert.equal(h.calls.length,0);
});
