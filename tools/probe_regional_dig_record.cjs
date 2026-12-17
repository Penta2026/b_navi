/* Offline real-response planning record and separate track validation. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),runner=require('../regional-stage-runner.js'),dig=require('../regional-dig.js'),records=require('../regional-dig-record.js');
const deps={hint:policy.makeLandHints(require('../data/japan_coast_reference.json')),catalogue:g.createCatalogue(require('../data/regional_gateways.json'))};
const read=(dir,n)=>JSON.parse(fs.readFileSync(path.join(dir,n+'.json'),'utf8'));
const cases=[{dir:process.argv[2],name:'dig-50-adventure-resume',crossing:'kanmon-walk',alt:0},{dir:process.argv[3],name:'dig-big-smart-road-fixture',crossing:'kanmon-highway',alt:0},{dir:process.argv[2],name:'dig-50-adventure-resume',crossing:'kanmon-walk',alt:1,altDir:process.argv[4]}];
fs.mkdirSync('regional-record-evidence',{recursive:true});
const summary=[];
for(const c of cases){
 const report=read(c.dir,c.name+'-report'),saved=c.alt?read(c.altDir,'snapshot'):read(c.dir,c.name+'-snapshot');
 const spec={points:report.points,regions:report.regions,vehicle:report.vehicle,journey:'dig',style:report.style,options:{custom:report.custom,request:c.alt?{regionalDigAlternative:c.alt,regionalDigAlternativeLeg:report.points.length-1}:{}},ferryPolicy:'avoid',highwayPolicy:report.vehicle===2?'ask':'avoid',catalogue:deps.catalogue,profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1',enableKanmonIC:c.crossing==='kanmon-highway'};
 const plan=policy.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id===c.crossing)]));
 const compiled=runner.compile({...spec,selection,approvals:[c.crossing]});
 const item=dig.candidate({...saved,regionalPlan:compiled}),v=records.create(item,deps);
 const raw=records.encode(v.record,deps),reopened=records.decode(raw,deps);
 assert.deepEqual(reopened.sections,v.sections);assert.deepEqual(reopened.transitions,v.transitions);assert.equal(reopened.navigable,false);assert.equal(v.meters,item.meters);
 const roads=v.sections.filter(s=>s.type==='road'),walk=v.sections.filter(s=>s.type==='walk');
 assert.equal(roads.length,report.vehicle===0?4:6);assert.equal(walk.length,report.vehicle===0?2:0);
 for(const s of roads)for(const cue of s.cues)assert.deepEqual(cue.point,s.points[cue.offset]);
 for(const s of walk){assert.equal(s.gpx,null);assert.deepEqual(s.cues,[])}
 const xml=records.roadGpx(v.record,deps);
 assert.equal((xml.match(/<trk>/g)||[]).length,roads.length);assert.equal((xml.match(/<trkpt /g)||[]).length,roads.reduce((n,s)=>n+s.points.length,0));assert.ok(!xml.includes('<rte>'));
 const bad=structuredClone(v.record);bad.snapshot.results[0].result.points[0][0]+=.00001;assert.throws(()=>records.validate(bad,deps));
 const wrong=structuredClone(v.record);wrong.snapshot.regionalPlan.stages[0].to[0]+=.00001;assert.throws(()=>records.validate(wrong,deps),/一致/);
 const changed=structuredClone(v.record);changed.snapshot.regionalPlan.context.profileRevision='old';assert.throws(()=>records.validate(changed,deps),/異なります/);
 const partial=structuredClone(v.record);partial.snapshot.status='failed';assert.throws(()=>records.validate(partial,deps));
 const key=c.name+'-alt'+c.alt;
 fs.writeFileSync('regional-record-evidence/'+key+'.gpx',xml);
 fs.writeFileSync('regional-record-evidence/'+key+'.json',raw);
 fs.writeFileSync('regional-record-evidence/'+key+'-sections.json',JSON.stringify({sections:v.sections,transitions:v.transitions},null,2));
 summary.push({key,meters:v.meters,roadMeters:v.roadMeters,walkingMeters:v.walkingMeters,tracks:roads.length,cues:roads.reduce((n,s)=>n+s.cues.length,0),maxGap:Math.max(...v.transitions.map(t=>t.gapMeters)),manualTransitions:v.transitions.filter(t=>t.manual).length,recordChars:raw.length,navigable:false});
}
console.log('REGIONAL_RECORD_REPLAY='+JSON.stringify(summary));
