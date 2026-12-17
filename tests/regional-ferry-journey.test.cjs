const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),P=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),R=require('../regional-stage-runner.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js');
const ferry=F.createCatalogue(require('../data/ferry_catalogue.json')),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),ferry),audits=require('../data/ferry_port_road_audit.json');
const ctx=vm.createContext({BNaviAndroidApproaches:require('../android-approaches.js')});vm.runInContext(fs.readFileSync('shimanami-geometry.js','utf8'),ctx);
const deps={ferry,ports,audits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json'),geometry:JSON.parse(vm.runInContext('JSON.stringify(BNaviShimanamiGeometry)',ctx)),refs:require('../shimanami-bridge-references.js')};
const H=[34.397,132.459],M=[33.84,132.77],O=[34.665,133.93],T=[34.34,134.05],E=[34.69,135.5],A=[34.35,134.85];
const spec=(points,vehicle=1,journey='guide',style=journey==='dig'?'luxury':'general')=>({points,vehicle,journey,style});
function pick(s,ids){const p=U.prepare(s,ferry,B,deps,S);return U.choose(p,p.legs.map((l,i)=>ids[i]==='road'?'road':l.candidates.find(c=>c.legs[0].routeId===ids[i]).id));}
test('all twelve port references have bidirectional 125cc acceptance, no implied boarding readiness',()=>{
 for(const p of ports.ports())assert.equal(P.readiness(ports,audits,p.id,1).status,'road-handoff-tested');
 assert.equal(audits.checks.filter(c=>c.vehicle===1).length,24);
});
test('guide creates distinct roads and geometry-free ferry, all eligible profiles remain unchanged',()=>{
 for(const v of [0,1,2])for(const style of v===2?['beginner','general','explore','fasttravel_priority']:['beginner','general','explore']){
  const s=spec([H,M],v,'guide',style),c=pick(s,['hiroshima-matsuyama']),p=J.compile(s,c,deps);
  assert.deepEqual(p.stages.map(s=>s.kind),['road','ferry','road']);assert.equal(p.stages[0].portTo,'hiroshima');assert.equal(p.stages[2].portFrom,'matsuyama');assert.equal(p.navigable,false);
 }
});
test('same-terminal transfer and reverse order, Awaji only eligible vessels',()=>{
 const s=spec([O,T]),p=J.compile(s,pick(s,['uno-miyanoura']),deps);assert.deepEqual(p.stages.map(s=>s.kind),['road','ferry','ferry','road']);assert.equal(p.stages[1].portTo,p.stages[2].portFrom);assert.deepEqual(p.stages[1].to,p.stages[2].from);
 const a=spec([E,A],0),q=J.compile(a,pick(a,['akashi-iwaya']),deps);assert.equal(q.stages[1].vessel,'まりん・あわじ');assert.throws(()=>J.compile({...a,vehicle:2},pick(a,['akashi-iwaya']),deps));
});
test('mixed Dig retains six Shimanami references, selected return ferry, and original route profile',()=>{
 for(const v of [0,1,2]){
  const s=spec([H,M,H],v,'dig'),p=J.compile(s,pick(s,['road','hiroshima-matsuyama']),deps);
  assert.equal(p.stages.filter(s=>s.kind==='ferry').length,1);assert.equal(p.stages.at(-2).routeId,'hiroshima-matsuyama');
  assert.equal(p.stages.filter(s=>s.kind=== (v===2?'highway':'moped-bridge-reference')).length,v===2?1:6);
  assert.equal(p.context.profile,'bn_'+['50','125','big'][v]+'_dig_luxury');
 }
});
test('tampered selection, missing audit, and unconfirmed region are rejected before routing',()=>{
 const s=spec([H,M]),c=pick(s,['hiroshima-matsuyama']),bad=structuredClone(c);bad.choices[0].candidate.legs[0].to.id='unknown';
 assert.throws(()=>J.compile(s,bad,deps),/航路選択/);
 assert.throws(()=>J.compile(s,c,{...deps,audits:{...audits,checks:audits.checks.filter(x=>x.port!=='hiroshima')}}),/未検証/);
 assert.throws(()=>J.compile({...s,points:[[0,0],M]},c,deps));
});
test('shared runner accepts marker only without tracks, rejects forged road shape and voice',async()=>{
 const s=spec([H,M]),p=J.compile(s,pick(s,['hiroshima-matsuyama']),deps);
 const r=await R.createSession(p,{execute:async(st,c)=>st.kind==='ferry'?{kind:'ferry',eventId:st.eventId,points:[],meters:0,gpx:null,cues:[],profile:null,referenceOnly:true}:{kind:'road',points:[st.from,st.to],meters:100,cues:[],gpx:'mock only',profile:c.profile},verify:async()=>true}).resume();
 assert.equal(r.status,'complete');const item=J.summarize(p,r);assert.equal(item.meters,200);assert.equal(item.seaMinutes,160);const xml=J.planningGpx(item);assert.equal((xml.match(/<trk>/g)||[]).length,2);assert.equal((xml.match(/<trkpt /g)||[]).length,4);
 const x=r.results[1];assert.throws(()=>R.checkResult(x.stage,{...x.result,points:[x.stage.from,x.stage.to]},p.context));assert.throws(()=>R.checkResult(x.stage,{...x.result,cues:[{}]},p.context));assert.throws(()=>R.checkResult(x.stage,{...x.result,gpx:'fake'},p.context));
});
test('PWA connects confirmed choice to ferry planner and keeps adoption disabled',()=>{
 const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
 assert.ok(app.includes('BNaviFerryJourney.calculate'));assert.ok(app.includes("digResult={...result,ferryPreview:true}"));assert.ok(app.includes("routeView('regional-preview',item.sections"));
 for(const f of ['regional-ferry-journey.js','regional-ferry-port-road.js']){assert.ok(html.includes(f));assert.ok(sw.includes(f))}
});
