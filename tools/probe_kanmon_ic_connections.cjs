/* Phase 3: fetch and inspect ordinary-road joins of direction-specific ICs.
 * One bounded read-only Overpass request; no retry, no routing adoption.
 */
const fs=require('node:fs'),crypto=require('node:crypto');
const evidence=require('../data/kanmon_highway_ramp_evidence.json');
const QUERY=`[out:json][timeout:45];
way(id:${[...new Set(evidence.directions.flatMap(d=>d.ways))].join(',')})->.ramps;
node(w.ramps)->.rnodes;
way(bn.rnodes)["highway"]->.connected;
(.ramps;.connected;rel(bw.ramps)["type"="restriction"];rel(bw.connected)["type"="restriction"];rel(bn.rnodes)["type"="restriction"];);
out body geom;`;
const forbidden=t=>['access','vehicle','motor_vehicle','motorcycle'].some(k=>['no','private','destination','customers','delivery','agricultural','forestry'].includes(t[k]))||Object.keys(t).some(k=>k.includes(':conditional'))||!!t.conditional;
function inspect(raw){
 if(raw.remark||!Array.isArray(raw.elements))throw Error('Incomplete Overpass response');
 const ways=new Map(raw.elements.filter(x=>x.type==='way').map(w=>[w.id,w])),relations=raw.elements.filter(x=>x.type==='relation'),ordinary=new Set(['trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street']);
 function oriented(w){
  if(!w||!Array.isArray(w.nodes)||!Array.isArray(w.geometry)||w.nodes.length!==w.geometry.length)return null;
  const t=w.tags||{};if(forbidden(t))return null;
  if(t.oneway==='-1')return [...w.nodes].reverse();
  if(['yes','1','true'].includes(t.oneway)||t.highway==='motorway')return [...w.nodes];
  return null;
 }
 function endpoint(d,role){
  const e=d[role],rampId=role==='entry'?d.ways[0]:d.ways.at(-1),ramp=ways.get(rampId),r=oriented(ramp);
  const at=r?.indexOf(e.node)??-1;
  const terminal=at>=0&&(role==='entry'?at===0:at===r.length-1);
  const rp=ramp?.geometry?.[ramp.nodes.indexOf(e.node)];
  const coordinateMatches=!!rp&&Math.abs(rp.lat-e.point[0])<1e-7&&Math.abs(rp.lon-e.point[1])<1e-7;
  const joins=[];
  for(const w of ways.values()){
   const t=w.tags||{};if(!ordinary.has(t.highway)||!w.nodes?.includes(e.node))continue;
   const i=w.nodes.indexOf(e.node),ow=t.oneway||'',prev=i>0,next=i<w.nodes.length-1;
   const allowed=!forbidden(t)&&!['yes','1'].includes(t.motorroad)&&t.toll!=='yes'&&
    (['yes','true','1'].includes(ow)||t.junction==='roundabout'&&ow!=='no'?role==='entry'?prev:next:ow==='-1'?role==='entry'?next:prev:ow===''||ow==='no'||ow==='0'||ow==='false'?prev||next:false);
   // Record all relevant restrictions; complex only/via-way/conditional rules
   // cannot be inferred safely from missing tags or simple node proximity.
   const restrictions=relations.filter(r=>r.members?.some(m=>m.type==='way'&&(m.ref===w.id||m.ref===rampId)||m.type==='node'&&m.ref===e.node));
   const blocked=restrictions.some(r=>r.members?.some(m=>m.role==='from'&&m.ref===(role==='entry'?w.id:rampId))||r.members?.some(m=>m.role==='via'&&m.ref===e.node));
   joins.push({wayId:w.id,tags:t,node:e.node,allowedDirection:allowed,restrictionIds:restrictions.map(r=>r.id),needsRestrictionReview:blocked,eligibleCandidate:terminal&&coordinateMatches&&allowed&&!blocked});
  }
  return {role,rampId,node:e.node,point:e.point,terminal,coordinateMatches,rampTags:ramp?.tags||null,joins};
 }
 return {osmBase:raw.osm3s?.timestamp_osm_base??null,ways:ways.size,restrictionRelations:relations.length,referenceOnly:true,navigable:false,directions:evidence.directions.map(d=>{
  const paths=d.ways.map(id=>oriented(ways.get(id)));
  const continuous=paths.every((p,i)=>p&&(!i||paths[i-1]?.at(-1)===p[0]));
  return {id:d.id,continuous,entry:endpoint(d,'entry'),exit:endpoint(d,'exit'),pathWayIds:d.ways};
 })};
}
async function main(){
 let raw,source;
 if(process.argv[2]==='--input'){raw=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));source='imported; origin not independently verified'}
 else{
  source='https://overpass-api.de/api/interpreter';
  const response=await fetch(source,{method:'POST',body:new URLSearchParams({data:QUERY}),signal:AbortSignal.timeout(65000),headers:{'User-Agent':'B_Navi development evidence (Penta2026/b_navi)'}});
  if(!response.ok)throw Error('Overpass HTTP '+response.status);
  raw=await response.json();
 }
 const report={source,processedAt:new Date().toISOString(),attribution:'© OpenStreetMap contributors, ODbL',...inspect(raw)};
 fs.mkdirSync('kanmon-ic-evidence',{recursive:true});
 const bytes=JSON.stringify(raw,null,2)+'\n';fs.writeFileSync('kanmon-ic-evidence/raw.json',bytes);report.rawSha256=crypto.createHash('sha256').update(bytes).digest('hex');
 fs.writeFileSync('kanmon-ic-evidence/report.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
 if(!report.directions.every(d=>d.continuous&&[d.entry,d.exit].every(e=>e.joins.some(j=>j.eligibleCandidate))))process.exitCode=2;
}
if(require.main===module)main().catch(e=>{console.error(e.message,e.cause?.code||'');process.exitCode=1});
module.exports={QUERY,inspect};
