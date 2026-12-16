const fs=require('node:fs'),c=require('../public-brouter-client.js'),{uiGeneralSettings}=require('./general_ui_settings.cjs');
global.location={href:'https://penta2026.github.io/b_navi/'};
(async()=>{
 const points=[[34.397,132.459],[33.5902,130.4017]],custom=uiGeneralSettings(null,false,1);
 let last=0;
 const result=await c.query(points,1,1,async(url,opts)=>{
  if(String(url).endsWith('.brf'))return new Response(fs.readFileSync('profiles/bn_125_general.brf','utf8'));
  const wait=Math.max(0,last+2500-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));last=Date.now();
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(response.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  if(String(url).includes('/brouter?')&&response.ok){const raw=await response.clone().json(),p=raw.features.find(x=>x.geometry.type==='LineString').properties,rows=p.messages,head=rows[0],ix=head.indexOf('Distance');console.log('Road row distance sum',rows.slice(1).reduce((a,x)=>a+Number(x[ix]),0),'track-length',p['track-length'],'last row',rows.at(-1).slice(0,4));}
  return response;
 },p=>console.log(p.phase,p.message),custom,{allowLongGeneral:true,reviewArrival:true,allowCarFallback:true});
 if(!result.kanmonAudit||result.track.meters<200000||result.track.meters>500000||!result.track.cues.length)throw Error('Live Kanmon route invalid');
 console.log('LIVE PASS',result.track.meters,'m',result.track.points.length,'points',result.track.cues.length,'cues',JSON.stringify(result.kanmonAudit));
})().catch(e=>{console.error(e.message);process.exitCode=1});
