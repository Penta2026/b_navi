// One public BRouter route, non-personal city-centre coordinates only.
const c=require('../public-brouter-client.js'),fs=require('node:fs');
global.location={href:'https://penta2026.github.io/b_navi/'};
(async()=>{
 const points=[[34.397,132.459],[34.685,135.804]];
 const result=await c.query(points,2,1,async(url,opts)=>{
  if(String(url).endsWith('.brf'))return new Response(fs.readFileSync('profiles/bn_big_general.brf','utf8'));
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(response.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  return response;
 },p=>console.log(p.phase,p.message),null,{allowLongGeneral:true,reviewArrival:true});
 if(!result.track.meters||result.track.meters<200000||result.track.meters>700000||!result.track.cues.length)throw Error('Route length or cues invalid');
 console.log('LIVE PASS',Math.round(result.track.meters/1000),'km',result.track.points.length,'points',result.track.cues.length,'cues',result.elapsedMs,'ms');
})().catch(e=>{console.error(e.message);process.exitCode=1});
