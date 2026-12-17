const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),N=require('../regional-ferry-national-region.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js'),J=require('../regional-ferry-journey.js'),P=require('../regional-ferry-port-road.js');
const baseRaw=require('../data/ferry_catalogue.json'),extra=require('../data/ferry_national_catalogue.json'),base=F.createCatalogue(baseRaw),cat=F.extend(baseRaw,extra),audits=require('../data/ferry_port_road_audit.json'),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),cat);
const nref=require('../data/ferry_national_port_reference.json'),naudit=require('../data/ferry_national_port_audit.json'),nationalPorts=P.catalogue({...nref,ports:[...ports.ports(),...nref.ports]},cat),nationalAudits={...naudit,checks:[...audits.checks,...naudit.checks]};
const deps={ferry:base,nationalFerry:cat,ports,audits,nationalPorts,nationalAudits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77],K=[32.8,130.72],A=[43.06,141.35],D=[38.03,138.4],O=[26.35,127.8],Am=[28.3,129.4],ready=new Set(nationalPorts.ports().filter(p=>P.readiness(nationalPorts,nationalAudits,p.id,1).status==='road-handoff-tested').map(p=>p.id));
const spec=(points,vehicle=1,journey='guide',style=journey==='dig'?'luxury':'general')=>({points,vehicle,journey,style});
test('35 routes and 57 separately named terminals; original catalogue and revision unchanged',()=>{
 assert.equal(base.routes().length,7);assert.equal(base.ports().length,12);assert.equal(cat.routes().length,35);assert.equal(cat.ports().length,57);assert.notEqual(base.revision,cat.revision);
 for(const ids of [['aomori-seikan','aomori-tsugaru'],['hakodate-seikan','hakodate-tsugaru'],['tomakomai-west-silver','tomakomai-east-snf'],['shinmoji-han9-1','shinmoji-han9-2'],['osaka-sunflower-1','osaka-sunflower-2']])assert.notEqual(cat.port(ids[0]).id,cat.port(ids[1]).id);
 assert.ok(extra.ports.every(p=>p.roadGate===null));assert.ok(extra.routes.every(r=>r.source.startsWith('https://')&&r.seaGeometry===null&&r.sailingStatus==='unknown'&&r.fare===null));
});
test('coarse island recognition does not alter existing phase4 detector',()=>{
 assert.deepEqual(U.classify([H,M,K,A,D,O,Am,[34.35,134.85]],S),['honshu','shikoku','kyushu','hokkaido','sado','okinawa','amami','awaji']);
 assert.equal(N.region([30,140]),null);assert.equal(S.mainland(K),null);assert.equal(S.mainland(A),null);
});
test('national choices are available in both directions, with no road-only Hokkaido shortcut',()=>{
 for(const v of [0,1,2]){
  for(const [from,to,route] of [[H,A,'aomori-hakodate-seikan'],[M,K,'misaki-saganoseki'],[K,O,'kagoshima-naha'],[K,Am,'kagoshima-naze'],[H,D,'niigata-ryotsu']]){
   for(const pts of [[from,to],[to,from]]){
    const p=U.prepare(spec(pts,v),cat,B,deps,S,ready);assert.ok(p);assert.equal(p.canContinueRoad,false);assert.ok(p.legs[0].candidates.some(c=>c.legs.some(l=>l.routeId===route)));assert.deepEqual(p.legs[0].pendingCandidateIds,p.legs[0].candidates.filter(c=>c.legs.some(l=>!ready.has(l.from.id)||!ready.has(l.to.id))).map(c=>c.id));
    assert.throws(()=>U.choose(p,['road']));
   }
  }
  const q=U.prepare(spec([H,K],v),cat,B,deps,S,ready);assert.equal(q.canContinueRoad,true);assert.equal(U.choose(q,['road']).kind,'road');
  assert.equal(F.candidates(cat,{fromRegion:'honshu',toRegion:'hokkaido',vehicle:v,ferryPolicy:'avoid'}).length,0);
 }
});
test('unverified national port cannot compile, existing Setouchi plan still uses original revision',()=>{
 const s=spec([H,A]),p=U.prepare(s,cat,B,deps,S,ready),pending=p.legs[0].candidates.find(c=>p.legs[0].pendingCandidateIds.includes(c.id));if(pending)assert.throws(()=>J.compile(s,U.choose(p,[pending.id]),deps),/港接続未確認|港の実道路接続未検証/);
 const old=spec([H,M]),q=U.prepare(old,base,B,deps,S),r=U.choose(q,[q.legs[0].candidates.find(c=>c.legs[0].routeId==='hiroshima-matsuyama').id]);assert.equal(J.compile(old,r,deps).context.catalogueRevision,base.revision);
});
test('verified national routes compile in all classes and retain existing base revision',()=>{
 for(const v of [0,1,2])for(const [a,b,id] of [[H,A,'aomori-hakodate-seikan'],[M,K,'misaki-saganoseki']])for(const points of [[a,b],[b,a]]){
 const s=spec(points,v),p=U.prepare(s,cat,B,deps,S,ready),candidate=p.legs[0].candidates.find(c=>c.legs.length===1&&c.legs[0].routeId===id);
 assert.ok(candidate&&!p.legs[0].pendingCandidateIds.includes(candidate.id));
 const plan=J.compile(s,U.choose(p,[candidate.id]),deps);assert.deepEqual(plan.stages.map(s=>s.kind),['road','ferry','road']);assert.equal(plan.context.catalogueRevision,cat.revision);
 }
});
test('new assets included in PWA shell',()=>{const h=fs.readFileSync('index.html','utf8'),w=fs.readFileSync('sw.js','utf8');assert.ok(h.includes('regional-ferry-national-region.js'));assert.ok(w.includes('regional-ferry-national-region.js'));assert.ok(w.includes('data/ferry_national_catalogue.json'));});

test('all 57 catalogued facilities have distinct identity and sourced land-road references',()=>{
 assert.equal(nationalPorts.ports().length,57);
 assert.deepEqual(nationalPorts.ports().map(p=>p.id).sort(),cat.ports().map(p=>p.id).sort());
 assert.equal(nref.ports.length,45);
 for(const p of nref.ports){assert.equal(p.auditBinding,'node-way-v1');assert.ok(p.sourceSha256);assert.ok(p.gate.node&&p.gate.way&&p.probe.node&&p.probe.way);assert.notDeepEqual(p.gate.point,p.probe.point);}
 const p=nationalPorts.port('misaki'),broken=structuredClone(nationalAudits);broken.checks.find(c=>c.port==='misaki').gateNode=p.gate.node+1;assert.throws(()=>P.readiness(nationalPorts,broken,'misaki',1),/ノード不一致/);
});
test('island-local trips do not open ferry selection, regardless of catalogued ferry access',()=>{
 for(const points of [[[43.06,141.35],[43.10,141.32]],[[38.03,138.4],[38.05,138.41]],[[26.35,127.8],[26.37,127.81]],[[28.3,129.4],[28.32,129.42]],[[34.35,134.85],[34.4,134.88]]])assert.equal(U.prepare(spec(points),cat,B,deps,S,ready),null);
});
