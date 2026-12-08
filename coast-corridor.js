/* Coastal touring corridor analysis: offline approximate coastline,
 * never a road graph, navigation instruction, or verified sea view.
 * Geometry: Natural Earth 1:50m coastline (public domain).
 */
(function(root,factory){
 'use strict';
 const api=factory();
 root.BNaviCoastCorridor=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const RAD=Math.PI/180;
 const coastDataUrl='./data/japan_coast_reference.json';
 let lastPromise=null;
 function km(a,b){
  const dlat=(b[0]-a[0])*RAD,dlon=(b[1]-a[1])*RAD;
  const h=Math.sin(dlat/2)**2+Math.cos(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.sin(dlon/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(h)));
 }
 function validPoint(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);}
 function validate(data){
  if(data?.version!==1||!Array.isArray(data.lines)||data.lines.length<1)throw Error('沿岸形状データが不正です');
  if(!data.lines.every(line=>Array.isArray(line)&&line.length>=2&&line.every(validPoint)))
   throw Error('沿岸形状データの座標が不正です');
  return data;
 }
 async function load(fetcher=fetch){
  if(lastPromise)return lastPromise;
  const task=(async()=>{
   const r=await fetcher(coastDataUrl,{cache:'force-cache'});
   if(!r.ok)throw Error('沿岸形状データ取得 HTTP '+r.status);
   return validate(await r.json());
  })();
  lastPromise=task;
  try{return await task}catch(error){if(lastPromise===task)lastPromise=null;throw error;}
 }
 function nearestKm(p,data){
  const latitude=p[0],lonFactor=111.2*Math.cos(latitude*RAD);
  let nearest=Infinity;
  for(const line of data.lines){
   for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    if(Math.abs(a[0]-latitude)>.18&&Math.abs(b[0]-latitude)>.18)continue;
    if(Math.abs(a[1]-p[1])>.24&&Math.abs(b[1]-p[1])>.24)continue;
    const ax=(a[1]-p[1])*lonFactor,ay=(a[0]-latitude)*111.2;
    const bx=(b[1]-p[1])*lonFactor,by=(b[0]-latitude)*111.2;
    const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;
    const t=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;
    const d=Math.hypot(ax+t*dx,ay+t*dy);
    if(d<nearest)nearest=d;
   }
  }
  return nearest;
 }
 // Score continuous driving segments, not the number of GPX vertices.
 // We deliberately allow stretches inland: this is a scenic corridor,
 // not strict tracing of the shoreline.
 function scoreTrack(points,data,{nearKm=6,outerKm=12,sampleKm=1.5}={}){
  validate(data);
  if(!Array.isArray(points)||points.length<2||points.some(p=>!validPoint(p)))
   throw Error('沿岸評価用道路軌跡が不正です');
  let totalKm=0,coastalKm=0,nearRoadKm=0,longestKm=0,runKm=0,samples=0;
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],length=km(a,b);
   if(length===0)continue;
   const steps=Math.max(1,Math.ceil(length/sampleKm));
   const weight=length/steps;
   for(let j=0;j<steps;j++){
    const t=(j+.5)/steps,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    const d=nearestKm(p,data);
    const factor=d<=nearKm?1:d<=outerKm?(outerKm-d)/(outerKm-nearKm):0;
    coastalKm+=weight*factor;totalKm+=weight;samples++;
    if(d<=nearKm){nearRoadKm+=weight;runKm+=weight;longestKm=Math.max(longestKm,runKm)}
    else runKm=0;
   }
  }
  const fraction=totalKm>0?coastalKm/totalKm:0;
  return {totalKm,coastalKm,nearRoadKm,longestKm,fraction,samples,
   classification:coastalKm>=15&&(fraction>=.27||longestKm>=28)?'coastal-corridor':'unverified'};
 }
 // Alternate route must add meaningful coastal driving, not just detour
 // to a stationary shoreline point. Allow moderate touring detours.
 function preferAlternate(base,alternate){
  if(!base||!alternate||!base.totalKm||!alternate.totalKm)return false;
  if(alternate.totalKm>base.totalKm*1.65)return false;
  return alternate.coastalKm>=base.coastalKm+12&&alternate.fraction>=base.fraction+.08;
 }
 return Object.freeze({load,validate,scoreTrack,nearestKm,preferAlternate,km});
});
