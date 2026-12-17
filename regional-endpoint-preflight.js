/* Phase 6.1b: OSM road proximity screening; not a route or access guarantee. */
(function(root){'use strict';
const RADIUS=600,NEAR=100,BATCH=8,API='https://overpass-api.de/api/interpreter';
const classes=new Set(['trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street','service']);
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
const eq=(a,b)=>valid(a)&&valid(b)&&a[0]===b[0]&&a[1]===b[1];
const meters=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
function allowed(t,vehicle){
 if(![0,1,2].includes(vehicle)||!t||!classes.has(t.highway))return false;
 const denied=new Set(['no','private','destination','customers','delivery','agricultural','forestry','permit','restricted','emergency','official']);
 for(const k of ['access','vehicle','motor_vehicle','motorcycle',...(vehicle===0?['moped','mofa']:vehicle===1?['moped']:[])]){
  if(denied.has(t[k])||t[k+':conditional']||t[k+':forward']||t[k+':backward'])return false;
 }
 if(t.motorroad==='yes'||t.toll&&t.toll!=='no'||t.route==='ferry'||t.construction||t.proposed||t.area==='yes'||t.barrier&&t.barrier!=='no'||t.bridge&&t.bridge!=='no'||t.tunnel&&t.tunnel!=='no'||t.ford&&t.ford!=='no'||t.service&&['driveway','parking_aisle','emergency_access'].includes(t.service))return false;
 if(Object.keys(t).some(k=>/^(maxweight|maxheight|maxwidth|maxlength|minspeed|maxaxleload|restriction)(:|$)/.test(k)))return false;
 return true;
}
function nearest(p,ways,vehicle){
 let best=null;const scale=Math.cos(p[0]*Math.PI/180);
 for(const w of ways){
  if(w?.type!=='way'||!Number.isSafeInteger(w.id)||!allowed(w.tags,vehicle)||!Array.isArray(w.geometry))continue;
  for(let i=1;i<w.geometry.length;i++){
   const a=[w.geometry[i-1]?.lat,w.geometry[i-1]?.lon],b=[w.geometry[i]?.lat,w.geometry[i]?.lon];
   if(!valid(a)||!valid(b)||eq(a,b))continue;
   const x=(a[1]-p[1])*scale,y=a[0]-p[0],dx=(b[1]-a[1])*scale,dy=b[0]-a[0],t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy)));
   const road=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])].map(v=>Number(v.toFixed(6))),d=meters(p,road);
   if(d<=RADIUS&&(!best||d<best.distance||d===best.distance&&w.id<best.wayId))best={road,distance:d,wayId:w.id,highway:w.tags.highway};
  }
 }
 return best;
}
function stops(plan){
 if(plan?.context?.journey!=='dig'||!plan.executable||!Array.isArray(plan.points)||plan.points.length<3||plan.points.length>52||!plan.points.every(valid)||!eq(plan.points[0],plan.points.at(-1))||!Array.isArray(plan.stages))throw Error('事前照合の周遊条件が不正です');
 // Only user pins. If a pin coincides with any fixed seam, leave it to the existing audit.
 const fixed=[];
 for(const s of plan.stages){
  fixed.push(...(s.mopedStage?.via??[]));
  if(s.kind!=='road'){fixed.push(s.from,s.to);continue}
  if(s.portFrom||s.bridgeFrom||s.gateRole==='departure')fixed.push(s.from);
  if(s.portTo||s.bridgeTo||s.gateRole==='approach')fixed.push(s.to);
 }
 return plan.points.slice(0,-1).map((p,index)=>({p,index})).filter(({p,index})=>!fixed.some(q=>eq(p,q))&&!plan.points.slice(0,index).some(q=>eq(p,q)));
}
function queryText(points){if(!Array.isArray(points)||!points.length||points.length>BATCH||!points.every(valid))throw Error('事前照合の地点数・座標が不正です');return '[out:json][timeout:20];('+points.map(p=>'way(around:'+RADIUS+','+p[0]+','+p[1]+')["highway"];').join('')+');out body geom;';}
async function lookup(points,netFetch){
 const r=await netFetch(API,{method:'POST',body:new URLSearchParams({data:queryText(points)}),signal:AbortSignal.timeout(25000),credentials:'omit',cache:'no-store'});
 if(!r.ok)throw Error('道路データ HTTP '+r.status);
 const body=await r.text();if(body.length>8000000)throw Error('道路データ容量超過');
 const data=JSON.parse(body);if(data.remark||!Array.isArray(data.elements)||data.elements.length>25000)throw Error('道路データ不完全');
 return data.elements;
}
async function inspect(plan,{netFetch=fetch,isCurrent=()=>true,onProgress=()=>{},sameRegion=()=>true,collectBindings=false}={}){
 const vehicle=plan?.context?.vehicle;if(![0,1,2].includes(vehicle))throw Error('車種不正');
 const entries=stops(plan),checked=[],bindings=[];
 const guard=()=>{if(!isCurrent())throw Error('計算条件が変更されました')};
 guard();
 for(let i=0;i<entries.length;i+=BATCH){
  const chunk=entries.slice(i,i+BATCH);let ways;
  onProgress('道路事前照合 '+i+'/'+entries.length+' 地点（OSM一般道）');
  try{ways=await lookup(chunk.map(x=>x.p),netFetch)}catch(e){guard();return {status:'unavailable',checked,reason:String(e?.message||e).slice(0,160)}}
  guard();
  for(const {p,index} of chunk){
   const best=nearest(p,ways,vehicle);
   if(!best||!sameRegion(p,best.road)){return {status:'unavailable',checked,reason:(index?'経由地'+index:'拠点')+'の600m以内に同地域の道路候補を確認できません'}}
   const d=Math.round(best.distance);
   if(collectBindings){
    const repeated=plan.points.filter(q=>eq(q,p)).length;
    if(repeated!==(index===0?2:1)||plan.points.some(q=>!eq(q,p)&&meters(q,best.road)<1))return {status:'unavailable',checked,reason:'重複地点のため道路候補を共通化できません'};
    bindings.push({index,requested:p.slice(),road:best.road,meters:d,wayId:best.wayId});
   }else if(d>NEAR){
    const repeated=plan.points.filter(q=>eq(q,p)).length;
    if(repeated!==(index===0?2:1)||plan.points.some(q=>!eq(q,p)&&meters(q,best.road)<1))return {status:'unavailable',checked,reason:'重複地点のため道路候補を安全に置換できません'};
    return {status:'review',checked,candidate:{index,requested:p.slice(),road:best.road,meters:d,source:'osm-preflight',wayId:best.wayId}};
   }
   checked.push({index,meters:d,wayId:best.wayId});
  }
 }
 guard();onProgress('道路事前照合 '+entries.length+'/'+entries.length+' 地点（近接確認・経路未監査）');
 return collectBindings?{status:'bindings',checked,bindings}:{status:'near',checked};
}
const api={RADIUS,NEAR,BATCH,allowed,nearest,stops,queryText,inspect};root.BNaviRegionalEndpointPreflight=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
