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
if(process.argv[2]==='--dig-road-fixture'){
 const dir=process.argv[3];if(!dir)throw Error('previous evidence directory required');
 const prior=JSON.parse(fs.readFileSync(path.join(dir,'dig-big-smart-report.json'),'utf8'));
 if(prior.id!=='dig-big-smart'||prior.status!=='failed'||prior.snapshot.completed!==0||prior.snapshot.failure.stageId!=='s1'||!prior.snapshot.failure.message.includes('699m'))throw Error('unexpected prior failure');
 const raw=JSON.parse(fs.readFileSync(path.join(dir,'dig-big-smart-s1-raw.json'),'utf8'));
 const snapped=client.trackFromGeoJSON(raw).points[0],distance=Math.hypot((snapped[0]-D[0])*111195,(snapped[1]-D[1])*111195*Math.cos(D[0]*Math.PI/180));
 if(!Number.isFinite(distance)||distance<650||distance>750)throw Error('unexpected prior road point');
 selected=[{...cases[1],id:'dig-big-smart-road-fixture',points:[snapped,K,snapped],fixture:{original:D,revised:snapped,sourceRun:49942519920,sourceStage:'s1',offsetMeters:distance}}];
 console.log('REVISED_TEST_FIXTURE='+JSON.stringify(selected[0].fixture));
}else if(process.argv[2])throw Error('unknown option');
const folder='regional-trip-evidence';fs.mkdirSync(folder,{recursive:true});
const save=(name,v)=>fs.writeFileSync(path.join(folder,name+'.json'),JSON.stringify(v,null,2)+'\n');
let lastEnd=0,serviceStopped=false;
async function run(test){
 const report={id:test.id,points:test.points,regions:test.regions,journey:test.journey,style:test.style,vehicle:test.vehicle,custom:test.custom,fixture:test.fixture??null,requests:[],status:'not-run',navigable:false,startedAt:new Date().toISOString()};
 let stageId=null;
 const spec={...test,options:{custom:test.custom,request:{}},ferryPolicy:'avoid',highwayPolicy:'ask',catalogue:g.createCatalogue(require('../data/regional_gateways.json')),profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1',enableKanmonIC:true};
 const plan=policy.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-highway')]));
 const compiled=runner.compile({...spec,selection,approvals:['kanmon-highway']});
 report.profile=compiled.context.profile;report.stages=compiled.stages;save(test.id+'-report',report);
 if(!compiled.executable)throw Error('compile unresolved: '+JSON.stringify(compiled.unresolved));
 const net=async(url,o={})=>{
  const u=new URL(url);
  if(u.origin==='https://penta2026.github.io'&&u.pathname.startsWith('/b_navi/profiles/')&&u.pathname.endsWith('.brf')){
   if(path.basename(u.pathname)!==report.profile+'.brf')throw Error('BRF identity mismatch');
   return new Response(fs.readFileSync(path.join('profiles',report.profile+'.brf'),'utf8'));
  }
  if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname))throw Error('unexpected endpoint');
  if(serviceStopped||report.requests.length>=test.limit){serviceStopped=true;throw Object.assign(Error('Public service test stopped; no retry'),{code:'BROUTER_BACKOFF'})}
  const delay=Math.max(0,5000-(Date.now()-lastEnd));if(delay)await new Promise(r=>setTimeout(r,delay));
  const item={stageId,phase:o.method==='POST'?'profile':'route',startedAt:new Date().toISOString()};
  report.requests.push(item);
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
 const session=adapter.create(compiled,{netFetch:net,query:async(...args)=>client.query(...args),onProgress:s=>{
  stageId=s.nextStage;report.snapshot={status:s.status,total:s.total,completed:s.completed,nextStage:s.nextStage,failure:s.failure,navigable:s.navigable,results:s.results.map(({stage,result})=>({id:stage.id,kind:stage.kind,profile:result.profile,meters:result.meters,points:result.points.length,start:result.points[0],end:result.points.at(-1)}))};
  save(test.id+'-snapshot',s);save(test.id+'-report',report);
  console.log(test.id,s.status,s.completed+'/'+s.total,s.failure?.message||'');
 }});
 const result=await session.resume();
 report.status=result.status;report.finishedAt=new Date().toISOString();report.meters=result.results.reduce((n,x)=>n+x.result.meters,0);
 if(result.status==='complete'&&(result.completed!==compiled.stages.length||result.navigable!==false))throw Error('invalid completion');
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
