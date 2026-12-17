const {test}=require('node:test'),assert=require('node:assert/strict');
const F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js'),raw=require('../data/ferry_port_road_reference.json'),ferry=F.createCatalogue(require('../data/ferry_catalogue.json')),cat=P.catalogue(raw,ferry);
test('twelve exact OSM land-road handoffs, no pier or ferry endpoints',()=>{
 assert.deepEqual(cat.ports().map(p=>p.id),['akashi','iwaya','hiroshima','matsuyama','kure','yanai','mitsuhama','kobe','takamatsu-east','uno','miyanoura','takamatsu-sunport']);
 for(const p of cat.ports())for(const v of p.vehicleClasses){
  const a=P.pair(cat,p.id,v,'approach'),b=P.pair(cat,p.id,v,'departure');
  assert.deepEqual(a.points,b.points.slice().reverse());assert.deepEqual(a.points[1],p.gate.point);assert.equal(a.navigable,false);
 }
 assert.throws(()=>P.pair(cat,'akashi',2,'approach'));assert.throws(()=>P.pair(cat,'iwaya',2,'departure'));assert.throws(()=>P.pair(cat,'unknown',1,'approach'));
});
test('reject unsuitable references, unknown port, motorway, access restrictions and fake sea links',()=>{
 for(const mutate of [x=>x.ports[0].gate.tags.highway='footway',x=>x.ports[0].gate.tags.highway='motorway',x=>x.ports[0].gate.tags.access='private',x=>x.ports[0].gate.tags.route='ferry',x=>x.ports[0].gate.tags.bridge='yes',x=>x.ports[0].gate.tags['moped:conditional']='no @ (Mo)',x=>x.ports[0].vehicleClasses.push(2),x=>x.ports[0].id='unknown',x=>x.ports[0].sourceSha256='',x=>x.ports[0].gate.point=x.ports[0].probe.point]){
  const c=structuredClone(raw);mutate(c);assert.throws(()=>P.catalogue(c,ferry));
 }
});
test('road audit rejects off-gate, wrong profile, missing evidence and wrong geometry',()=>{
 const p=P.pair(cat,'akashi',1,'approach'),track={points:p.points,meters:100},result={baseProfile:'bn_125_general',track,regionalEvidence:{mock:true}};
 const client={profileName:()=> 'bn_125_general',trackFromGeoJSON:()=>track,auditRegionalRoad:()=>({roadOnly:true})};
 assert.equal(P.audit(p,result,client).roadOnly,true);
 assert.throws(()=>P.audit(p,{...result,baseProfile:'car-fast'},client));assert.throws(()=>P.audit(p,{...result,regionalEvidence:null},client));
 assert.throws(()=>P.audit({...p,points:[p.points[0],[p.gate[0]+.001,p.gate[1]]]},result,client),/端点/);
 assert.throws(()=>P.audit(p,result,{...client,auditRegionalRoad:()=>({roadOnly:false})}));
});

test('historical road acceptance never implies boarding or untested vehicle readiness',()=>{
 const records=require('../data/ferry_port_road_audit.json');
 for(const id of ['akashi','iwaya','hiroshima','matsuyama']){const result=P.readiness(cat,records,id,1);assert.equal(result.status,'road-handoff-tested');assert.equal(result.navigable,false);assert.deepEqual(result.gate,cat.port(id).gate.point);assert.equal(P.readiness(cat,records,id,0).status,'unverified');}
 assert.equal(P.readiness(cat,records,'akashi',2).status,'unavailable');
 assert.equal(P.readiness(cat,records,'unknown',1).status,'unavailable');
 const copy=structuredClone(records);copy.checks.find(c=>c.port==='akashi').sourceSha256='wrong';assert.throws(()=>P.readiness(cat,copy,'akashi',1));
});
