const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),N=require('../regional-ferry-national-region.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js'),J=require('../regional-ferry-journey.js'),P=require('../regional-ferry-port-road.js');
const baseRaw=require('../data/ferry_catalogue.json'),extra=require('../data/ferry_national_catalogue.json'),base=F.createCatalogue(baseRaw),cat=F.extend(baseRaw,extra),audits=require('../data/ferry_port_road_audit.json'),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),cat);
const deps={ferry:base,nationalFerry:cat,ports,audits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77],K=[32.8,130.72],A=[43.06,141.35],D=[38.03,138.4],O=[26.35,127.8],Am=[28.3,129.4],ready=new Set(ports.ports().map(p=>p.id));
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
    const p=U.prepare(spec(pts,v),cat,B,deps,S,ready);assert.ok(p);assert.equal(p.canContinueRoad,false);assert.ok(p.legs[0].candidates.some(c=>c.legs.some(l=>l.routeId===route)));assert.equal(p.legs[0].pendingCandidateIds.length,p.legs[0].candidates.length);
    assert.throws(()=>U.choose(p,['road']));
   }
  }
  const q=U.prepare(spec([H,K],v),cat,B,deps,S,ready);assert.equal(q.canContinueRoad,true);assert.equal(U.choose(q,['road']).kind,'road');
  assert.equal(F.candidates(cat,{fromRegion:'honshu',toRegion:'hokkaido',vehicle:v,ferryPolicy:'avoid'}).length,0);
 }
});
test('unverified national port cannot compile, existing Setouchi plan still uses original revision',()=>{
 const s=spec([H,A]),p=U.prepare(s,cat,B,deps,S,ready),c=U.choose(p,[p.legs[0].candidates[0].id]);assert.throws(()=>J.compile(s,c,deps),/港接続未確認|港の実道路接続未検証/);
 const old=spec([H,M]),q=U.prepare(old,base,B,deps,S),r=U.choose(q,[q.legs[0].candidates.find(c=>c.legs[0].routeId==='hiroshima-matsuyama').id]);assert.equal(J.compile(old,r,deps).context.catalogueRevision,base.revision);
});
test('new assets included in PWA shell',()=>{const h=fs.readFileSync('index.html','utf8'),w=fs.readFileSync('sw.js','utf8');assert.ok(h.includes('regional-ferry-national-region.js'));assert.ok(w.includes('regional-ferry-national-region.js'));assert.ok(w.includes('data/ferry_national_catalogue.json'));});
