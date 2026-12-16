/* Phase 3: Kanmon bridge OSM evidence discovery. Reference data only.
 * Never use an IC POI or bridge midpoint as a riding waypoint.
 */
(function(root){'use strict';
const QUERY='[out:json][timeout:25];(way["highway"="motorway"]["bridge"]["name"~"関門橋|Kanmon",i](33.94,130.93,33.99,130.99);way["highway"="motorway"]["bridge"]["ref"~"E2A"](33.94,130.93,33.99,130.99););out tags geom;';
const SOURCE='https://overpass-api.de/api/interpreter';
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=33.94&&p[0]<=33.99&&p[1]>=130.93&&p[1]<=130.99;
function meters(a,b){return Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos(a[0]*Math.PI/180))}
function inspect(elements){
 if(!Array.isArray(elements))throw Error('関門橋道路資料が不正です');
 const candidates=[];
 for(const w of elements){
  const t=w.tags||{};
  if(w.type!=='way'||!Number.isSafeInteger(w.id)||t.highway!=='motorway'||!t.bridge||t.bridge==='no'||!(/関門橋|Kanmon/i.test(t.name||'')||/(^|;)E2A(;|$)/.test(t.ref||'')))continue;
  if(['access','vehicle','motor_vehicle','motorcycle'].some(k=>['no','private'].includes(t[k])))continue;
  if(!['yes','1','true','-1'].includes(t.oneway))continue;
  if(!Array.isArray(w.geometry)||w.geometry.length<2)continue;
  let points=w.geometry.map(p=>[p.lat,p.lon]);if(!points.every(valid))continue;
  if(t.oneway==='-1')points.reverse();
  const from=points[0],to=points.at(-1);
  // This is orientation of an OSM way, not a verified IC connection.
  const delta=to[0]-from[0];
  if(Math.abs(delta)<.0001)continue;
  candidates.push({wayId:w.id,direction:delta<0?'honshu-to-kyushu':'kyushu-to-honshu',points,lengthMeters:points.slice(1).reduce((n,p,i)=>n+meters(points[i],p),0),tags:t,referenceOnly:true});
 }
 return {source:SOURCE,candidates,ready:false,reason:'方向別の橋本体候補のみ。ICランプ・連続性・実BRouter照合は未確定'};
}
async function discover(netFetch=fetch){
 const r=await netFetch(SOURCE,{method:'POST',body:new URLSearchParams({data:QUERY}),signal:AbortSignal.timeout(35000)});
 if(!r.ok)throw Error('関門橋OSM資料取得失敗 HTTP '+r.status);
 return inspect((await r.json()).elements);
}
const api={QUERY,SOURCE,inspect,discover};root.BNaviKanmonHighwayEvidence=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
