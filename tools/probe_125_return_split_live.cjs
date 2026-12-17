/* Bounded real service test, representative coordinates from existing public fixtures. */
const fs=require('node:fs'),path=require('node:path');
const C=require('../public-brouter-client.js'),R=require('../regional-endpoint-repair.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const H=[34.397,132.459],G=[33.975192,130.947495],K=[33.883,130.875];
const custom={preferences:{view:'distance',ride:'efficient',terrain:'auto'}};
const plan={context:{vehicle:1,journey:'dig',style:'luxury',profile:'bn_125_dig_luxury',options:{custom,request:{}}},points:[H,K,H]};
const stage={id:'s6',leg:2,kind:'road',from:G,to:H,gateRole:'departure',crossingId:'kanmon-road',referenceOnly:true};
let calls=0,last=0,stopped=false;
fs.mkdirSync('return-live-evidence',{recursive:true});
const net=async(u,o={})=>{
 const url=new URL(u);
 if(url.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_125_(general|dig_luxury)\.brf$/.test(url.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(url.pathname),'utf8'));
 if(stopped||calls>=18||url.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(url.pathname))throw Error('public request limit or paused');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));calls++;
 try{const r=await fetch(u,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/'}});const body=await r.text();console.log('LIVE_HTTP',calls,r.status);fs.writeFileSync('return-live-evidence/'+calls+'.txt',body);if(!r.ok)stopped=true;return new Response(body,{status:r.status,headers:r.headers});}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 const seed=await C.query([H,G],1,1,net,null,null,{regionalRoad:true,allowCarFallback:false,reviewArrival:false,alternativeIndex:0});
 const r=await R.split(plan,stage,{reverseSeed:seed.regionalEvidence,custom,netFetch:net,onProgress:console.log});
 R.track(plan,stage,r);fs.writeFileSync('return-live-evidence/result.json',JSON.stringify(r));
 console.log('LIVE_RETURN_PASS',JSON.stringify({meters:r.meters,parts:r.evidence.parts.length,relocations:r.evidence.relocations??[],calls}));
})().catch(e=>{console.error('LIVE_RETURN_FAIL',e.message);process.exitCode=1});
