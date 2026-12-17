/* Real public service test: public representative coordinates, not user pins. */
const fs=require('node:fs'),path=require('node:path');
const P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),R=require('../regional-stage-runner.js'),A=require('../regional-kanmon.js'),D=require('../regional-dig.js'),C=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const H=[34.397,132.459],K=[33.883,130.875],points=[H,K,H],regions=['honshu','kyushu','honshu'],id='kanmon-road';
const catalogue=G.createCatalogue(require('../data/regional_gateways.json')),hint0=P.makeLandHints(require('../data/japan_coast_reference.json')),hint=p=>P.kanmonLandHint(hint0,p);
const spec={points,regions,vehicle:1,journey:'dig',style:'luxury',options:{custom:{preferences:{view:'distance',ride:'efficient',terrain:'auto'}},request:{}},ferryPolicy:'avoid',highwayPolicy:'avoid',profileRevision:'phase6-20261217-v1',adapterRevision:'phase3-ic-preview-v3',catalogue};
const pol=P.plan(spec),selection=Object.fromEntries(pol.legs.map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===id)]));
const p=R.compile({...spec,selection,approvals:[id]});
let calls=0,last=0,stopped=false;
fs.mkdirSync('stable-live-evidence',{recursive:true});
const save=(name,x)=>fs.writeFileSync('stable-live-evidence/'+name+'.json',JSON.stringify(x));
const net=async(u,o={})=>{
 const url=new URL(u);
 if(url.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_125_(general|dig_luxury)\.brf$/.test(url.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(url.pathname),'utf8'));
 if(stopped||calls>=36||url.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(url.pathname))throw Object.assign(Error('public request limit or paused'),{code:'BROUTER_BACKOFF'});
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));calls++;
 try{const r=await fetch(u,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/'}});const body=await r.text();console.log('LIVE_HTTP',calls,r.status);fs.writeFileSync('stable-live-evidence/'+calls+'.txt',body);if(!r.ok)stopped=true;return new Response(body,{status:r.status,headers:r.headers});}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 const base=await A.create(A.stableBaselinePlan(p),{netFetch:net,stableBaseline:true,directBasic:true,onRepairProgress:console.log,onProgress:s=>console.log('LIVE_BASE',s.completed,s.total,s.status,s.failure?.message||'')}).resume();save('base',base);
 if(base.status!=='complete')throw Error('baseline '+base.completed+'/'+base.total+' '+base.failure?.message);
 A.composeStable(p,base,{status:'ready',results:[]});
 const dig=await A.create(p,{netFetch:net,stableBase:base,splitLongRoad:true,directBasic:true,onRepairProgress:console.log,onProgress:s=>console.log('LIVE_DIG',s.completed,s.total,s.status,s.failure?.message||'')}).resume();save('dig',dig);
 const result=A.composeStable(p,base,dig),item=D.candidate({...result,regionalPlan:p},{catalogue,hint});save('result',result);
 console.log('LIVE_STABLE_PASS',JSON.stringify({completed:result.completed,total:result.total,meters:item.meters,closure:item.closureMeters,fallback:item.generalFallbackStages,fallbackMeters:item.generalFallbackMeters,digStatus:dig.status,calls}));
})().catch(e=>{console.error('LIVE_STABLE_FAIL',e.message);process.exitCode=1});
