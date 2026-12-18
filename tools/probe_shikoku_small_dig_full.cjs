/* Phase 4.5 real small-bike mainland Shimanami acceptance.
 * Reuses production island composer and bridge-display helper, never treats
 * the reference bridge shapes as verified roads. Bounded sequential calls.
 */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
require('../route-tuning.js');
const router=require('../shimanami-web-router.js'),client=require('../public-brouter-client.js'),choice=require('../regional-crossing-choice.js'),S=require('../regional-shikoku.js'),Dig=require('../dig-shimanami.js');
require('../dig-terrain.js');const IslandRide=require('../dig-island-ride.js');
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

// Reuse the actual original Luxury response for unchanged requests, and
// obtain the same-vehicle general baseline and one reverse-side alternative.
const input=process.argv[2]||'prior-small',folder='shikoku-dig-evidence';fs.mkdirSync(folder,{recursive:true});
const previous=JSON.parse(fs.readFileSync(input+'/dig-125.json','utf8'));
const points=[H,M,H],stages=router.plan(points,1,geometry,refs),roadStages=stages.filter(s=>s.type==='road');
assert.equal(roadStages.length,14);assert.equal(previous.result.bridges,12);
const oldRequests=previous.requests.filter(x=>x.stage.startsWith('dig-125-')&&x.method==='GET'&&x.http===200);
assert.equal(oldRequests.length,14);
const replay=new Map();
for(let i=0;i<roadStages.length;i++){
 const raw=JSON.parse(fs.readFileSync(input+'/raw-'+oldRequests[i].n+'.json','utf8'));
 const track=client.trackFromGeoJSON(raw),prior=previous.result.sections.filter(s=>s.type==='road')[i];
 assert.deepEqual(track.points,prior.points);router.validateRoad(roadStages[i],track);
 const s=roadStages[i],pair=s.via?[s.from,...s.via,s.to]:[s.from,s.to];
 replay.set(JSON.stringify(pair),{track,gpx:client.gpxFromTrack(track,'bn_125_dig_luxury'),baseProfile:'bn_125_dig_luxury'});
}
let count=0,last=0,stopped=false,stageName='';const req=[];
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_125_(general|dig_luxury)\.brf$/.test(u.pathname))return new Response(fs.readFileSync('profiles/'+u.pathname.split('/').at(-1),'utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=24)throw Error('bounded public request stopped');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));count++;
 try{const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi phase4 small Dig baseline Penta2026/b_navi'}});
  const body=await r.text();req.push({n:count,stage:stageName,http:r.status,method:o.method||'GET'});console.log('HTTP',count,r.status,stageName);
  if(!r.ok){stopped=true;console.log(body.slice(0,400))}
  if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+count+'.json',body);
  return new Response(body,{status:r.status,headers:r.headers});
 }catch(e){stopped=true;throw e}finally{last=Date.now();fs.writeFileSync(folder+'/requests.json',JSON.stringify(req))}
};
let reused=0;
(async()=>{
 const result=await Dig.generate({points,vehicle:1,style:'luxury',router,geometry,refs,bridgePreview,autoMix:false,onProgress:msg=>console.log('PROGRESS',msg),query:async(p,v,style,kind,alt,s)=>{
  const alternative=kind==='baseline'?0:s.checkpoint%2===0?alt:0;
  stageName=kind+'-'+s.checkpoint+'-'+alternative;
  if(kind==='dig'&&!alternative){const r=replay.get(JSON.stringify(p));if(!r)throw Error('prior route request mismatch');reused++;return r}
  const r=await client.query(p,v,1,net,null,null,kind==='baseline'?{alternativeIndex:0}:{digStyle:style,alternativeIndex:alternative});
  assert.equal(r.baseProfile,kind==='baseline'?'bn_125_general':'bn_125_dig_luxury');
  return r;
 }});
 assert.ok(result.candidates.length,'no accepted candidate');assert.equal(result.baseline.bridges,12);
 const records=[];
 for(const c of result.candidates){
  assert.equal(c.bridges,12);assert.equal(router.verifyPlan(c,points).ok,true);
  const record=IslandRide.fromCandidate(c,{vehicle:1,style:'luxury',stops:points,baselineMeters:result.baseline.meters});
  const restored=IslandRide.validate(JSON.parse(JSON.stringify(record)),router,geometry,refs);
  const gpx=IslandRide.roadGpx(restored);
  assert.equal((gpx.match(/<trkseg>/g)||[]).length,14);
  assert.ok(restored.meters<=result.baseline.meters*require('../dig-loop-core.js').DISTANCE_POLICY.max);
  records.push({meters:restored.meters,overlap:c.overlap.ratio,alternative:c.alternative,closure:router.meters(c.sections[0].points[0],c.sections.at(-1).points.at(-1)),record});
  fs.writeFileSync(folder+'/candidate-'+c.alternative+'.gpx',gpx);
 }
 fs.writeFileSync(folder+'/result.json',JSON.stringify({result,records,reused,requests:req},null,2));
 console.log('SMALL_DIG_FULL='+JSON.stringify({baseline:result.baseline.meters,candidates:records.map(({record,...r})=>r),errors:result.errors,rejected:result.rejected.length,reused,requests:count}));
})().catch(e=>{console.error(e);process.exitCode=1});
