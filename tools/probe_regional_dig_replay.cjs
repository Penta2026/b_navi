/* Offline replay of verified actual full journeys. No public requests. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dig=require('../regional-dig.js'),p=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),r=require('../regional-stage-runner.js'),adapter=require('../regional-kanmon.js'),client=require('../public-brouter-client.js');
const catalogue=g.createCatalogue(require('../data/regional_gateways.json'));
const read=(dir,name)=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
function compile(report,crossing,alt=0){
 const spec={points:report.points,regions:report.regions,vehicle:report.vehicle,journey:'dig',style:report.style,options:{custom:report.custom,request:alt?{regionalDigAlternative:alt,regionalDigAlternativeLeg:report.points.length-1}:{}},ferryPolicy:'avoid',highwayPolicy:crossing==='kanmon-highway'?'ask':'avoid',catalogue,profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1',enableKanmonIC:crossing==='kanmon-highway'};
 const plan=p.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===crossing)]));
 return r.compile({...spec,selection,approvals:[crossing]});
}
(async()=>{
 const summary=[];
 for(const [dir,name,crossing] of [[process.argv[2],'dig-50-adventure-resume','kanmon-walk'],[process.argv[3],'dig-big-smart-road-fixture','kanmon-highway']]){
  const report=read(dir,name+'-report'),saved=read(dir,name+'-snapshot'),compiled=compile(report,crossing),alt=compile(report,crossing,1);
  assert.equal(report.status,'complete');assert.deepEqual(compiled.stages,report.stages);
  const base=dig.candidate({...saved,regionalPlan:compiled});
  assert.equal(base.meters,report.meters);assert.equal(base.closureMeters,0);
  assert.equal(base.walkingMeters,report.vehicle===0?1560:0);assert.ok(base.overlap.ratio>=0&&base.overlap.ratio<=1);
  assert.ok(base.sections.every(s=>s.gpx===null&&s.navigable===false));
  const calls=[];
  const query=async(points,v,m,net,on,custom,opts)=>{
   calls.push({points,alt:opts.alternativeIndex??0,ic:opts.regionalIC??null});
   const match=saved.results.find(x=>JSON.stringify([x.stage.from,x.stage.to])===JSON.stringify([points[0],points.at(-1)]));
   assert.ok(match);assert.notEqual(match.stage.kind,'push-walk');assert.equal(v,report.vehicle);assert.deepEqual(custom,report.custom);
   const track=client.trackFromGeoJSON(match.result.evidence);
   return {baseProfile:match.result.profile,track,gpx:match.result.gpx,profile:match.result.requestedProfile,regionalEvidence:match.result.evidence};
  };
  const s=await adapter.create(compiled,{query}).resume();assert.equal(s.status,'complete',JSON.stringify(s.failure));
  const before=calls.length;
  const alternative=await adapter.create(alt,{query}).resume();assert.equal(alternative.status,'complete',JSON.stringify(alternative.failure));
  assert.equal(calls.length-before,2);assert.ok(calls.slice(before).every(x=>x.alt===1&&!x.ic));
  const item=dig.candidate({...alternative,regionalPlan:alt});assert.equal(item.identity,base.identity);
  const combined=dig.add(dig.add(null,base),item);
  assert.equal(combined.candidates.length,1);assert.equal(combined.duplicate,true);assert.deepEqual(combined.attempted,[0,1]);
  assert.throws(()=>dig.candidate({...saved,regionalPlan:compiled,status:'failed'}));
  const changed=structuredClone(saved);changed.results[0].result.points[0][0]+=.00001;assert.throws(()=>dig.candidate({...changed,regionalPlan:compiled}));
  const changedPlan=compile({...report,custom:{preferences:{backroad:false}}},crossing);
  const changedItem=dig.candidate({...saved,regionalPlan:changedPlan});assert.throws(()=>dig.add(dig.add(null,base),changedItem),/異なる計画/);
  summary.push({name,meters:base.meters,walkingMeters:base.walkingMeters,overlap:base.overlap.ratio,baseRoadCalls:before,alternativeRoadCalls:2,networkRequests:0});
 }
 const A=[34,132],B=[34.01,132],C=[34.02,132],D=[34.03,132];
 const disconnected=dig.overlapSections([{kind:'road',points:[A,B]},{kind:'road',points:[C,D]}]);
 const reverse=dig.overlapSections([{kind:'road',points:[A,B]},{kind:'road',points:[B,A]},{kind:'push-walk',points:[B,C]}]);
 assert.ok(disconnected.meters<2300&&disconnected.ratio===0);assert.ok(reverse.ratio>.45&&reverse.ratio<.55);
 console.log('REGIONAL_DIG_REPLAY='+JSON.stringify(summary));
})().catch(e=>{console.error(e);process.exitCode=1});
