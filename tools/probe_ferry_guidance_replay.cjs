/* Replay actual prior BRouter responses. No external routing calls. */
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),G=require('../regional-ferry-guidance.js');
const ferry=F.createCatalogue(require('../data/ferry_catalogue.json')),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),ferry),audits=require('../data/ferry_port_road_audit.json');
const deps={ferry,ports,audits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')},folder=process.argv[2]||'prior-ferry';
for(const id of ['awaji-50','hiroshima-125-dig','setouchi-big']){
 const r=JSON.parse(fs.readFileSync(path.join(folder,id+'.json'),'utf8')),item=r.item||r.candidates[0],c=r.plan.context;
 if(c.journey==='dig')r.baselinePlan=J.compile({points:r.plan.points,vehicle:c.vehicle,journey:'guide',style:'general',options:{}},c.selection,deps);
 const v=J.record(r,item,deps),encoded=J.encode(v.record,deps),restored=J.decode(encoded,deps);
 assert.equal(restored.item.meters,item.meters);assert.deepEqual(restored.item.events,item.events);
 for(const mutate of [x=>x.snapshot.results.find(y=>y.stage.kind==='road').result.evidence=null,x=>x.snapshot.results.find(y=>y.stage.kind==='ferry').result.points=[[34,132],[33,132]],x=>x.plan.stages.find(y=>y.kind==='ferry').to=[34,132]]){const bad=structuredClone(v.record);mutate(bad);assert.throws(()=>J.validateRecord(bad,deps))}
 let time=100000,spoken=0,quiet=0;
 const g=G.create(restored.record,deps,{clock:()=>time,speak:()=>{spoken++;return true},cancelSpeech:()=>quiet++});
 const observe=(p,speed=0,accuracy=5)=>{time+=1000;return g.observe({coords:{latitude:p[0],longitude:p[1],speed,accuracy},timestamp:time})};
 const fix=p=>observe(p);
 assert.throws(()=>g.action(true),/GPS/);
 for(const x of restored.record.snapshot.results){
  const s=x.stage,r=x.result,manual=s.kind==='ferry';
  assert.equal(g.snapshot().kind,s.kind);fix(manual?s.from:r.points[0]);assert.throws(()=>g.action(false));g.action(true);
  if(manual){
   assert.equal(g.snapshot().status,'manual');const before=spoken;observe(s.from,5);assert.throws(()=>g.action(true));fix(s.from);assert.throws(()=>g.action(true),/下船/);
   time+=7000;g.tick();assert.equal(g.snapshot().status,'manual');assert.equal(spoken,before);fix(s.to);g.action(true);assert.equal(spoken,before);
  }else{
   assert.equal(g.snapshot().status,'road');const pts=require('../dig-ride.js').densify({points:r.points,cues:r.cues},20).points;
   for(const p of pts.slice(1))observe(p,4);
   assert.equal(g.snapshot().status,'awaiting-transition');fix(pts.at(-1));g.action(true);
  }
 }
 assert.equal(g.snapshot().status,'complete');assert.equal(g.snapshot().active,false);assert.ok(quiet>0);
 console.log('FERRY_REPLAY='+JSON.stringify({id,meters:item.meters,bytes:Buffer.byteLength(encoded),stages:r.plan.stages.length,spoken,quiet,restored:true,status:g.snapshot().status}));
}
