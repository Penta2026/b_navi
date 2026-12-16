// One public BRouter route, non-personal city-centre coordinates only.
const c=require('../public-brouter-client.js'),fs=require('node:fs');
const {uiGeneralSettings}=require('./general_ui_settings.cjs');
const tuning=require('../route-tuning.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
(async()=>{
 const points=[[34.397,132.459],[34.685,135.804]];
 const custom=uiGeneralSettings();
 console.log('Actual UI standard settings',JSON.stringify(custom));
 const result=await c.query(points,2,1,async(url,opts)=>{
  if(String(url).endsWith('/profile')){
   const baseline=fs.readFileSync('profiles/bn_big_general.brf','utf8');
   if(opts.body!==c.longGeneralProfile(tuning.tuneProfile(baseline,custom,2,1)))throw Error('UI compiled profile mismatch');
   console.log('Actual UI compiled BRF with long-search confirmed');
  }
  if(String(url).endsWith('.brf'))return new Response(fs.readFileSync('profiles/bn_big_general.brf','utf8'));
  const response=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',response.status,'CORS',response.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(response.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  if(String(url).includes('/brouter?')&&response.ok){
   const raw=await response.clone().json();const feat=raw.features?.find(x=>x.geometry?.type==='LineString');const p=feat?.properties||{};
   console.log('GeoJSON properties',Object.keys(p),'distance fields',Object.entries(p).filter(([k])=>/length|distance/i.test(k)),'hint sample',JSON.stringify(p.voicehints?.slice(0,3)),'points',feat?.geometry?.coordinates?.length);
   const rows=p.messages,head=rows?.[0],idx=head?.indexOf('WayTags');
   if(!Array.isArray(rows)||idx<0||!Number.isInteger(idx)||rows.length<2)throw Error('No road tags for live audit');
   const forbidden=rows.slice(1).filter(row=>/(?:^|\s)(?:highway=motorway(?:_link)?|motorroad=yes|toll=yes|motorcycle=no|access=no|access=private|motor_vehicle=no|vehicle=no)(?:\s|$)/.test(row[idx]||''));
   console.log('WayTags audit',rows.length-1,'rows',forbidden.length,'forbidden matches');
   if(forbidden.length)throw Error('Forbidden road tags detected');
   console.log('messages sample',JSON.stringify(p.messages?.slice(0,4)).slice(0,2500));
  }
  return response;
 },p=>console.log(p.phase,p.message),custom,{allowLongGeneral:true,reviewArrival:true,allowCarFallback:true});
 console.log('Parsed track',result.track.meters,result.track.points.length,result.track.cues.length,'hints',result.track.hintCount);
 if(!result.profile.includes('近似探索'))throw Error('Long-general profile not selected');
 if(!result.track.meters||result.track.meters<200000||result.track.meters>700000||!result.track.cues.length)throw Error('Route length or cues invalid');
 console.log('LIVE PASS',Math.round(result.track.meters/1000),'km',result.track.points.length,'points',result.track.cues.length,'cues',result.elapsedMs,'ms');
})().catch(e=>{console.error(e.message);process.exitCode=1});
