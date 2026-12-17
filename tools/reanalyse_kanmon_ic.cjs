/* Reanalyse the exact preserved OSM snapshot, not a new server request. */
const fs=require('node:fs'),crypto=require('node:crypto');
const expected=require('../data/kanmon_highway_ramp_evidence.json');
const {inspect}=require('./probe_kanmon_ic_connections.cjs');
const sha='2d40f20578cce669b450ceb69e67f965a680de73ccc3b92e67202705504dd9b9';
function analyse(raw){
 const base=inspect(raw),ways=new Map(raw.elements.filter(w=>w.type==='way').map(w=>[w.id,w]));
 const blocked=['no','private','destination','customers','delivery','agricultural','forestry'];
 const keys=['access','vehicle','motor_vehicle','motorcycle'];
 const conditional=t=>Object.keys(t).filter(k=>k.includes(':conditional'));
 function orientation(w){
  if(!w||!Array.isArray(w.nodes)||!Array.isArray(w.geometry)||w.nodes.length!==w.geometry.length||w.nodes.length<2)return {issue:'missing way or geometry'};
  const t=w.tags||{},ow=t.oneway;
  if(!['motorway','motorway_link'].includes(t.highway))return {issue:'not motorway',tags:t};
  if(keys.some(k=>blocked.includes(t[k])))return {issue:'restricted access',tags:t};
  if(conditional(t).length)return {issue:'conditional tag needs review',tags:t};
  const reverse=ow==='-1';
  if(!reverse&&!['yes','true','1'].includes(ow)&&!(ow==null&&t.highway==='motorway'))return {issue:'unknown or non-directed oneway',tags:t};
  return {nodes:reverse?[...w.nodes].reverse():w.nodes,points:(reverse?[...w.geometry].reverse():w.geometry).map(p=>[p.lat,p.lon]),tags:t};
 }
 function solve(d){
  const road=d.ways.map(id=>({id,...orientation(ways.get(id))}));
  const issues=road.filter(w=>w.issue).map(w=>({id:w.id,issue:w.issue,tags:w.tags}));
  const transitions=[];
  for(let i=1;i<road.length;i++){
   const a=road[i-1],b=road[i],shared=(a.nodes||[]).filter(n=>b.nodes?.includes(n));
   transitions.push({from:a.id,to:b.id,shared,terminalMatch:!!a.nodes&&!!b.nodes&&a.nodes.at(-1)===b.nodes[0]});
  }
  // Retain each legal directed prefix by its exit node. OSM junctions can
  // occur inside ways; require traversal of at least one edge of every way.
  let states=new Map([[d.entry.node,[]]]);
  for(const [i,w] of road.entries()){
   const next=new Map();
   if(!w.nodes){states.clear();break}
   const destinations=i===road.length-1?[d.exit.node]:transitions[i].shared;
   for(const [node,path] of states)for(const dest of destinations){
    const a=w.nodes.indexOf(node),b=w.nodes.indexOf(dest);
    if(a>=0&&b>a&&!next.has(dest))next.set(dest,[...path,{id:w.id,from:node,to:dest,nodes:w.nodes.slice(a,b+1),points:w.points.slice(a,b+1)}]);
   }
   states=next;
  }
  const path=states.get(d.exit.node)||null;
  const restrictionRelations=raw.elements.filter(r=>r.type==='relation');
  const restrictionReview=restrictionRelations.filter(r=>r.members?.some(m=>m.type==='way'&&d.ways.includes(m.ref))).map(r=>({id:r.id,tags:r.tags,members:r.members}));
  const verified=!!path&&!issues.length&&!restrictionReview.length;
  return {id:d.id,oldTerminalCheck:base.directions.find(x=>x.id===d.id).continuous,issues,nonTerminalTransitions:transitions.filter(t=>!t.terminalMatch),noSharedNodes:transitions.filter(t=>!t.shared.length),directedPathFound:!!path,restrictionReview,verifiedGeometry:verified,path:verified?path:null};
 }
 return {osmBase:base.osmBase,sourceSha256:sha,referenceOnly:true,navigable:false,ordinaryJoins:base.directions.map(d=>({id:d.id,entry:d.entry,exit:d.exit})),directions:expected.directions.map(solve)};
}
if(require.main===module){
 const bytes=fs.readFileSync(process.argv[2]);
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('OSM evidence hash mismatch');
 const report=analyse(JSON.parse(bytes));fs.mkdirSync('kanmon-ic-reanalysis',{recursive:true});
 fs.writeFileSync('kanmon-ic-reanalysis/report.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({...report,directions:report.directions.map(d=>({...d,path:d.path?.map(w=>({id:w.id,from:w.from,to:w.to,nodeCount:w.nodes.length}))||null}))},null,2));
 if(!report.directions.every(d=>d.verifiedGeometry))process.exitCode=2;
}
module.exports={analyse};
