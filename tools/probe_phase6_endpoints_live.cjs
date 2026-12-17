/* Phase 6.1f: bounded serial real OSM/BRouter tests; no private user locations. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
require('../route-tuning.js');
const P=require('../regional-route-plan.js'),G=require('../regional-gateways.js'),R=require('../regional-stage-runner.js'),A=require('../regional-kanmon.js'),E=require('../regional-endpoint-preflight.js'),D=require('../regional-dig.js'),Rec=require('../regional-dig-record.js'),F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),Port=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js'),Seto=require('../regional-seto.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const get=n=>require('../data/'+n+'.json'),catalogue=G.createCatalogue(get('regional_gateways')),h=P.makeLandHints(get('japan_coast_reference')),hint=p=>P.kanmonLandHint(h,p),deps={catalogue,hint,seto:get('seto_ic_reference'),akashi:get('akashi_ic_reference'),e76:get('e76_ic_reference')};
deps.ferry=F.createCatalogue(get('ferry_catalogue'));deps.ports=Port.catalogue(get('ferry_port_road_reference'),deps.ferry);deps.audits=get('ferry_port_road_audit');
deps.nationalFerry=F.extend(get('ferry_catalogue'),get('ferry_national_catalogue'));const nref=get('ferry_national_port_reference'),naudit=get('ferry_national_port_audit');
deps.nationalPorts=Port.catalogue({...nref,ports:[...deps.ports.ports(),...nref.ports]},deps.nationalFerry);deps.nationalAudits={...naudit,checks:[...deps.audits.checks,...naudit.checks]};
const dir='phase6-live-evidence';fs.mkdirSync(dir,{recursive:true});
const report=[],counts={brouter:0,osm:0};let last=0,stopped=false;
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_(50|125|big)_[a-z_]+\.brf$/.test(u.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(u.pathname),'utf8'));
 const osm=u.href==='https://overpass-api.de/api/interpreter',key=osm?'osm':'brouter';
 if(!osm&&(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)))throw Error('unexpected endpoint');
 if(stopped||counts[key]>=(osm?6:65))throw Object.assign(Error('public service paused: no retry'),{code:'BROUTER_BACKOFF'});
 const delay=Math.max(0,5000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));counts[key]++;
 try{
  const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi phase6 endpoint acceptance Penta2026/b_navi'}});
  const body=await r.text();console.log('LIVE_HTTP',key,counts[key],r.status);
  fs.writeFileSync(dir+'/'+key+'-'+counts[key]+'.txt',body);
  if(!r.ok){stopped=true;console.log('LIVE_HTTP_ERROR',body.slice(0,300))}
  return new Response(body,{status:r.status,headers:r.headers});
 }catch(e){stopped=true;console.log('LIVE_NETWORK_ERROR',String(e));throw e}finally{last=Date.now()}
};
const same=classify=>(a,b)=>!!classify(a)&&classify(a)===classify(b);
async function preflight(p,o){
 const r=await E.inspect(p,{...o,netFetch:net,collectBindings:true});
 console.log('LIVE_PREFLIGHT',JSON.stringify(r));
 if(r.status!=='bindings'||!r.bindings.length)throw Error('preflight unavailable: '+(r.reason||r.status));
 return r.bindings; // explicit approval of public test fixture only
}
const pref=(terrain='auto')=>({preferences:{view:'scenic',ride:'normal',cruiseWidth:'standard',backroad:false,coast:terrain==='coast',signalUltra:false,terrain,mountain:terrain==='mountain',river:false}});
const H=[34.397,132.459],K=[33.5902,130.4207],h0=[34.074044,130.945816],k0=[33.883,130.875],M=[33.84,132.77];
const cases=[
 {id:'kanmon-big-smart-scenic-hiroshima-fukuoka',kind:'kanmon',points:[H,K,H],vehicle:2,style:'smart',custom:pref()},
 {id:'kanmon-50-adventure-coast',kind:'kanmon',points:[h0,k0,h0],vehicle:0,style:'adventure',custom:pref('coast')},
 {id:'kanmon-125-luxury-mountain',kind:'kanmon',points:[h0,k0,h0],vehicle:1,style:'luxury',custom:pref('mountain')},
 {id:'hiroshima-matsuyama-ferry',kind:'ferry',points:[H,M,H],vehicle:1,style:'smart',custom:pref(),route:'hiroshima-matsuyama'},
 {id:'shikoku-kyushu-ferry',kind:'ferry',points:[[33.46,132.43],[33.235,131.61],[33.46,132.43]],vehicle:1,style:'smart',custom:pref(),route:'misaki-saganoseki',national:true},
 {id:'seto-big-bridge',kind:'bridge',points:[[34.665,133.93],[34.34,134.05],[34.665,133.93]],vehicle:2,style:'smart',custom:pref()}
];
async function run(s){
 const spec={points:s.points,vehicle:s.vehicle,journey:'dig',style:s.style,options:{custom:s.custom,request:{}}};
 const progress=x=>console.log('LIVE_STAGE',s.id,x.completed,x.total,x.status,x.failure?.message||'');
 if(s.kind==='ferry'){
  const cat=s.national?deps.nationalFerry:deps.ferry,choice=U.prepare(spec,cat,B,deps,S);const selection=U.choose(choice,choice.legs.map(l=>l.candidates.find(c=>c.legs.length===1&&c.legs[0].routeId===s.route).id));
  const out=await J.calculate(spec,selection,deps,{netFetch:net,preflight,onProgress:progress});
  const item=out.candidates[0];assert.ok(item,'distance budget rejected all candidates');const record=J.record(out,item,deps).record;
  assert.equal(J.decode(J.encode(record,deps),deps).item.meters,item.meters);assert.ok(J.planningGpx(item).includes('<trk>'));
  return {meters:item.meters,closure:item.closureMeters,shared:item.sharedRoadPoints,events:item.events.length,stages:out.plan.stages.length};
 }
 const region=s.kind==='bridge'?p=>S.mainland(p)||hint(p).region:p=>hint(p).region;
 const regions=s.points.map(region);let original;
 if(s.kind==='bridge')original=Seto.compile({...spec,regions,data:deps.seto});
 else {
  const crossing=s.vehicle===0?'kanmon-walk':'kanmon-road',x={...spec,regions,catalogue,ferryPolicy:'avoid',highwayPolicy:s.vehicle===2?'ask':'avoid',profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v3'};
  const p=P.plan(x),selection=Object.fromEntries(p.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===crossing)]));
  original=R.compile({...x,selection,approvals:[crossing]});
 }
 assert.ok(original.executable);
 const bindings=await preflight(original,{sameRegion:same(region)});
 const p=R.bindEndpoints(original,bindings,same(region));
 const session=s.kind==='bridge'?Seto.create(p,deps.seto,{netFetch:net,onProgress:progress}):A.create(p,{netFetch:net,onProgress:progress,endpointRepair:true});
 const snap=await session.resume();fs.writeFileSync(dir+'/'+s.id+'-snapshot.json',JSON.stringify({...snap,regionalPlan:p}));
 if(snap.status!=='complete')throw Error(snap.completed+'/'+snap.total+' '+(snap.failure?.message||snap.status));
 const item=D.candidate({...snap,regionalPlan:p},deps),record=Rec.create(item,deps).record;
 assert.equal(Rec.decode(Rec.encode(record,deps),deps).candidate.meters,item.meters);assert.ok(Rec.roadGpx(record,deps).includes('<trk>'));
 return {meters:item.meters,closure:item.closureMeters,shared:item.sharedRoadPoints,stages:p.stages.length};
}
(async()=>{
 for(const s of cases){
  const row={id:s.id};
  if(stopped){row.status='not-run';row.reason='public service paused';}
  else try{Object.assign(row,await run(s),{status:'pass'})}catch(e){row.status='fail';row.reason=String(e.message||e)}
  report.push(row);console.log('LIVE_CASE='+JSON.stringify(row));fs.writeFileSync(dir+'/summary.json',JSON.stringify({report,counts},null,2));
 }
 console.log('LIVE_SUMMARY='+JSON.stringify({report,counts}));if(report.some(r=>r.status!=='pass'))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
