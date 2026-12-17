/* Phase 4.5 real small-bike mainland Shimanami acceptance.
 * Reuses production island composer and bridge-display helper, never treats
 * the reference bridge shapes as verified roads. Bounded sequential calls.
 */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
require('../route-tuning.js');
const router=require('../shimanami-web-router.js'),client=require('../public-brouter-client.js'),choice=require('../regional-crossing-choice.js'),S=require('../regional-shikoku.js'),Dig=require('../dig-shimanami.js');
const refs=require('../shimanami-bridge-references.js'),approaches=require('../android-approaches.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const ctx=vm.createContext({BNaviAndroidApproaches:approaches,console});
vm.runInContext(fs.readFileSync('shimanami-geometry.js','utf8'),ctx);
const geometry=JSON.parse(vm.runInContext('JSON.stringify(BNaviShimanamiGeometry)',ctx));
const app=fs.readFileSync('app.js','utf8');
for(const name of ['km','bridgeGapPreview','androidBridgePreview']){
 const i=app.indexOf('function '+name+'(');if(i<0)throw Error('missing UI helper '+name);
 const j=name==='km'?app.indexOf('\n',i):app.indexOf('\n}',i)+2;
 vm.runInContext(app.slice(i,j),ctx);
}
const bridgePreview=(...args)=>ctx.androidBridgePreview(...args);
const deps={seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77];
const cases=[{id:'guide-50',vehicle:0,journey:'guide',style:'general',points:[H,M]},{id:'dig-125',vehicle:1,journey:'dig',style:'luxury',points:[H,M,H]}];
const folder='shikoku-live-evidence';fs.mkdirSync(folder,{recursive:true});
let count=0,last=0,stopped=false,current='';let req=[];
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_(50|125)_(general|dig_luxury)\.brf$/.test(u.pathname))return new Response(fs.readFileSync('profiles/'+u.pathname.split('/').at(-1),'utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=24)throw Error('bounded public request stopped');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));count++;
 try{
  const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development Shimanami acceptance Penta2026/b_navi'}});
  const body=await r.text();req.push({n:count,stage:current,http:r.status,method:o.method||'GET'});console.log('HTTP',count,r.status,current);
  if(!r.ok){stopped=true;console.log(body.slice(0,400))}
  if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+count+'.json',body);
  return new Response(body,{status:r.status,headers:r.headers});
 }catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 for(const t of cases){
  const selected=choice.select({...t,regions:t.points.map(S.mainland)},deps);assert.equal(selected.dispatch,'shimanami-moped');
  const stages=router.plan(t.points,t.vehicle,geometry,refs);console.log('CASE',t.id,stages.length);
  const result=await router.compose(t.points,t.vehicle,1,{geometry,refs,bridgePreview,onProgress:s=>{current=t.id+'-'+s.index;console.log('STAGE',current,s.total)},query:async(points,v,m,stage)=>{
   const r=await client.query(points,v,m,net,null,null,t.journey==='dig'?{digStyle:t.style}:null);
   assert.equal(r.baseProfile,t.journey==='dig'?'bn_125_dig_luxury':'bn_50_general');
   router.validateRoad(stage,r.track);return r;
  }});
  assert.equal(result.bridges,t.journey==='dig'?12:6);assert.equal(router.verifyPlan(result,t.points).ok,true);
  const road=result.sections.filter(s=>s.type==='road');assert.ok(result.sections.filter(s=>s.type==='bridge').every(s=>s.referenceOnly&&!s.gpx));
  const report=Dig.summarize(result);
  fs.writeFileSync(folder+'/'+t.id+'.json',JSON.stringify({result,selection:selected,requests:req},null,2));
  console.log('SHIKOKU_LIVE='+JSON.stringify({id:t.id,bridges:result.bridges,roads:road.length,meters:report.meters,overlap:report.overlap,closure:t.journey==='dig'?router.meters(road[0].points[0],road.at(-1).points.at(-1)):null,requests:count}));
 }
})().catch(e=>{console.error(e);fs.writeFileSync(folder+'/requests.json',JSON.stringify(req));process.exitCode=1});
