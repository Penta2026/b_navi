const fs=require('node:fs'),c=require('../public-brouter-client.js'),t=require('../route-tuning.js'),loop=require('../dig-loop-core.js'),access=require('../dig-access.js'),small=require('../shimanami-web-router.js'),big=require('../shimanami-big-router.js'),{uiQuery}=require('./dig_ui_query.cjs');
global.location={href:'https://penta2026.github.io/b_navi/'};
(async()=>{
 const a=[34.397,132.459],b=[34.408,131.399],points=[a,b,a],opts={...t.normalizePreferences(null),terrain:'none'};
 let last=0;
 const net=async(u,o)=>{
  const s=String(u);if(s.endsWith('.brf'))return new Response(fs.readFileSync('profiles/'+s.split('/').at(-1),'utf8'));
  const wait=Math.max(0,last+2500-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));last=Date.now();
  const r=await fetch(u,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development smoke test (Penta2026/b_navi)'}});
  console.log('HTTP',r.status,'CORS',r.headers.get('access-control-allow-origin'));
  if(!['*','https://penta2026.github.io'].includes(r.headers.get('access-control-allow-origin')))throw Error('CORS not verified');
  if(s.includes('/brouter?')&&r.ok){
   const d=await r.clone().json(),p=d.features.find(f=>f.geometry.type==='LineString').properties,rows=p.messages,h=rows[0],i=h.indexOf('WayTags');
   if(i<0||rows.length<2)throw Error('No road tags');
   const bad=rows.slice(1).filter(x=>/(?:^|\s)(?:highway=motorway(?:_link)?|motorroad=yes|toll=yes|motorcycle=no|access=no|access=private|motor_vehicle=no|vehicle=no|route=ferry)(?:\s|$)/.test(x[i]));
   console.log('WayTags audit',rows.length-1,bad.length);if(bad.length)throw Error('Forbidden tags');
  }return r;
 };
 const query=uiQuery(opts,net,c,access,small,big);
 const r=await loop.generate({points,vehicle:1,style:'smart',query,onProgress:console.log});
 if(!r.baseline.profile.includes('ディグ長距離')||!r.candidates.length||r.candidates.some(x=>!x.profile.includes('ディグ長距離')||!x.track.cues.length))throw Error('No verified DIG candidate');
 console.log('LIVE DIG PASS',JSON.stringify({baseline:r.baseline.meters,candidates:r.candidates.map(x=>({meters:x.meters,points:x.track.points.length,cues:x.track.cues.length,overlap:x.overlap.ratio})),errors:r.errors}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
