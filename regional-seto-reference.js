/* Build directional candidate references from actual OSM node connectivity.
 * POI centres are only search windows. No invented road connections.
 * Result is research evidence; live BRouter and independent review required. */
'use strict';
const centers={honshu:[34.451833,133.798917],shikoku:[34.296056,133.844889]};
const dist=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos((a[0]+b[0])/2*Math.PI/180));
const banned=t=>['access','vehicle','motor_vehicle','motorcycle'].some(k=>['no','private','customers','destination'].includes(t[k]))||Object.keys(t).some(k=>/^(access|vehicle|motor_vehicle|motorcycle|oneway):conditional$/.test(k));
const high=t=>['motorway','motorway_link'].includes(t.highway);
const ordinary=t=>/^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(t.highway||'')&&t.toll!=='yes'&&t.motorroad!=='yes';
function derive(data){
 const coords=new Map(),edges=new Map(),ways=new Map(),inRoad=new Map(),outRoad=new Map(),badNodes=new Set();
 for(const e of data.elements||[])if(e.type==='node'){
  if(banned(e.tags||{}))badNodes.add(e.id);
  if(Number.isFinite(e.lat)&&Number.isFinite(e.lon))coords.set(e.id,[e.lat,e.lon]);
 }
 const add=(map,id,edge)=>{if(!map.has(id))map.set(id,[]);map.get(id).push(edge)};
 for(const w of data.elements||[]){
  const t=w.tags||{};if(w.type!=='way'||banned(t)||!Array.isArray(w.nodes)||!Array.isArray(w.geometry)||w.nodes.length!==w.geometry.length||(!high(t)&&!ordinary(t)))continue;
  ways.set(w.id,t);
  for(let i=0;i<w.nodes.length;i++){
   const g=w.geometry[i];if(g&&Number.isFinite(g.lat)&&Number.isFinite(g.lon))coords.set(w.nodes[i],[g.lat,g.lon]);
  }
  const reversed=t.oneway==='-1',oneway=reversed||['yes','1','true'].includes(t.oneway)||t.junction==='roundabout'||t.highway==='motorway'&&t.oneway!=='no';
  function edge(a,b){const x=coords.get(a),y=coords.get(b);if(!x||!y||a===b||badNodes.has(a)||badNodes.has(b))return;
   const d=dist(x,y);if(!d)return;const e={a,b,d,way:w.id,kind:t.highway,ref:t.ref||''};
   if(high(t))add(edges,a,e);else{add(outRoad,a,e);add(inRoad,b,e)}
  }
  for(let i=1;i<w.nodes.length;i++){const a=w.nodes[i-1],b=w.nodes[i];if(!reversed)edge(a,b);if(reversed||!oneway)edge(b,a)}
 }
 const incomingHigh=new Map();for(const arr of edges.values())for(const e of arr)add(incomingHigh,e.b,e);
 const gate=(side,start)=>{
  const out=[];for(const [id,road] of (start?inRoad:outRoad)){
   const p=coords.get(id);if(!p||dist(p,centers[side])>1500)continue;
   if(!(start?edges:incomingHigh).get(id)?.some(e=>e.kind==='motorway_link'))continue;
   for(const e of road){
    const other=coords.get(start?e.a:e.b);if(!other||e.d<8)continue;
    const fraction=Math.min(1,30/e.d),anchor=p.map((n,i)=>n+(other[i]-n)*fraction);
    out.push({id,anchor,stub:e,offset:dist(p,centers[side])});
   }
  }
  return out;
 };
 // Sparse Dijkstra with binary heap. Only high-class directed edges.
 function shortest(start,targets){
  const d=new Map([[start,0]]),prev=new Map(),heap=[[0,start]];
  const push=item=>{let i=heap.length;heap.push(item);while(i){const p=(i-1)>>1;if(heap[p][0]<=item[0])break;heap[i]=heap[p];i=p}heap[i]=item};
  const pop=()=>{const first=heap[0],last=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let j=i*2+1;if(j+1<heap.length&&heap[j+1][0]<heap[j][0])j++;if(heap[j][0]>=last[0])break;heap[i]=heap[j];i=j}heap[i]=last}return first};
  const left=new Set(targets);
  while(heap.length&&left.size){const [cost,id]=pop();if(cost!==d.get(id))continue;left.delete(id);
   for(const e of edges.get(id)||[]){const next=cost+e.d;if(next<(d.get(e.b)??Infinity)&&next<35000){d.set(e.b,next);prev.set(e.b,e);push([next,e.b])}}
  }
  return {d,prev};
 }
 const directions={};
 for(const [from,to] of [['honshu','shikoku'],['shikoku','honshu']]){
  const starts=gate(from,true),ends=gate(to,false);let best=null;
  if(!starts.length||!ends.length)throw Error('missing IC ordinary-road connections '+from+' '+JSON.stringify({starts:starts.length,ends:ends.length}));
  for(const s of starts){const {d,prev}=shortest(s.id,ends.map(e=>e.id));
   for(const e of ends){const distance=d.get(e.id);if(!Number.isFinite(distance)||distance<14000||distance>28000)continue;
    const path=[];let id=e.id;while(id!==s.id){const p=prev.get(id);if(!p)break;path.unshift(p);id=p.a}if(id!==s.id)continue;
    if(path[0]?.kind!=='motorway_link'||path.at(-1)?.kind!=='motorway_link')continue;
    const e30=path.filter(p=>p.kind==='motorway'&&/(^|[; ])E30($|[; ])/.test(p.ref)).reduce((n,p)=>n+p.d,0);
    if(e30<10000)continue;
    const score=distance+s.offset+e.offset;if(best&&score>=best.score)continue;
    const line=[s.anchor,coords.get(s.id),...path.map(p=>coords.get(p.b)),e.anchor];
    const meter=line.slice(1).reduce((n,p,i)=>n+dist(line[i],p),0);
    let mid=line[1],walk=0;for(let i=1;i<line.length;i++){walk+=dist(line[i-1],line[i]);if(walk>=meter/2){mid=line[i];break}}
    best={score,entry:s.anchor,exit:e.anchor,mid,line,meters:meter,entryNode:s.id,exitNode:e.id,ways:[...new Set([s.stub.way,...path.map(p=>p.way),e.stub.way])],e30Meters:e30};
   }
  }
  if(!best)throw Error('no connected E30 candidate '+from);
  delete best.score;directions[from+'-to-'+to]=best;
 }
 return {schema:1,status:'research-only',source:'OpenStreetMap contributors / ODbL',osmTimestamp:data.osm3s?.timestamp_osm_base||null,directions};
}
module.exports={derive};
