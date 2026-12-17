/* Live end-to-end regional adapter smoke. Not browser adoption.
 * Sequential, no repeated public request after an HTTP/network error.
 * Retain each verified stage even if a later one fails.
 */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),runner=require('../regional-stage-runner.js'),adapter=require('../regional-kanmon.js'),client=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const H=[34.397,132.459],K=[33.883,130.875],D=[34.07,130.94];
const custom={preferences:{view:'normal',ride:'normal',cruiseWidth:'standard',backroad:false,coast:false,signalUltra:false}};
const cases=[
 {id:'guide-big-general',vehicle:2,journey:'guide',style:'general',points:[H,K],regions:['honshu','kyushu'],custom,limit:5},
 {id:'dig-big-smart',vehicle:2,journey:'dig',style:'smart',points:[D,K,D],regions:['honshu','kyushu','honshu'],custom:{preferences:{...custom.preferences,terrain:'auto'}},limit:9}
];
// Retry only the failed Dig test with an explicitly revised test fixture.
// This is NOT automatic snapping or modification of a real user's waypoint.
let selected=cases;
const roadD=[34.074044,130.945816]; // actual successful Dig start/end, run 49942814231
const sampleOptions={...custom.preferences,view:'scenic',ride:'cruise',cruiseWidth:'onehalf',backroad:true};
const representatives=[
 {id:'guide-50-beginner',vehicle:0,journey:'guide',style:'beginner',points:[roadD,K],regions:['honshu','kyushu'],custom,crossing:'kanmon-walk',limit:3},
 {id:'guide-125-explore',vehicle:1,journey:'guide',style:'explore',points:[roadD,K],regions:['honshu','kyushu'],custom:{preferences:sampleOptions},crossing:'kanmon-road',limit:5},
 {id:'dig-50-adventure',vehicle:0,journey:'dig',style:'adventure',points:[roadD,K,roadD],regions:['honshu','kyushu','honshu'],custom:{preferences:{...sampleOptions,terrain:'auto'}},crossing:'kanmon-walk',limit:5},
 {id:'dig-125-luxury',vehicle:1,journey:'dig',style:'luxury',points:[roadD,K,roadD],regions:['honshu','kyushu','honshu'],custom:{preferences:{...custom.preferences,terrain:'auto'}},crossing:'kanmon-road',limit:8},
 {id:'guide-big-fast-tunnel',vehicle:2,journey:'guide',style:'fasttravel_priority',points:[K,roadD],regions:['kyushu','honshu'],custom:{preferences:sampleOptions},crossing:'kanmon-road',limit:5}
];
if(process.argv[2]==='--dig-road-fixture'){
 const dir=process.argv[3];if(!dir)throw Error('previous evidence directory required');
 const prior=JSON.parse(fs.readFileSync(path.join(dir,'dig-big-smart-report.json'),'utf8'));
 if(prior.id!=='dig-big-smart'||prior.status!=='failed'||prior.snapshot.completed!==0||prior.snapshot.failure.stageId!=='s1'||!prior.snapshot.failure.message.includes('699m'))throw Error('unexpected prior failure');
 const raw=JSON.parse(fs.readFileSync(path.join(dir,'dig-big-smart-s1-raw.json'),'utf8'));
 const snapped=client.trackFromGeoJSON(raw).points[0],distance=Math.hypot((snapped[0]-D[0])*111195,(snapped[1]-D[1])*111195*Math.cos(D[0]*Math.PI/180));
 if(!Number.isFinite(distance)||distance<650||distance>750)throw Error('unexpected prior road point');
 selected=[{...cases[1],id:'dig-big-smart-road-fixture',points:[snapped,K,snapped],fixture:{original:D,revised:snapped,sourceRun:49942519920,sourceStage:'s1',offsetMeters:distance}}];
 console.log('REVISED_TEST_FIXTURE='+JSON.stringify(selected[0].fixture));
}else if(process.argv[2]==='--representatives')selected=representatives;
else if(process.argv[2]==='--resume-50'){
 if(!process.argv[3])throw Error('previous evidence directory required');
 selected=[{...representatives[2],id:'dig-50-adventure-resume',limit:2,resumeDir:process.argv[3]}];
}else if(process.argv[2]==='--resume-125'){
 if(!process.argv[3])throw Error('previous evidence directory required');
 selected=[{...representatives[3],id:'dig-125-luxury-resume',limit:8,resume125Dir:process.argv[3]}];
}else if(process.argv[2]==='--kanmon-fix-live'){
 const base=policy.makeLandHints(require('../data/japan_coast_reference.json'));
 const regions=pts=>pts.map(p=>policy.kanmonLandHint(base,p).region);
 selected=[{id:'guide-big-fast-bridge',vehicle:2,journey:'guide',style:'fasttravel_priority',points:[H,K],regions:regions([H,K]),custom:null,crossing:'kanmon-highway',limit:5},{id:'dig-big-luxury-coastal',vehicle:2,journey:'dig',style:'luxury',points:[H,K,H],regions:regions([H,K,H]),custom:{preferences:{...custom.preferences,terrain:'auto',mountain:false,river:false}},crossing:'kanmon-road',limit:8}];
}
else if(process.argv[2]==='--125-dig-full-live'){
 const h=policy.makeLandHints(require('../data/japan_coast_reference.json'));const points=[H,K,H];
 selected=[{id:'dig-125-luxury-long',vehicle:1,journey:'dig',style:'luxury',points,regions:points.map(p=>policy.kanmonLandHint(h,p).region),custom:{preferences:{...custom.preferences,terrain:'auto',mountain:false,river:false}},crossing:'kanmon-road',limit:8}];
}
else if(process.argv[2]==='--fast-tunnel-only')selected=[representatives[4]];
else if(process.argv[2]==='--acceptance'){
 const dir=process.argv[3];if(!dir)throw Error('verified 125 guide evidence required');
 const old=JSON.parse(fs.readFileSync(path.join(dir,'guide-125-explore-snapshot.json'),'utf8'));
 if(old.status!=='complete'||old.completed!==3)throw Error('125 guide evidence incomplete');
 const hint=policy.makeLandHints(require('../data/japan_coast_reference.json'));
 function pick(x,region,atEnd){
  const t=client.trackFromGeoJSON(x.result.evidence);
  client.auditRegionalRoad(x.result.evidence,t,1);
  const pts=atEnd?[...t.points].reverse():t.points;let meters=0;
  for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];meters+=Math.hypot((b[0]-a[0])*111195,(b[1]-a[1])*111195*Math.cos(a[0]*Math.PI/180));if(meters>=3000&&hint(b).region===region)return b;if(meters>20000)break}
  throw Error('No audited compact fixture on '+region);
 }
 const h=pick(old.results[0],'honshu',true),k=pick(old.results[2],'kyushu',false);
 const preferences={...custom.preferences,terrain:'auto',mountain:false,river:false};
 const fixture={sourceRun:49943389629,source:'audited 125 guide road points',original:[roadD,K],revised:[h,k],compact:true};
 selected=[
  {...representatives[3],id:'dig-125-luxury-compact',points:[h,k,h],custom:{preferences},limit:8,fixture},
  {...representatives[4],id:'guide-big-fast-tunnel-compact',points:[k,h],limit:5,fixture},
  {id:'general-125-compact',vehicle:1,journey:'guide',style:'general',points:[h,k,h],regions:['honshu','kyushu','honshu'],custom:null,crossing:'kanmon-road',limit:8,fixture}
 ];
 console.log('ACCEPTANCE_FIXTURE='+JSON.stringify(fixture));
}
else if(process.argv[2]==='--remaining-representatives')selected=representatives.slice(3);
else if(process.argv[2])throw Error('unknown option');
const folder='regional-trip-evidence';fs.mkdirSync(folder,{recursive:true});
const save=(name,v)=>fs.writeFileSync(path.join(folder,name+'.json'),JSON.stringify(v,null,2)+'\n');
let lastEnd=0,serviceStopped=false,externalCalls=0;
const globalLimit=selected.reduce((n,t)=>n+t.limit,0);
async function run(test){
 const report={id:test.id,points:test.points,regions:test.regions,journey:test.journey,style:test.style,vehicle:test.vehicle,custom:test.custom,fixture:test.fixture??null,requests:[],status:'not-run',navigable:false,startedAt:new Date().toISOString()};
 const crossing=test.crossing??'kanmon-highway';report.crossing=crossing;
 let stageId=null;
 const spec={...test,options:{custom:test.custom,request:{}},ferryPolicy:'avoid',highwayPolicy:crossing==='kanmon-highway'?'ask':'avoid',catalogue:g.createCatalogue(require('../data/regional_gateways.json')),profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1',enableKanmonIC:crossing==='kanmon-highway'};
 const plan=policy.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===crossing)]));
 const compiled=runner.compile({...spec,selection,approvals:[crossing]});
 report.profile=compiled.context.profile;report.stages=compiled.stages;save(test.id+'-report',report);
 if(!compiled.executable)throw Error('compile unresolved: '+JSON.stringify(compiled.unresolved));
 const kind=crossing==='kanmon-walk'?'push-walk':crossing==='kanmon-road'?'road-tunnel':'highway';
 if(compiled.stages.filter(s=>s.kind===kind).length!==test.regions.slice(1).filter((x,i)=>x!==test.regions[i]).length||compiled.stages.some(s=>s.kind!=='road'&&s.kind!==kind))throw Error('wrong crossing stages');
 const net=async(url,o={})=>{
  const u=new URL(url);
  if(u.origin==='https://penta2026.github.io'&&u.pathname.startsWith('/b_navi/profiles/')&&u.pathname.endsWith('.brf')){
   const source=path.basename(u.pathname);
   if(source!==report.profile+'.brf'&&!(report.profile==='bn_big_fasttravel_priority'&&crossing==='kanmon-highway'&&stageId==='s2'&&source==='bn_big_general.brf')&&!(test.vehicle===1&&test.journey==='dig'&&compiled.stages.find(s=>s.id===stageId)?.kind==='road-tunnel'&&source==='bn_125_general.brf'))throw Error('BRF identity mismatch');
   return new Response(fs.readFileSync(path.join('profiles',source),'utf8'));
  }
  if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname))throw Error('unexpected endpoint');
  if(serviceStopped||report.requests.length>=test.limit||externalCalls>=globalLimit){serviceStopped=true;throw Object.assign(Error('Public service test stopped; no retry'),{code:'BROUTER_BACKOFF'})}
  const delay=Math.max(0,5000-(Date.now()-lastEnd));if(delay)await new Promise(r=>setTimeout(r,delay));
  const item={stageId,phase:o.method==='POST'?'profile':'route',startedAt:new Date().toISOString()};
  report.requests.push(item);externalCalls++;
  if(o.method==='POST')item.brfSha256=crypto.createHash('sha256').update(o.body).digest('hex');
  else item.lonlats=u.searchParams.get('lonlats');
  try{
   const response=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development full trip smoke (Penta2026/b_navi)'}});
   const body=await response.text();item.http=response.status;item.cors=response.headers.get('access-control-allow-origin');item.bytes=Buffer.byteLength(body);
   if(!response.ok||!['*','https://penta2026.github.io'].includes(item.cors)){serviceStopped=true;item.detail=body.slice(0,600);if(response.ok)throw Error('CORS missing');}
   if(item.phase==='route'&&response.ok)fs.writeFileSync(path.join(folder,test.id+'-'+stageId+'-raw.json'),body);
   return new Response(body,{status:response.status,headers:response.headers});
  }catch(e){serviceStopped=true;item.error=String(e.message||e);throw e}
  finally{lastEnd=Date.now();save(test.id+'-report',report)}
 };
 let checkpoint=null;
 if(test.resumeDir){
  const assert=require('node:assert/strict'),old=JSON.parse(fs.readFileSync(path.join(test.resumeDir,'dig-50-adventure-report.json'),'utf8')),saved=JSON.parse(fs.readFileSync(path.join(test.resumeDir,'dig-50-adventure-snapshot.json'),'utf8'));
  assert.equal(old.id,'dig-50-adventure');assert.equal(old.status,'service-paused');assert.equal(saved.status,'service-paused');assert.equal(saved.completed,5);assert.equal(saved.nextStage,'s6');assert.match(saved.failure.message,/watchdog/);
  for(const field of ['vehicle','journey','style','points','regions','custom','profile','stages','crossing'])assert.deepEqual(old[field],report[field],field);
  for(const x of saved.results){if(x.stage.kind==='push-walk')continue;const raw=JSON.parse(fs.readFileSync(path.join(test.resumeDir,'dig-50-adventure-'+x.stage.id+'-raw.json'),'utf8'));assert.deepEqual(x.result.evidence,raw);}
  checkpoint={version:1,planKey:runner.planKey(compiled),createdAt:Date.parse(old.startedAt),results:saved.results};
  // Offline fault injection using original time only for replay, never to bypass live expiry.
  let replayCalls=0;
  const replay=adapter.create(compiled,{checkpoint,clock:()=>checkpoint.createdAt+1000,query:async(points)=>{replayCalls++;assert.deepEqual(points,[compiled.stages[5].from,compiled.stages[5].to]);throw Object.assign(Error('watchdog replay'),{code:'BROUTER_WATCHDOG'})}});
  const stopped=await replay.resume();assert.equal(stopped.status,'service-paused');assert.equal(stopped.completed,5);assert.equal(replayCalls,1);
  assert.deepEqual(stopped.results,saved.results);
  assert.throws(()=>adapter.create({...compiled,context:{...compiled.context,options:{...compiled.context.options,custom:null}}},{checkpoint,clock:()=>checkpoint.createdAt+1000}),/条件/);
  report.restoredFrom={run:49943389629,completed:5,replayRequests:0,replayMissingStageCalls:replayCalls,createdAt:checkpoint.createdAt};
  save(test.id+'-report',report);console.log('CHECKPOINT_REPLAY_PASS='+JSON.stringify(report.restoredFrom));
 }
 if(test.resume125Dir){
  const assert=require('node:assert/strict'),dir=test.resume125Dir,old=JSON.parse(fs.readFileSync(path.join(dir,'dig-125-luxury-report.json'),'utf8')),saved=JSON.parse(fs.readFileSync(path.join(dir,'dig-125-luxury-snapshot.json'),'utf8'));
  checkpoint=JSON.parse(fs.readFileSync(path.join(dir,'dig-125-luxury-checkpoint.json'),'utf8'));
  assert.equal(old.status,'service-paused');assert.equal(saved.completed,1);assert.equal(saved.nextStage,'s2');assert.match(saved.failure.message,/watchdog/);
  for(const field of ['vehicle','journey','style','points','regions','custom','profile','stages','crossing'])assert.deepEqual(old[field],report[field],field);
  assert.equal(checkpoint.planKey,runner.planKey(compiled));assert.deepEqual(checkpoint.results,saved.results);
  assert.deepEqual(saved.results[0].result.evidence,JSON.parse(fs.readFileSync(path.join(dir,'dig-125-luxury-s1-raw.json'),'utf8')));
  report.restoredFrom={run:49944466121,completed:1,createdAt:checkpoint.createdAt};
  save(test.id+'-report',report);
 }
 const session=adapter.create(compiled,{checkpoint,netFetch:net,query:async(...args)=>client.query(...args),onProgress:s=>{
  stageId=s.nextStage;report.snapshot={status:s.status,total:s.total,completed:s.completed,nextStage:s.nextStage,failure:s.failure,navigable:s.navigable,results:s.results.map(({stage,result})=>({id:stage.id,kind:stage.kind,profile:result.profile,meters:result.meters,points:result.points.length,start:result.points[0],end:result.points.at(-1)}))};
  save(test.id+'-snapshot',s);save(test.id+'-report',report);
  console.log(test.id,s.status,s.completed+'/'+s.total,s.failure?.message||'');
 }});
 const result=await session.resume();
 report.status=result.status;report.finishedAt=new Date().toISOString();report.meters=result.results.reduce((n,x)=>n+x.result.meters,0);
 report.roadMeters=result.results.filter(x=>x.stage.kind!=='push-walk').reduce((n,x)=>n+x.result.meters,0);
 report.referenceWalkMeters=result.results.filter(x=>x.stage.kind==='push-walk').reduce((n,x)=>n+x.result.meters,0);
 report.liveRoadStages=result.results.filter(x=>x.stage.kind!=='push-walk').length;
 for(const {stage,result:r} of result.results)if(stage.kind==='push-walk'&&(r.gpx!==null||r.cues.length||r.referenceOnly!==true))throw Error('walking reference mixed with riding guidance');
 if(result.status==='complete'&&test.journey==='dig'){const a=result.results[0].result.points[0],b=result.results.at(-1).result.points.at(-1);report.loopClosureMeters=Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos(a[0]*Math.PI/180));if(report.loopClosureMeters>30){report.status='failed';report.closureFailure='loop endpoint gap exceeds 30m';}}
 if(result.status==='complete'&&(result.completed!==compiled.stages.length||result.navigable!==false))throw Error('invalid completion');
 if(test.resumeDir&&report.requests.some(r=>r.stageId!=='s6'))throw Error('unexpected request for restored stage');
 if(test.resume125Dir&&report.requests.some(r=>r.stageId==='s1'))throw Error('unexpected request for restored stage');
 save(test.id+'-checkpoint',session.checkpoint());
 if(result.status==='complete')save(test.id+'-compiled',compiled);
 save(test.id+'-report',report);console.log('TRIP_RESULT='+JSON.stringify(report));
 return report;
}
(async()=>{
 let failed=false;
 for(const test of selected){
  if(serviceStopped){console.log('TRIP_SKIPPED='+test.id+' public service stopped');failed=true;continue}
  try{const r=await run(test);if(r.status!=='complete')failed=true}catch(e){console.error(test.id,e);failed=true}
 }
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
