/* Real public service smoke, only fixed public gate coordinates, no private pins. */
const fs=require('node:fs'),path=require('node:path'),c=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const N=[33.975192,130.947495],S=[33.951447,130.969047];let requests=0,last=0;
const net=async(u,o={})=>{
 const url=new URL(u);
 if(url.origin==='https://penta2026.github.io'&&url.pathname==='/b_navi/profiles/bn_big_general.brf')return new Response(fs.readFileSync('profiles/'+path.basename(url.pathname),'utf8'));
 if(url.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(url.pathname)||++requests>3)throw Error('unexpected request or limit');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));
 try{const res=await fetch(u,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/'}});console.log('LIVE_HTTP',requests,res.status);return res;}finally{last=Date.now()}
};
(async()=>{for(const pair of [[N,S],[S,N]]){
 const r=await c.query(pair,2,1,net,null,{preferences:{view:'scenic',ride:'efficient'}},{regionalTunnel:true,digStyle:'luxury',allowCarFallback:false});
 console.log('LIVE_TUNNEL_PASS',JSON.stringify({meters:r.track.meters,rows:r.kanmonAudit.tunnelRows,connector:r.connectorProfile}));
}})().catch(e=>{console.error('LIVE_TUNNEL_FAIL',e.message);process.exitCode=1});
