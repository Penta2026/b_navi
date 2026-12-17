/* Phase 3 live smoke: deliberately small, sequential, no repeated server requests.
 * Node 22+, repository root. Test one case per invocation.
 * A successful upload alone does NOT establish BRF parser acceptance.
 */
const fs=require('node:fs'),path=require('node:path');
const client=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const cases=['fast-road','fast-tunnel','bridge-down','bridge-up'];
const which=process.argv[2]||'fast-road';
if(!cases.includes(which))throw Error('Unknown smoke case: '+which);
const report={case:which,startedAt:new Date().toISOString(),requests:[],status:'not-run'};
let lastEnd=0,externalCalls=0;
async function net(url,opts={}){
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname.startsWith('/b_navi/profiles/')&&u.pathname.endsWith('.brf')){
  const name=path.basename(u.pathname);
  return new Response(fs.readFileSync(path.join(__dirname,'../profiles',name),'utf8'));
 }
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname))throw Error('Unexpected public endpoint');
 if(++externalCalls>2)throw Error('Live smoke request limit reached (no retry)');
 const wait=Math.max(0,5000-(Date.now()-lastEnd));if(wait)await new Promise(r=>setTimeout(r,wait));
 const item={phase:opts.method==='POST'?'profile-upload':'route',at:new Date().toISOString()};
 report.requests.push(item);
 if(item.phase==='profile-upload'){
  item.brfSha256=require('node:crypto').createHash('sha256').update(opts.body).digest('hex');
  item.brfBytes=Buffer.byteLength(opts.body);
 }
 try{
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke (Penta2026/b_navi)'}});
  const body=await response.text();item.http=response.status;item.cors=response.headers.get('access-control-allow-origin');item.bytes=Buffer.byteLength(body);
  if(!response.ok){item.detail=body.slice(0,800);throw Error('BRouter '+item.phase+' HTTP '+response.status+': '+item.detail)}
  if(!['*','https://penta2026.github.io'].includes(item.cors))throw Error('CORS not verified: '+item.phase);
  if(item.phase==='route'){fs.mkdirSync('regional-live-evidence',{recursive:true});fs.writeFileSync('regional-live-evidence/'+which+'-raw.json',body);}
  return new Response(body,{status:response.status,headers:response.headers});
 }catch(e){item.error=String(e.message||e);if(e.cause)item.cause=String(e.cause.code||e.cause.message||e.cause);throw e}
 finally{lastEnd=Date.now()}
}
async function main(){
 const custom={preferences:{view:'scenic',ride:'cruise',cruiseWidth:'onehalf',backroad:true,coast:true,signalUltra:true}};
 let result;
 if(which.startsWith('bridge-')){
  result=await client.queryKanmonHighwayPreview(which==='bridge-down'?'honshu-to-kyushu':'kyushu-to-honshu',net,p=>console.log(p.phase,p.message));
  if(!result.audit||result.navigable!==false)throw Error('Bridge diagnostic audit missing');
  report.route={meters:result.meters,points:result.points.length,baseProfile:result.baseProfile,audit:result.audit,navigable:false};
 }else{
  const tunnel=which==='fast-tunnel';
  const points=tunnel?[[33.975192,130.947495],[33.951447,130.969047]]:[[34.397,132.459],[34.4,132.46]];
  result=await client.query(points,2,3,net,p=>console.log(p.phase,p.message),custom,{regionalRoad:!tunnel,regionalTunnel:tunnel,allowCarFallback:false});
  if(result.baseProfile!=='bn_big_fasttravel_priority'||!(tunnel?result.kanmonAudit?.tunnelRows===1:result.regionalRoadAudit?.roadOnly))throw Error('Fasttravel identity or route audit missing');
  report.route={meters:result.track.meters,points:result.track.points.length,baseProfile:result.baseProfile,audit:tunnel?result.kanmonAudit:result.regionalRoadAudit,navigable:false};
 }
 report.status='pass';
}
main().catch(e=>{report.status='failed';report.error=String(e.message||e);process.exitCode=1}).finally(()=>{
 report.finishedAt=new Date().toISOString();fs.mkdirSync('regional-live-evidence',{recursive:true});fs.writeFileSync('regional-live-evidence/'+which+'-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
});
