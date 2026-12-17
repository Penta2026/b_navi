/* Archived real routes + actual general-profile response; simulate device fixes. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),records=require('../regional-dig-record.js'),ad=require('../regional-dig-adoption.js'),ride=require('../dig-ride.js');
const deps={hint:policy.makeLandHints(require('../data/japan_coast_reference.json')),catalogue:g.createCatalogue(require('../data/regional_gateways.json'))};
const b=JSON.parse(fs.readFileSync(path.join(process.argv[3],'baseline.json'),'utf8'));
const summaries=[];
for(const name of ['dig-50-adventure-resume-alt0','dig-50-adventure-resume-alt1']){
 const record=JSON.parse(fs.readFileSync(path.join(process.argv[2],name+'.json'),'utf8')),v=ad.adopt(record,b.snapshot,deps);
 assert.equal(v.baseline.meters,68586);assert.equal(v.navigable,false);
 assert.deepEqual(ad.decode(ad.encode(v.record,deps),deps).record,v.record);
 const invalid=structuredClone(v.record);invalid.baselineEvidence.results[0].result.meters+=100;assert.throws(()=>ad.validate(invalid,deps));
 const wrong=structuredClone(v.record);wrong.baselineEvidence.status='failed';assert.throws(()=>ad.validate(wrong,deps));
 let now=100000,spoken=[],cancel=0,current=true;
 const s=ad.createSession(v.record,deps,{clock:()=>now,isCurrent:()=>current,speak:(cue,immediate)=>{spoken.push({cue,immediate,section:s.snapshot().sectionId});return true},cancelSpeech:()=>cancel++});
 const pos=(p,accuracy=5,speed=0,age=0)=>{now+=1000;return {coords:{latitude:p[0],longitude:p[1],accuracy,speed},timestamp:now-age}};
 assert.throws(()=>s.action(true),/GPS/);
 const dup=ad.createSession(v.record,deps,{clock:()=>now});
 const first=pos(v.plan.sections[0].points[0]);dup.observe(first);
 assert.equal(dup.observe(structuredClone(first)).fixReady,true);
 const conflict=structuredClone(first);conflict.coords.latitude+=.001;
 assert.equal(dup.observe(conflict).fixReady,false);
 assert.equal(dup.observe(first).fixReady,false);
 const freshFix=pos(v.plan.sections[0].points[0]);dup.observe(freshFix);
 assert.equal(dup.observe(first).fixReady,false);
 const next=pos(v.plan.sections[0].points[0]);dup.observe(next);now+=4900;
 assert.equal(dup.observe(next).fixReady,true);now+=101;
 assert.equal(dup.observe(next).fixReady,false);assert.throws(()=>dup.action(true),/GPS/);
 const startFix=pos(v.plan.sections[0].points[0]);dup.observe(startFix);dup.observe(startFix);dup.action(true);
 const dupBefore=dup.snapshot();dup.observe(startFix);assert.equal(dup.snapshot().progress,dupBefore.progress);assert.deepEqual(dup.snapshot().cue,dupBefore.cue);dup.stop();
 let roads=0,walks=0;
 for(const sec of v.plan.sections){
  assert.equal(s.snapshot().status,'awaiting-start');
  s.observe(pos(sec.points[0],5,5));assert.throws(()=>s.action(true),/停止/);
  s.observe(pos(sec.points[0],5,0,6000));assert.throws(()=>s.action(true),/GPS/);
  s.observe(pos(sec.points[0]));s.action(true);
  if(sec.type==='walk'){
   walks++;const count=spoken.length;s.observe(pos(sec.points.at(-1)));assert.equal(s.snapshot().status,'walking');assert.equal(s.snapshot().nextCue,null);assert.equal(spoken.length,count);
   s.action(true);
  }else{
   roads++;const track=ride.densify({points:sec.points,cues:sec.cues},20);
   const prev=s.snapshot().progress;const count=spoken.length;
   s.observe(pos(track.points[1],100));assert.equal(s.snapshot().progress,prev);assert.equal(s.snapshot().cue,null);assert.equal(spoken.length,count);
   s.observe(pos([34.4,132.5]));assert.equal(s.snapshot().progress,prev);assert.equal(s.snapshot().cue,null);
   for(const p of track.points.slice(1)){
    s.observe(pos(p));
    if(s.snapshot().status==='road'&&s.snapshot().cue&&spoken.length>count){now+=6000;s.tick();assert.equal(s.snapshot().cue,null);assert.equal(s.snapshot().fixReady,false);break}
   }
   // Resume from current local progress after fresh positioning, never jump.
   for(const p of track.points.slice(s.snapshot().progress+1))s.observe(pos(p));
   assert.equal(s.snapshot().status,'awaiting-transition',name+' '+sec.id);
  }
  now+=6000;s.tick();assert.throws(()=>s.action(true),/GPS/);
  s.observe(pos(sec.points.at(-1)));s.action(true);
 }
 assert.equal(s.snapshot().status,'complete');assert.equal(s.snapshot().active,false);
 const before=spoken.length;s.observe(pos(v.plan.sections[0].points[0]));assert.equal(spoken.length,before);
 assert.ok(spoken.length>0);assert.ok(cancel>0);assert.ok(spoken.every(x=>!['s2','s5'].includes(x.section)));
 const dedup=new Set(spoken.map(x=>x.section+':'+x.cue.offset+':'+x.immediate));assert.equal(dedup.size,spoken.length);
 const interrupted=ad.createSession(v.record,deps,{clock:()=>now,isCurrent:()=>current});current=false;interrupted.tick();assert.equal(interrupted.snapshot().active,false);
 summaries.push({name,roads,walks,voiceRequests:spoken.length,cancelRequests:cancel,baselineMeters:v.baseline.meters,recordChars:ad.encode(v.record,deps).length,navigable:false});
}
console.log('ADOPTION_REPLAY='+JSON.stringify(summaries));

/* Test actual library transaction code with an in-memory IndexedDB interface.
 * No claim of physical browser or native IndexedDB verification. */
