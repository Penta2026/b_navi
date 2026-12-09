/* B_Navi short-lived route comparison.
 * Navigation GPX/voice route always stays separate from presentation overlays.
 * Comparison is intentionally in-memory; named My Routes provides long-term storage.
 */
(function(root){
 'use strict';
 const MAX=5;
 const COLORS=Object.freeze(['#e06a21','#8147b7','#17886a','#c74382','#9c7111']);
 const text=x=>String(x??'').trim();
 function key({start,goal,vehicle}){
  return text(start)+'|'+text(goal)+'|'+String(vehicle);
 }
 function valid(row){
  return Boolean(row&&row.type==='normal'&&typeof row.id==='string'&&text(row.start)&&text(row.goal)&&
   Number.isInteger(Number(row.vehicle))&&Array.isArray(row.sections)&&
   row.sections.some(s=>s.type==='road'&&Array.isArray(s.points)&&s.points.length>=2));
 }
 function fingerprint(row){
  const road=row.sections.filter(s=>s.type==='road');
  const summary=road.map(s=>[s.points.length,s.points[0],s.points.at(-1)]);
  return JSON.stringify([key(row),row.mode,row.preferences,row.customEnabled,row.tuning,
   row.biwakoBridge,row.via,summary]);
 }
 function insert(history,route){
  if(!valid(route))return {entries:Array.isArray(history)?history:[],inserted:false};
  const prior=Array.isArray(history)?history.filter(x=>key(x)===key(route)):[];
  const same=fingerprint(route);
  const filtered=prior.filter(x=>fingerprint(x)!==same);
  return {entries:[...filtered,route].slice(-MAX),inserted:true};
 }
 function distanceDifference(value,min){
  if(!Number.isFinite(value)||!Number.isFinite(min)||min<=0)return '';
  const diff=value-min;
  if(diff<.05)return '最短候補';
  return '+'+diff.toFixed(1)+' km（+'+Math.round(diff/min*100)+'%）';
 }
 // Rendering may sample geometry, but archived navigation geometry stays FULL.
 function mapSample(points,max=1400){
  if(points.length<=max)return points;
  const step=Math.ceil((points.length-1)/(max-1));
  const sampled=points.filter((_,i)=>i%step===0);
  if(sampled.at(-1)!==points.at(-1))sampled.push(points.at(-1));
  return sampled;
 }
 // Draw paths for comparison ONLY. These lines do not have cues, GPX or navigation state.
 function previewPaths(entries,activeId,hasCurrent){
  const out=[];
  for(const row of entries||[]){
   if(hasCurrent&&row.id===activeId)continue;
   for(const sec of row.sections||[]){
    if(sec.type!=='road'||!Array.isArray(sec.points)||sec.points.length<2)continue;
    out.push({type:'compare',points:mapSample(sec.points),color:row.color||COLORS[0],width:3,dash:'8 6',opacity:.80});
   }
  }
  return out;
 }
 const api=Object.freeze({MAX,COLORS,key,valid,fingerprint,insert,distanceDifference,previewPaths});
 root.BNaviRouteCompare=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
