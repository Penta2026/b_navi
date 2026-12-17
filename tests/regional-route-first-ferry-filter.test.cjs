'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),P=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js'),G=require('../regional-gateways.js');
const raw=require('../data/ferry_catalogue.json'),extra=require('../data/ferry_national_catalogue.json'),cat=F.extend(raw,extra),ferry=F.createCatalogue(raw);
const ref=require('../data/ferry_port_road_reference.json'),nref=require('../data/ferry_national_port_reference.json'),audits=require('../data/ferry_port_road_audit.json'),naudit=require('../data/ferry_national_port_audit.json');
const ports=P.catalogue(ref,ferry),nationalPorts=P.catalogue({...nref,ports:[...ref.ports,...nref.ports]},cat),nationalAudits={...naudit,checks:[...audits.checks,...naudit.checks]};
const deps={catalogue:G.createCatalogue(require('../data/regional_gateways.json')),ferry,ports,audits,nationalFerry:cat,nationalPorts,nationalAudits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')};
const ready=new Set(nationalPorts.ports().filter(p=>P.readiness(nationalPorts,nationalAudits,p.id,1).status==='road-handoff-tested').map(p=>p.id));
const H=[34.397,132.459],K=[33.883,130.875],O=[34.69,135.5],Y=[35.28,139.67],M=[33.84,132.77],A=[40.822,140.747],D=[41.79,140.76];
const spec=(points,vehicle=1,journey='guide')=>({points,vehicle,journey,style:journey==='dig'?'luxury':'general'});
const prepare=s=>U.prepare(s,cat,B,deps,S,ready,nationalPorts);
const ids=l=>l.candidates.flatMap(c=>c.legs.map(x=>x.routeId));
test('Hiroshima to Kitakyushu and reverse/loop suppress irrelevant ferry selection, all classes',()=>{
 for(const v of [0,1,2])for(const p of [[H,K],[K,H],[H,K,H]])assert.equal(prepare(spec(p,v,p.length===3?'dig':'guide')),null);
});
test('ordered Osaka waypoint retains Osaka/Kobe to Shinmoji but not Yokosuka',()=>{
 for(const v of [0,1,2]){
  const p=prepare(spec([H,O,K],v));assert.equal(p.legs.length,1);assert.equal(p.legs[0].index,2);
  assert.ok(ids(p.legs[0]).includes('osaka-shinmoji-cityline'));assert.ok(ids(p.legs[0]).includes('kobe-shinmoji-han9'));assert.ok(!ids(p.legs[0]).includes('yokosuka-shinmoji'));assert.equal(p.canContinueRoad,true);
  const r=prepare(spec([K,O,H],v));assert.equal(r.legs[0].index,1);assert.ok(ids(r.legs[0]).includes('osaka-shinmoji-cityline'));
 }
 const p=prepare(spec([Y,K],1));assert.ok(ids(p.legs[0]).includes('yokosuka-shinmoji'));assert.ok(!ids(p.legs[0]).includes('osaka-shinmoji-cityline'));
});
test('required sea crossings survive; nearby optional Hiroshima-Matsuyama remains',()=>{
 for(const [a,b,id] of [[A,D,'aomori-hakodate-seikan'],[H,M,'hiroshima-matsuyama']]){
  const p=prepare(spec([a,b]));assert.ok(ids(p.legs[0]).includes(id));
 }
 const p=prepare(spec([[33.46,132.43],[33.235,131.61]]));assert.equal(p.canContinueRoad,false);assert.ok(ids(p.legs[0]).includes('misaki-saganoseki'));
});
test('Osaka outbound ferry + return Kanmon Dig compiles for every vehicle, no sea geometry',()=>{
 for(const v of [0,1,2]){
  const s=spec([H,O,K,H],v,'dig'),p=prepare(s);assert.equal(p.legs.length,2);assert.equal(p.legs[1].candidates.length,0);assert.ok(p.legs[1].canRoad);
  const id=p.legs[0].candidates.find(c=>c.legs[0].routeId==='osaka-shinmoji-cityline').id;
  const selection=U.choose(p,[id,'road']),plan=J.compile(s,selection,deps);
  assert.equal(plan.stages.filter(x=>x.kind==='ferry').length,1);
  assert.equal(plan.stages.filter(x=>x.kind===(v===0?'push-walk':'road-tunnel')).length,1);
  assert.deepEqual(plan.points,s.points);assert.equal(plan.navigable,false);
 }
});
test('route-first app wiring and watchdog keep separate: no startup OSM, no forced retry',()=>{
 const a=fs.readFileSync('app.js','utf8'),p=fs.readFileSync('regional-preview.js','utf8');
 assert.match(a,/let nextDigEndpointAssist=false/);assert.match(a,/preflight:endpointAssist\?preflightRegionalDig:null/);
 assert.match(a,/endpointRepair:regionalEndpointTrial\(\)/);assert.match(a,/nextDigEndpointAssist=true;calc.click\(\)/);
 assert.match(p,/endpointRepair:endpointRepair\|\|typeof preflight==='function'/);
 assert.match(p,/forcePreflight/);assert.doesNotMatch(a,/preflight:regionalEndpointTrial\(\)\?preflightRegionalDig/);
});

test('broader western Honshu/northern Kyushu fixtures stay road-only, both directions',()=>{
 const west=[[34.397,132.459],[34.45,132.72],[34.24,132.23],[34.16,132.22],[34.05,131.81]];
 const north=[[33.883,130.875],[33.962,130.96],[33.59,130.42],[33.73,130.73]];
 let checked=0;
 for(const v of [0,1,2])for(const h of west)for(const k of north){
  if(U.classify([h,k],S).join(',')!=='honshu,kyushu')continue;
  assert.equal(prepare(spec([h,k,h],v,'dig')),null,JSON.stringify([v,h,k]));checked++;
 }
 assert.ok(checked>=30);
});
test('ferry UI asset version follows runtime build in HTML and worker, not previous phase tag',()=>{
 const a=fs.readFileSync('app.js','utf8'),h=fs.readFileSync('index.html','utf8'),w=fs.readFileSync('sw.js','utf8'),v=a.match(/BNAVI_RUNNING_VERSION='v([^']+)'/)[1];
 const asset='regional-ferry-choice.js?v=20261217-'+v;
 assert.ok(h.includes(asset));assert.ok(w.includes(asset));
 assert.ok(h.includes('全区間フェリーなし'));assert.ok(h.includes('区間ごとの選択で計算'));
});
