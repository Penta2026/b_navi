const fs=require('node:fs'),crypto=require('node:crypto');
const c=require('../public-brouter-client.js'),{uiGeneralSettings}=require('./general_ui_settings.cjs');
const root='https://penta2026.github.io/b_navi/';
global.location={href:root};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,16);
(async()=>{
 let html;
 for(const path of ['index.html','sw.js','app.js?v=20261216-stable-rollback-v1','public-brouter-client.js?v=20261216-stable-rollback-v1','dig-loop-core.js?v=20261216-stable-rollback-v1']){
  try{
   const r=await fetch(root+path,{cache:'no-store',signal:AbortSignal.timeout(15000)});
   const body=await r.text(),local=fs.readFileSync(path.split('?')[0],'utf8');
   console.log('DEPLOY',path,r.status,'remote',sha(body),'local',sha(local),'match',body===local);
   if(path.startsWith('app.js'))console.log('DEPLOY VERSION',body.match(/const BNAVI_RUNNING_VERSION='([^']+)'/)?.[1]);
  }catch(e){console.log('DEPLOY ERROR',path,e.message,e.cause?.code)}
 }
 const points=[[34.397,132.459],[34.40631,132.476]];
 let last=0;
 const r=await c.query(points,2,1,async(url,opts)=>{
  if(String(url).endsWith('.brf'))return new Response(fs.readFileSync('profiles/'+String(url).split('/').at(-1),'utf8'));
  const pause=Math.max(0,last+3000-Date.now());if(pause)await new Promise(r=>setTimeout(r,pause));last=Date.now();
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:root,'User-Agent':'B_Navi development diagnostic (Penta2026/b_navi)'}});
  console.log('LIVE HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'),'stage',String(url).endsWith('/profile')?'profile':'route');
  if(!response.ok)console.log('LIVE ERROR BODY',(await response.clone().text()).slice(0,300));
  return response;
 },p=>console.log('LIVE PROGRESS',p.message),uiGeneralSettings(null,false,2),{reviewArrival:true,allowLongGeneral:true,allowCarFallback:true});
 console.log('LIVE PASS',r.track.meters,r.track.points.length,r.track.cues.length,r.profile);
})().catch(e=>{console.error('LIVE FAIL',e.message,e.code,e.cause?.code);process.exitCode=1});
