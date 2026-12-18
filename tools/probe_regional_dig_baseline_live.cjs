/* Bounded real general BRF baseline, one selected recorded loop only. */
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),records=require('../regional-dig-record.js'),baseline=require('../regional-dig-baseline.js'),dig=require('../regional-dig.js'),adapter=require('../regional-kanmon.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const deps={hint:policy.makeLandHints(require('../data/japan_coast_reference.json')),catalogue:g.createCatalogue(require('../data/regional_gateways.json'))};
const record=JSON.parse(fs.readFileSync(process.argv[2]+'/'+(process.argv[3]||'dig-50-adventure-resume-alt0')+'.json','utf8')),v=records.validate(record,deps),compiled=baseline.plan(v.candidate,deps);
const report={profile:compiled.context.profile,status:'not-run',requests:[],navigable:false};
let checkpoint=null;
if(process.argv[4]){
 const dir=process.argv[4],read=n=>JSON.parse(fs.readFileSync(dir+'/'+n+'.json','utf8'));
 const old=read('report'),snap=read('snapshot');checkpoint=read('checkpoint');
 assert.equal(old.profile,'bn_big_general');assert.equal(old.status,'service-paused');assert.equal(old.completed,5);assert.equal(snap.nextStage,'s6');assert.match(old.failure.message,/Public service limit/);
 assert.equal(checkpoint.planKey,require('../regional-stage-runner.js').planKey(compiled));assert.deepEqual(checkpoint.results,snap.results);
 for(const x of checkpoint.results)assert.deepEqual(x.result.evidence,read(x.stage.id+'-raw'));
 report.restoredFrom={run:49951751665,completed:5,createdAt:checkpoint.createdAt};
}
fs.mkdirSync('regional-baseline-evidence',{recursive:true});
let last=0,stopped=false,stageId=null;
const save=(name,x)=>fs.writeFileSync('regional-baseline-evidence/'+name+'.json',JSON.stringify(x,null,2)+'\n');
async function net(url,o={}){
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname.endsWith('/profiles/'+report.profile+'.brf'))return new Response(fs.readFileSync('profiles/'+report.profile+'.brf','utf8'));
 assert.equal(u.origin,'https://brouter.de');assert.ok(['/brouter','/brouter/profile'].includes(u.pathname));
 if(stopped||report.requests.length>=(checkpoint?2:compiled.context.vehicle===2?9:5))throw Object.assign(Error('Public service limit'),{code:'BROUTER_BACKOFF'});
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));
 if(checkpoint)assert.equal(stageId,'s6');const item={stageId,phase:o.method==='POST'?'profile':'route'};report.requests.push(item);
 if(o.method==='POST')item.sha256=crypto.createHash('sha256').update(o.body).digest('hex');
 try{const response=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io','User-Agent':'B_Navi development baseline smoke (Penta2026/b_navi)'}});const body=await response.text();item.http=response.status;item.cors=response.headers.get('access-control-allow-origin');if(!response.ok){stopped=true;item.detail=body.slice(0,600)}if(!['*','https://penta2026.github.io'].includes(item.cors)){stopped=true;throw Error('CORS unavailable')}if(response.ok&&item.phase==='route')fs.writeFileSync('regional-baseline-evidence/'+stageId+'-raw.json',body);return new Response(body,{status:response.status,headers:response.headers})}catch(e){stopped=true;item.error=String(e.message||e);throw e}finally{last=Date.now();save('report',report)}
}
(async()=>{const session=adapter.create(compiled,{checkpoint,netFetch:net,onProgress:s=>{stageId=s.nextStage;save('snapshot',s)}});const s=await session.resume();report.status=s.status;report.completed=s.completed;report.total=s.total;report.failure=s.failure;if(s.status!=='complete'){save('checkpoint',session.checkpoint());process.exitCode=1;return}const b=baseline.audit(v.candidate,deps,s);const group=baseline.apply(dig.add(null,v.candidate),b);report.baselineMeters=b.meters;report.roadMeters=b.roadMeters;report.walkingMeters=b.walkingMeters;report.candidateMeters=v.meters;report.accepted=group.candidates.length;report.maxMeters=b.meters*require('../dig-loop-core.js').DISTANCE_POLICY.max;save('baseline',b)})().catch(e=>{report.error=String(e.message||e);report.status='failed';process.exitCode=1}).finally(()=>{save('report',report);console.log('GENERAL_BASELINE_RESULT='+JSON.stringify(report))});
