const fs=require('node:fs'),c=require('../public-brouter-client.js'),{uiGeneralSettings}=require('./general_ui_settings.cjs');
global.location={href:'https://penta2026.github.io/b_navi/'};
(async()=>{
 const points=[[34.397,132.459],[33.93,130.96]];
 let last=0;
 const net=async(url,opts)=>{
  if(String(url).endsWith('.brf'))return new Response(fs.readFileSync('profiles/'+String(url).split('/').at(-1),'utf8'));
  const wait=Math.max(0,last+2500-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));last=Date.now();
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(response.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  return response;
 };
 if(process.argv[2]!=='push'){
 const big=await c.query(points,2,1,net,null,uiGeneralSettings(null,false,2),{allowLongGeneral:true,reviewArrival:true});
 if(!big.kanmonAudit||!big.track.cues.length)throw Error('big route invalid');
 console.log('LIVE BIG PASS',big.track.meters,big.track.points.length,big.track.cues.length,JSON.stringify(big.kanmonAudit));
 }
 if(process.argv[2]!=='big'){
 const push=await c.queryKanmonPush(points,net,null,uiGeneralSettings(null,false,0));
 if(push.legs.length!==2||push.legs.some(x=>!x.track.cues.length))throw Error('push route invalid');
 console.log('LIVE PUSH PASS',JSON.stringify(push.legs.map(x=>({meters:x.track.meters,points:x.track.points.length,cues:x.track.cues.length,first:x.track.points[0],last:x.track.points.at(-1)}))));
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
