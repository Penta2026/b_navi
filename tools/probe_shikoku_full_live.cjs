/* Phase 4.5 actual E30 and E28 full-trip smoke.
 * Bounded sequential public requests, no retries, retain original evidence.
 * Guide/Dig preview only; no automatic navigation adoption. */
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
require('../route-tuning.js');
const client=require('../public-brouter-client.js'),choice=require('../regional-crossing-choice.js'),S=require('../regional-shikoku.js'),P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),D=require('../regional-dig.js'),R=require('../regional-dig-record.js'),B=require('../regional-dig-baseline.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const hint=P.makeLandHints(require('../data/japan_coast_reference.json'));
const deps={seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),hint:p=>P.kanmonLandHint(hint,p),catalogue:G.createCatalogue(require('../data/regional_gateways.json'))};
const cases=[{id:'seto-dig-smart',points:[[34.665,133.93],[34.34,134.05],[34.665,133.93]],vehicle:2,journey:'dig',style:'smart'},{id:'akashi-guide-fast',points:[[34.69,135.5],[34.07,134.55]],vehicle:2,journey:'guide',style:'fasttravel_priority'}];
const folder='shikoku-full-evidence';fs.mkdirSync(folder,{recursive:true});let calls=0,last=0,stopped=false,stage='',id='';const req=[];
function save(n,v){fs.writeFileSync(folder+'/'+n+'.json',JSON.stringify(v,null,2))}
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_big_(general|dig_smart|fasttravel_priority)\.brf$/.test(u.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(u.pathname),'utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||calls>=25)throw Error('bounded public request stopped');
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));calls++;
 try{const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi development phase4 full trip Penta2026/b_navi'}});
  const body=await r.text();req.push({n:calls,id,stage,http:r.status,method:o.method||'GET'});console.log('HTTP',calls,r.status,id,stage);
  if(!r.ok){stopped=true;console.log(body.slice(0,500))}
  if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+calls+'.json',body);
  return new Response(body,{status:r.status,headers:r.headers});
 }catch(e){stopped=true;throw e}finally{last=Date.now();save('requests',req)}
};
(async()=>{for(const t of cases){
 id=t.id;const start=calls,spec={...t,regions:t.points.map(p=>S.mainland(p)),options:{custom:null,request:{}},ferryPolicy:'alternative',highwayPolicy:'ask'};
 const p=choice.prepare(spec,deps);assert.equal(p.kind,'regional-runner');assert.equal(p.selection.dispatch,t.journey==='dig'?'seto-highway':'akashi-naruto');
 const session=p.adapter.create(p.compiled,p.data,{netFetch:net,onProgress:s=>{stage=s.nextStage;save(id+'-progress',s);console.log('STAGE',id,s.completed,s.total,s.status,s.failure?.message||'')}});
 const result=await session.resume(),snapshot={...result,regionalPlan:p.compiled};save(id+'-snapshot',snapshot);
 assert.equal(result.status,'complete',result.failure?.message);assert.equal(result.completed,t.journey==='dig'?6:3);assert.equal(result.navigable,false);
 const report={id,stages:result.completed,meters:result.results.reduce((n,x)=>n+x.result.meters,0),requests:calls-start};
 if(t.journey==='dig'){
  const item=D.candidate(snapshot,deps),v=R.create(item,deps),encoded=R.encode(v.record,deps),decoded=R.decode(encoded,deps);assert.equal(decoded.candidate.identity,item.identity);assert.equal(decoded.meters,item.meters);assert.equal(item.closureMeters<=30,true);
  const gpx=R.roadGpx(v.record,deps);assert.equal((gpx.match(/<trk>/g)||[]).length,6);fs.writeFileSync(folder+'/'+id+'.gpx',gpx);
  const corrupt=JSON.parse(encoded);corrupt.snapshot.results[1].result.evidence=null;assert.throws(()=>R.validate(corrupt,deps));
  report.closure=item.closureMeters;report.overlap=item.overlap.ratio;report.recordBytes=Buffer.byteLength(encoded);
  id=t.id+'-baseline';const b=await B.calculate(item,deps,{netFetch:net,onProgress:s=>{stage=s;console.log('BASELINE',s)}});save(id,b);const group=B.apply(D.add(null,item),b);assert.equal(group.distanceBaseline.meters,b.meters);
  report.baseline=b.meters;report.accepted=group.candidates.length;report.extraPercent=(item.meters/b.meters-1)*100;
 }
 console.log('FULL_SHIKOKU='+JSON.stringify(report));save(t.id+'-report',report);
}})().catch(e=>{console.error(e);process.exitCode=1});
