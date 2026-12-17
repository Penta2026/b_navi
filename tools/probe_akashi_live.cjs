/* Phase 4.3 bounded live IC-only smoke test. No main deployment. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const client=require('../public-brouter-client.js'),akashi=require('../regional-akashi.js'),data=require('../data/akashi_ic_reference.json');
global.location={href:'https://penta2026.github.io/b_navi/'};
const folder='akashi-live-evidence';fs.mkdirSync(folder,{recursive:true});
let count=0,last=0,stopped=false;
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname==='/b_navi/profiles/bn_big_general.brf')return new Response(fs.readFileSync('profiles/bn_big_general.brf','utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=4)throw Error('unexpected or excess external request');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));count++;
 try{
  const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi phase4 AkashiNaruto research Penta2026/b_navi'}});
  const body=await r.text();console.log('HTTP',count,r.status,o.method||'GET');
  if(!r.ok){stopped=true;console.log(body.slice(0,600))}
  if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+count+'.json',body);
  return new Response(body,{status:r.status,headers:r.headers});
 }catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 for(const dir of ['honshu-to-shikoku','shikoku-to-honshu']){
  const r=await client.queryAkashiNarutoCrossing(data,dir,net);
  assert.equal(akashi.audit(data,r.regionalEvidence,r.track,dir).direction,dir);
  fs.writeFileSync(folder+'/'+dir+'.gpx',r.gpx);
  console.log('AKASHI_LIVE='+JSON.stringify({direction:dir,meters:r.track.meters,points:r.track.points.length,audit:r.audited}));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
