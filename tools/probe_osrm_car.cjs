// One live, non-personal city-centre request. No retries, no BRouter load.
const c=require('../public-brouter-client.js');
(async()=>{
 const points=[[34.397,132.459],[34.685,135.804]];
 const r=await c.queryCarFallback(points,async (url,opts)=>{
  const response=await fetch(url,{...opts,headers:{Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(response.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  return response;
 });
 if(r.track.meters<200000||r.track.meters>650000||r.track.cues.length<1)throw Error('Unreasonable route');
 console.log('LIVE PASS',Math.round(r.track.meters/1000),'km',r.track.points.length,'points',r.track.cues.length,'cues');
})().catch(e=>{console.error(e.message);process.exitCode=1});
