/* Public representative coordinates, no user pins. One bounded live run. */
const fs=require('node:fs'),path=require('node:path');
const P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),S=require('../regional-stage-runner.js'),A=require('../regional-kanmon.js'),C=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const points=[[34.397,132.459],[31.2528,130.6331]],regions=['honshu','kyushu'],catalogue=G.createCatalogue(require('../data/regional_gateways.json'));
const custom={preferences:{view:'normal',ride:'cruise',cruiseWidth:'onehalf',backroad:true,coast:false,signalUltra:false}};
const spec={points,regions,vehicle:2,journey:'guide',style:'fasttravel_priority',options:{custom,request:{}},ferryPolicy:'avoid',highwayPolicy:'ask',profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v5',catalogue,enableKanmonIC:true};
const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-highway')]));
const p=S.compile({...spec,selection,approvals:['kanmon-highway']});
let calls=0,last=0,stopped=false;
fs.mkdirSync('fasttravel-live-evidence',{recursive:true});
const net=async(u,o={})=>{
 const url=new URL(u);
 if(url.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_big_(general|fasttravel_priority)\.brf$/.test(url.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(url.pathname),'utf8'));
 if(stopped||calls>=7||url.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(url.pathname))throw Object.assign(Error('public request limit or paused'),{code:'BROUTER_BACKOFF'});
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));calls++;
 try{const r=await fetch(u,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/'}});const body=await r.text();console.log('LIVE_HTTP',calls,r.status);fs.writeFileSync('fasttravel-live-evidence/'+calls+'.txt',body);if(!r.ok)stopped=true;return new Response(body,{status:r.status,headers:r.headers});}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 const r=await A.create(p,{netFetch:net,onProgress:s=>console.log('LIVE_FAST',s.completed,s.total,s.status,s.failure?.message||'')}).resume();
 fs.writeFileSync('fasttravel-live-evidence/snapshot.json',JSON.stringify(r));
 if(r.status!=='complete')throw Error(r.completed+'/'+r.total+' '+r.failure?.message);
 const roads=r.results.filter(x=>x.stage.kind==='road').map(x=>{
  const rows=x.result.evidence.features.find(f=>f.geometry.type==='LineString').properties.messages,h=rows[0],wi=h.indexOf('WayTags'),di=h.indexOf('Distance');
  return {stage:x.stage.id,meters:x.result.meters,motorwayMeters:rows.slice(1).filter(row=>/(?:^|\s)highway=motorway(?:_link)?(?:\s|$)/.test(row[wi])).reduce((n,row)=>n+Number(row[di]),0)};
 });
 if(roads.some(x=>x.motorwayMeters<=0))throw Error('expected motorway use on both sides');
 console.log('LIVE_FAST_PASS',JSON.stringify({completed:r.completed,total:r.total,meters:r.results.reduce((n,x)=>n+x.result.meters,0),roads,calls}));
})().catch(e=>{console.error('LIVE_FAST_FAIL',e.message);process.exitCode=1});