async function libraryReplay(){
 const lib=require('../my-route-library.js'),table=new Map();let created=false;
 global.indexedDB={open(){const req={};queueMicrotask(()=>{req.result={objectStoreNames:{contains:()=>created},createObjectStore(){created=true},close(){},transaction(){const tx={};const operation=fn=>{const request={};queueMicrotask(()=>{try{request.result=fn();request.onsuccess?.();queueMicrotask(()=>tx.oncomplete?.())}catch(e){request.error=e;request.onerror?.()}});return request};tx.objectStore=()=>({getAll:()=>operation(()=>[...table.values()].map(x=>structuredClone(x))),get:id=>operation(()=>{const v=table.get(id);return v&&structuredClone(v)}),put:v=>operation(()=>table.set(v.id,structuredClone(v))),delete:id=>operation(()=>table.delete(id))});return tx}};if(!created)req.onupgradeneeded?.();req.onsuccess?.()});return req}};
 for(const name of ['dig-50-adventure-resume-alt0','dig-50-adventure-resume-alt1']){
  const record=JSON.parse(fs.readFileSync(path.join(process.argv[2],name+'.json'),'utf8')),v=ad.adopt(record,b.snapshot,deps);
  const entry={name,vehicle:v.plan.vehicle,start:v.plan.stops[0].join(','),goal:v.plan.stops[0].join(','),via:v.plan.stops.slice(1,-1).map(p=>p.join(',')),route:{type:'dig-regional',sections:v.plan.sections.filter(s=>s.type==='road').map(s=>({type:'road',points:s.points})),regionalRecord:v.record}};
  const saved=await lib.save(entry),reopened=await lib.get(saved.id);assert.deepEqual(reopened.route.regionalRecord,v.record);
  assert.equal(ad.validate(reopened.route.regionalRecord,deps).plan.meters,v.plan.meters);assert.equal(reopened.route.sections.length,4);
  assert.ok((await lib.list()).some(x=>x.id===saved.id&&x.type==='dig-regional'));
  await assert.rejects(lib.save({...entry,route:{type:'normal',sections:entry.route.sections}},saved.id),/異なるモード/);
  const replaced=await lib.save({...entry,name:name+' updated'},saved.id);assert.equal(replaced.id,saved.id);assert.equal(replaced.replaced,true);
  await lib.drop(saved.id);assert.equal(await lib.get(saved.id),undefined);
 }
 assert.equal((await lib.list()).length,0);console.log('REGIONAL_LIBRARY_REPLAY=2/2 save/read/re-audit/overwrite/delete; mock IndexedDB');
}
libraryReplay().catch(e=>{console.error(e);process.exitCode=1});
