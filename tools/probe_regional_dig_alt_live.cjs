/* One actual return-road alternative, seeded only from archived real response.
 * Test-only replay; not a user checkpoint, no navigation adoption.
 */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dig=require('../regional-dig.js'),p=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),r=require('../regional-stage-runner.js'),adapter=require('../regional-kanmon.js'),client=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const name='dig-50-adventure-resume',dir=process.argv[2];
const read=n=>JSON.parse(fs.readFileSync(path.join(dir,name+'-'+n+'.json'),'utf8'));
const prior=read('report'),saved=read('snapshot');
const catalogue=g.createCatalogue(require('../data/regional_gateways.json'));
function compile(alt){
 const spec={points:prior.points,regions:prior.regions,vehicle:0,journey:'dig',style:'adventure',options:{custom:prior.custom,request:alt?{regionalDigAlternative:alt,regionalDigAlternativeLeg:prior.points.length-1}:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',catalogue,profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1'};
 const plan=p.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-walk')]));
 return r.compile({...spec,selection,approvals:['kanmon-walk']});
}
const report={sourceRun:49944466121,profile:'bn_50_dig_adventure',status:'not-run',requests:[],navigable:false};
const folder='regional-dig-alt-evidence';fs.mkdirSync(folder,{recursive:true});
const save=(n,v)=>fs.writeFileSync(path.join(folder,n+'.json'),JSON.stringify(v,null,2)+'\n');
let last=0,stopped=false,stageId=null;
async function net(url,o={}){
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname.endsWith('/profiles/'+report.profile+'.brf'))return new Response(fs.readFileSync('profiles/'+report.profile+'.brf','utf8'));
 assert.equal(u.origin,'https://brouter.de');assert.ok(['/brouter','/brouter/profile'].includes(u.pathname));
 if(stopped||report.requests.length>=3)throw Object.assign(Error('Public service test stopped'),{code:'BROUTER_BACKOFF'});
 assert.ok(['s4','s6'].includes(stageId));
 if(o.method!=='POST')assert.equal(u.searchParams.get('alternativeidx'),'1');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));
 const item={stageId,phase:o.method==='POST'?'profile':'route'};report.requests.push(item);
 if(o.method==='POST')item.sha256=crypto.createHash('sha256').update(o.body).digest('hex');
 try{
  const response=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io','User-Agent':'B_Navi development Dig alternative smoke (Penta2026/b_navi)'}});
  const body=await response.text();item.http=response.status;item.cors=response.headers.get('access-control-allow-origin');
  if(!response.ok){stopped=true;item.detail=body.slice(0,600)}
  if(!['*','https://penta2026.github.io'].includes(item.cors)){stopped=true;throw Error('CORS unavailable')}
  if(response.ok&&item.phase==='route')fs.writeFileSync(path.join(folder,stageId+'-raw.json'),body);
  return new Response(body,{status:response.status,headers:response.headers});
 }catch(e){stopped=true;item.error=String(e.message||e);throw e}
 finally{last=Date.now();save('report',report)}
}
(async()=>{
 const basePlan=compile(0),altPlan=compile(1);assert.deepEqual(basePlan.stages,prior.stages);
 const base=dig.candidate({...saved,regionalPlan:basePlan});report.baseline={meters:base.meters,overlap:base.overlap.ratio};
 let replayCalls=0;
 const baseSession=adapter.create(basePlan,{query:async(points,v,m,f,on,custom,opts)=>{
  replayCalls++;const x=saved.results.find(x=>JSON.stringify([x.stage.from,x.stage.to])===JSON.stringify(points));assert.ok(x);assert.equal(x.stage.kind,'road');assert.equal(v,0);assert.deepEqual(custom,prior.custom);
  const track=client.trackFromGeoJSON(x.result.evidence);return {baseProfile:x.result.profile,track,gpx:x.result.gpx,profile:x.result.requestedProfile,regionalEvidence:x.result.evidence};
 }});
 const replay=await baseSession.resume();assert.equal(replay.status,'complete');assert.equal(replayCalls,4);report.replayCalls=replayCalls;
 const session=adapter.create(altPlan,{netFetch:net,onProgress:s=>{stageId=s.nextStage;save('snapshot',s);}});
 const result=await session.resume();report.status=result.status;report.completed=result.completed;report.total=result.total;report.failure=result.failure;
 if(result.status==='complete'){
  const candidate=dig.candidate({...result,regionalPlan:altPlan}),group=dig.add(dig.add(null,base),candidate);
  report.alternative={meters:candidate.meters,overlap:candidate.overlap.ratio,closure:candidate.closureMeters,walkingMeters:candidate.walkingMeters,duplicate:group.duplicate,accepted:group.candidates.length,rejected:group.rejected};
  assert.equal(report.requests.filter(x=>x.phase==='route').length,2);
 }else{save('checkpoint',session.checkpoint());process.exitCode=1}
})().catch(e=>{report.status='failed';report.error=String(e.message||e);process.exitCode=1}).finally(()=>{save('report',report);console.log('DIG_ALT_RESULT='+JSON.stringify(report))});
