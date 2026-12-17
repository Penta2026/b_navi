/* Representative ferry journey preview, no sea requests or sailing lookup. */
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
require('../route-tuning.js');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),P=require('../regional-ferry-port-road.js'),J=require('../regional-ferry-journey.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const ferry=F.createCatalogue(require('../data/ferry_catalogue.json')),ports=P.catalogue(require('../data/ferry_port_road_reference.json'),ferry),audits=require('../data/ferry_port_road_audit.json');
const extra=require('../data/ferry_national_catalogue.json'),nref=require('../data/ferry_national_port_reference.json'),naudit=require('../data/ferry_national_port_audit.json'),nationalFerry=F.extend(require('../data/ferry_catalogue.json'),extra),nationalPorts=P.catalogue({...nref,ports:[...ports.ports(),...nref.ports]},nationalFerry),nationalAudits={...naudit,checks:[...audits.checks,...naudit.checks]};
const deps={ferry,ports,audits,nationalFerry,nationalPorts,nationalAudits,seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77],A=[34.35,134.85],E=[34.65,134.99];
const cases=[{id:'seikan-50',points:[[40.822,140.747],[41.79,140.76]],vehicle:0,journey:'guide',style:'general',route:'aomori-hakodate-seikan'},{id:'koku94-125-dig',points:[[33.46,132.43],[33.235,131.61],[33.46,132.43]],vehicle:1,journey:'dig',style:'luxury',route:'misaki-saganoseki'}];
const dir='ferry-national-live';fs.mkdirSync(dir,{recursive:true});let count=0,last=0,stopped=false;
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&/^\/b_navi\/profiles\/bn_(50|125|big)_(general|dig_luxury)\.brf$/.test(u.pathname))return new Response(fs.readFileSync('profiles/'+path.basename(u.pathname),'utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=20)throw Error('bounded public requests stopped');
 const wait=Math.max(0,5000-(Date.now()-last));if(wait)await new Promise(r=>setTimeout(r,wait));count++;
 try{const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi phase5 ferry road planning research Penta2026/b_navi'}});const body=await r.text();console.log('FERRY_HTTP',count,r.status);if(!r.ok){stopped=true;console.log(body.slice(0,300))}if(!o.method&&r.ok)fs.writeFileSync(dir+'/raw-'+count+'.json',body);return new Response(body,{status:r.status,headers:r.headers})}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{for(const s of cases){
 const plan=U.prepare(s,nationalFerry,B,deps,S);assert.ok(plan,'city points must be inside coarse region hint');const selected=U.choose(plan,plan.legs.map(l=>l.candidates.find(c=>c.legs[0].routeId===s.route).id));
 const r=await J.calculate(s,selected,deps,{netFetch:net,onProgress:x=>console.log('STAGE',s.id,x.completed,x.total,x.status,x.failure?.message||'')});
 const item=r.item||r.candidates[0];assert.ok(item);assert.equal(item.navigable,false);assert.ok(item.events.every(e=>e.kind==='ferry'));assert.equal(item.events.length,s.journey==='dig'?2:1);
 assert.ok(item.sections.filter(s=>s.kind==='ferry').every(s=>s.points.length===0&&s.gpx===null));
 const record=J.record(r,item,deps),restored=J.decode(J.encode(record.record,deps),deps);assert.equal(restored.item.meters,item.meters);
 const gpx=J.planningGpx(item);assert.equal((gpx.match(/<trk>/g)||[]).length,s.journey==='dig'?4:2);
 fs.writeFileSync(dir+'/'+s.id+'.json',JSON.stringify(r));fs.writeFileSync(dir+'/'+s.id+'.gpx',gpx);
 console.log('NATIONAL_JOURNEY='+JSON.stringify({id:s.id,meters:item.meters,seaMinutes:item.seaMinutes,events:item.events.length,stages:r.plan.stages.length,baseline:r.baseline?.meters??null,overlap:item.overlap.ratio,closure:item.closureMeters,candidates:r.candidates?.length??null}));
}console.log('FERRY_REQUESTS',count)})().catch(e=>{console.error(e);process.exitCode=1});
