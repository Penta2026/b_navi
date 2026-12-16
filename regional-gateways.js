/* Evidence catalogue; a facility or reference coordinate is NOT a riding waypoint. */
(function(root){'use strict';
const policy=root.BNaviRegionalRoutePlan||(typeof require==='function'?require('./regional-route-plan.js'):null);
const clone=x=>JSON.parse(JSON.stringify(x));
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
function createCatalogue(data){
 if(data?.version!==1||typeof data.revision!=='string'||!data.revision||!Array.isArray(data.gateways)||!data.links||!Array.isArray(data.shimanami))throw Error('横断資料が不正です');
 const d=clone(data),byId=new Map();
 for(const g of d.gateways){
  if(typeof g.id!=='string'||!g.id||byId.has(g.id)||!['honshu','shikoku','kyushu','hokkaido'].includes(g.region)||!['existing-reference','facility-confirmed','identification-pending'].includes(g.status)||typeof g.source!=='string'||!g.source||!(g.point===null||valid(g.point))||(g.status==='existing-reference')!==(g.point!==null))throw Error('入口資料が不正です：'+g.id);
  byId.set(g.id,g);
 }
 for(const e of policy.CROSSINGS){
  if(!Object.hasOwn(d.links,e.id))throw Error('横断資料がありません：'+e.id);
  const pair=d.links[e.id];
  if(pair===null){if(e.id!=='shimanami-moped')throw Error('入口資料の欠落：'+e.id);continue;}
  if(!Array.isArray(pair)||pair.length!==2||byId.get(pair[0])?.region!==e.a||byId.get(pair[1])?.region!==e.b)throw Error('入口と島の対応が不正：'+e.id);
 }
 if(d.shimanami.length!==6||d.shimanami.some((b,i)=>b.id!=='shimanami-'+(i+1)||b.status!=='existing-reference'||!['forward','reverse'].every(k=>valid(b.directions?.[k]?.entry)&&valid(b.directions?.[k]?.exit))))throw Error('しまなみ6橋資料が不正です');
 function crossing(id,from,to,vehicle){
  const e=policy.CROSSINGS.find(x=>x.id===id);
  if(!e||!e.vehicles.includes(vehicle)||!((from===e.a&&to===e.b)||(from===e.b&&to===e.a)))throw Error('横断・車種・方向が不正です');
  const pair=d.links[id];
  const direction=from===e.a?'forward':'reverse';
  if(pair===null)return {id,from,to,direction,referenceOnly:true,ready:false,bridges:(direction==='forward'?d.shimanami:[...d.shimanami].reverse()).map(b=>({id:b.id,name:b.name,...clone(b.directions[direction]),source:b.source})),reason:'既存6橋資料。広域接続と島内道路の検証待ち'};
  const ids=direction==='forward'?pair:[...pair].reverse();
  return {id,from,to,direction,entry:clone(byId.get(ids[0])),exit:clone(byId.get(ids[1])),referenceOnly:true,ready:false,reason:'車両接続・通行規制・運用条件をアダプターで照合'};
 }
 // Do not use proximity to a port, or a road midpoint, to classify water.
 // Existing user-selected landmark identity can supply its named region.
 function resolve(point,landHint,landmarkId=null){
  if(!valid(point)||typeof landHint!=='function')throw Error('地点判定条件が不正です');
  const hint=landHint(point);
  if(landmarkId!==null){
   const g=byId.get(landmarkId);
   if(!g)throw Error('未登録の入口資料');
   // A reference-only landmark can identify a named side but may not make
   // a stage navigable; require exact selected coordinate and known side.
   if(g.point&&g.kind!=='road-anchor'&&g.point[0]===point[0]&&g.point[1]===point[1]&&(!hint.region||hint.region===g.region))
    return {...hint,region:g.region,uncertain:true,referenceOnly:true,landmarkId:g.id,source:g.source};
  }
  return {...hint,referenceOnly:true};
 }
 return Object.freeze({revision:d.revision,crossing,resolve,list:()=>clone(d.gateways),bridgeReferences:()=>clone(d.shimanami)});
}
const api={createCatalogue};root.BNaviRegionalGateways=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
