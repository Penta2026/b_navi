/* Ordered-point GPX importer for B_Navi.
 * GPX <rtept>/<wpt> without a road track is an itinerary, not road geometry.
 * It must be routed using the active motorcycle profile before navigation.
 */
(function(root){
'use strict';
function namedChildren(node,tag){return Array.from(node.getElementsByTagNameNS('*',tag));}
function childText(node,tag){
 const direct=Array.from(node.children||[]).find(child=>child.localName===tag);
 return (direct?.textContent||'').trim();
}
function point(node){
 const lat=Number(node.getAttribute('lat')),lon=Number(node.getAttribute('lon'));
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<20||lat>46||lon<122||lon>154)
  throw Error('GPX内の地点座標が不正です（日本国内の緯度・経度を確認してください）。');
 return {coords:[lat,lon],name:childText(node,'name')};
}
function parse(doc){
 if(!doc||namedChildren(doc,'trkpt').length)return null;
 const routes=namedChildren(doc,'rte');
 let nodes=[];
 for(const route of routes){
  const items=Array.from(route.children||[]).filter(n=>n.localName==='rtept');
  if(items.length>=2){nodes=items;break;}
 }
 let kind='route';
 if(nodes.length<2){nodes=namedChildren(doc,'wpt');kind='waypoints';}
 if(nodes.length<2)return null;
 // <rtept> with BRouter extension offsets is a turn-cue list, not an itinerary.
 if(kind==='route'&&nodes.some(n=>namedChildren(n,'offset').length))return null;
 const title=routes.map(r=>childText(r,'name')).join(' ');
 const designated=/BNAV-ITINERARY-1/i.test(title)||/MichiNoTochu/i.test(doc.documentElement?.getAttribute('creator')||'');
 // A dense, unnamed <rtept> line may represent geometry instead of stops.
 if(kind==='route'&&!designated&&nodes.length>20)return null;
 if(nodes.length>52)throw Error('GPXの立寄地点が多すぎます（出発・到着を含め52地点まで）。');
 const points=nodes.map(point);
 return {kind,points,via:points.slice(1,-1),start:points[0],goal:points.at(-1)};
}
// A MichiNoTochu one-way itinerary becomes a DIG round trip:
// start -> original goal -> original vias (their order unchanged) -> start.
function toDig(itinerary){
 if(!itinerary||!itinerary.start||!itinerary.goal||!Array.isArray(itinerary.via))throw Error('出発地・目的地が必要です。');
 const base=itinerary.start,via=[itinerary.goal,...itinerary.via];
 if(via.length>50)throw Error('ディグの経由地は50件までです。道の途中。で地点数を減らしてください。');
 const valid=p=>Array.isArray(p?.coords)&&p.coords.length===2&&p.coords.every(Number.isFinite)&&p.coords[0]>=20&&p.coords[0]<=46&&p.coords[1]>=122&&p.coords[1]<=154;
 if(![base,...via].every(valid))throw Error('拠点・経由地の座標が不正です。');
 // DIG disallows the base as an intermediate stop; avoid rounding-related invalidity too.
 const key=p=>p.coords.map(n=>n.toFixed(6)).join(',');
 if(via.some(p=>key(p)===key(base)))throw Error('拠点と同じ地点は経由地にできません。道の途中。で地点を確認してください。');
 return {base,via};
}
const api={parse,toDig};root.BNaviGpxItinerary=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
