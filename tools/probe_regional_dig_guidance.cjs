const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),records=require('../regional-dig-record.js'),baseline=require('../regional-dig-baseline.js'),guidance=require('../regional-dig-guidance.js'),dig=require('../regional-dig.js'),ride=require('../dig-ride.js');
const deps={hint:policy.makeLandHints(require('../data/japan_coast_reference.json')),catalogue:g.createCatalogue(require('../data/regional_gateways.json'))};
const dir=process.argv[2],names=['dig-50-adventure-resume-alt0','dig-50-adventure-resume-alt1','dig-big-smart-road-fixture-alt0'];
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
const results=[];
for(const name of names){
 const record=read(name),v=records.validate(record,deps),p=baseline.plan(v.candidate,deps);
 assert.equal(p.context.profile,['bn_50_general','bn_125_general','bn_big_general'][v.vehicle]);assert.equal(p.context.options.custom,null);assert.deepEqual(p.stages,record.snapshot.regionalPlan.stages);
 const guide=guidance.create(record,deps);let time=0,fix=(point,accuracy=5)=>({point,accuracy,time:++time});
 let walking=0,roads=0,checks=0;
 for(const s of v.sections){
  assert.equal(guide.snapshot().status,'awaiting-start');
  assert.throws(()=>guide.start(fix([34.4,132.5]),true));
  assert.throws(()=>guide.start(fix(s.points[0]),false));
  guide.start(fix(s.points[0]),true);
  assert.throws(()=>guide.advance(true));checks++;
  if(s.type==='walk'){
   walking++;assert.equal(guide.snapshot().status,'walking');assert.equal(guide.snapshot().nextCue,null);
   guide.update(fix(s.points.at(-1)));assert.equal(guide.snapshot().status,'walking');
   assert.throws(()=>guide.finishWalking(fix(s.points[0]),true));assert.throws(()=>guide.finishWalking(fix(s.points.at(-1)),false));
   guide.finishWalking(fix(s.points.at(-1)),true);
  }else{
   roads++;const track=ride.densify({points:s.points,cues:s.cues},20);
   const prev=guide.snapshot().progress;guide.update(fix(track.points[1],100));assert.equal(guide.snapshot().progress,prev);
   guide.update(fix([34.4,132.5]));assert.equal(guide.snapshot().progress,prev);
   for(const point of track.points.slice(1))guide.update(fix(point));
   assert.equal(guide.snapshot().status,'awaiting-transition',name+' '+s.id);
  }
  assert.throws(()=>guide.advance(false));guide.advance(true);
 }
 assert.equal(guide.snapshot().status,'complete');assert.equal(guide.snapshot().navigable,false);
 const group=dig.add(null,v.candidate),applied=baseline.apply(group,{identity:group.identity,meters:v.meters/2});
 assert.equal(applied.candidates.length,0);assert.equal(applied.pool.length,1);
 const allowed=baseline.apply(applied,{identity:group.identity,meters:v.meters});assert.equal(allowed.candidates.length,1);
 assert.throws(()=>baseline.apply(group,{identity:'wrong',meters:v.meters}));
 results.push({name,roads,walking,confirmedTransitions:checks,meters:v.meters,navigable:false});
}
console.log('GUIDANCE_REPLAY='+JSON.stringify(results));
