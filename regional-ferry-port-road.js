/* Phase 5.2. Land-road handoff only, not a berth, waiting bay or parking instruction.
 * No sea geometry, no route adoption and no live sailing lookup. */
(function(root){'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
const dist=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos((a[0]+b[0])/2*Math.PI/180));
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
const fail=m=>{throw Error('港道路接続：'+m)};
const bad=t=>['access','vehicle','motor_vehicle','motorcycle','moped','mofa'].some(k=>['no','private','customers','destination'].includes(t[k]))||t.motorroad==='yes'||t.toll==='yes'||t.route==='ferry'||t.bridge==='yes'||Object.keys(t).some(k=>/^(access|vehicle|motor_vehicle|motorcycle|moped|mofa|oneway):conditional$/.test(k));
function point(n,allowService=false){
 if(!n||!Number.isSafeInteger(n.node)||n.node<=0||!Number.isSafeInteger(n.way)||n.way<=0||!valid(n.point)||!n.tags||(!/^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(n.tags.highway||'')&&!(allowService&&n.tags.highway==='service'&&!n.tags.service&&!n.tags.area))||bad(n.tags))fail('公道参照点不正');
}
function catalogue(raw,ferry){
 if(raw?.schema!==1||typeof raw.revision!=='string'||!Array.isArray(raw.ports))fail('資料形式');
 const refs=new Map();
 for(const p of raw.ports){
  if(refs.has(p.id)||!ferry.port(p.id)||p.status!=='research-only'||p.kind!=='land-road-handoff'||!/^[a-f0-9]{64}$/.test(p.sourceSha256)||!p.note||!Array.isArray(p.vehicleClasses)||!p.vehicleClasses.length||p.vehicleClasses.some(v=>![0,1,2].includes(v)||!ferry.routes().some(r=>r.ports.includes(p.id)&&r.vehicleClasses.includes(v))))fail('港資料不正');
  point(p.gate,['kobe','uno'].includes(p.id));point(p.probe);const d=dist(p.gate.point,p.probe.point);if(d<50||d>2000)fail('試験点距離不正');
  refs.set(p.id,clone(p));
 }
 return {revision:raw.revision,port:id=>refs.has(id)?clone(refs.get(id)):null,ports:()=>[...refs.values()].map(clone)};
}
function pair(cat,id,vehicle,direction){
 const p=cat.port(id);if(!p||!p.vehicleClasses.includes(vehicle)||!['approach','departure'].includes(direction))fail('未確認港・車種・方向');
 const points=[p.probe.point,p.gate.point];if(direction==='departure')points.reverse();
 return {port:id,vehicle,direction,points,gate:p.gate.point,sourceSha256:p.sourceSha256,navigable:false};
}
function audit(spec,result,client){
 const expected=client.profileName(spec.vehicle,1);
 if(!result?.regionalEvidence||result.baseProfile!==expected)fail('道路BRFまたは証拠不一致');
 const t=client.trackFromGeoJSON(result.regionalEvidence);
 if(JSON.stringify(t.points)!==JSON.stringify(result.track?.points)||t.meters!==result.track?.meters)fail('道路形状不一致');
 const first=dist(t.points[0],spec.points[0]),last=dist(t.points.at(-1),spec.points[1]);
 if(first>15||last>15)fail('端点不一致 '+Math.round(first)+'m/'+Math.round(last)+'m');
 if(!client.auditRegionalRoad(result.regionalEvidence,t,spec.vehicle).roadOnly)fail('道路専用監査不合格');
 if(t.meters<30||t.meters>5000||t.points.some(p=>dist(p,spec.gate)>3000))fail('港周辺道路から逸脱');
 return {port:spec.port,vehicle:spec.vehicle,direction:spec.direction,meters:t.meters,points:t.points.length,firstGap:first,lastGap:last,sourceSha256:spec.sourceSha256,roadOnly:true,navigable:false};
}
// Bind stored acceptance results to the exact reference revision and vehicle.
 // These are historical smoke-test results, never boarding or live availability.
 function readiness(cat,records,id,vehicle){
  const p=cat.port(id);
  if(!p||!p.vehicleClasses.includes(vehicle))return {status:'unavailable',navigable:false};
  if(records?.schema!==1||!Array.isArray(records.checks))fail('試験資料形式');
  const found=records.checks.filter(c=>c.port===id&&c.vehicle===vehicle);
  const dirs=['approach','departure'];
  if(found.length>2||new Set(found.map(c=>c.direction)).size!==found.length)fail('試験結果重複');
  for(const c of found)if(!dirs.includes(c.direction)||c.sourceSha256!==p.sourceSha256||c.roadOnly!==true||c.navigable!==false||![c.firstGap,c.lastGap].every(n=>Number.isFinite(n)&&n>=0&&n<=15)||!Number.isFinite(c.meters)||c.meters<30||c.meters>5000||!Number.isInteger(c.points)||c.points<2)fail('試験結果と道路資料不一致');
  if(p.auditBinding==='node-way-v1'&&found.some(c=>c.gateNode!==p.gate.node||c.gateWay!==p.gate.way||c.probeNode!==p.probe.node||c.probeWay!==p.probe.way))fail('試験結果の実道路ノード不一致');
  if(found.length!==2)return {status:'unverified',navigable:false};
  return {status:'road-handoff-tested',port:id,vehicle,gate:clone(p.gate.point),sourceSha256:p.sourceSha256,finalBoarding:'follow-local-instructions',navigable:false};
 }
 function coverage(ferry,cat,records){
  const facilities=ferry.ports().map(p=>({id:p.id,status:readiness(cat,records,p.id,1).status}));
  const ready=new Set(facilities.filter(p=>p.status==='road-handoff-tested').map(p=>p.id));
  const routes=ferry.routes().map(r=>({id:r.id,ready:r.ports.every(id=>ready.has(id)),pendingPorts:r.ports.filter(id=>!ready.has(id))}));
  return {facilityCount:facilities.length,referenceCount:cat.ports().length,readyFacilities:ready.size,routeCount:routes.length,readyRoutes:routes.filter(r=>r.ready).length,facilities,routes,navigable:false};
 }
 const api={catalogue,pair,audit,readiness,coverage};root.BNaviFerryPortRoad=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
