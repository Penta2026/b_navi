/* Phase 4.4 — offline geographical corridor selector. No network or GPS.
 * Ranking is a proxy: straight-line access + published or audited corridor
 * length. It is not road distance, fastest route, sailing or fare evidence.
 * Existing 19 BRFs are not changed. Selection is per original leg.
 */
(function(root){'use strict';
const get=(name,path)=>root[name]||(typeof require==='function'?require(path):null);
const P=get('BNaviRegionalRoutePlan','./regional-route-plan.js');
const Seto=get('BNaviRegionalSeto','./regional-seto.js'),Akashi=get('BNaviRegionalAkashiNaruto','./regional-akashi.js');
const E76=get('BNaviRegionalE76','./regional-e76.js');
const ids=['shimanami-highway','seto-highway','akashi-naruto'];
const labels={'shimanami-highway':'しまなみ海道（高速）','shimanami-moped':'しまなみ海道（原付通路）','seto-highway':'瀬戸大橋','akashi-naruto':'明石海峡大橋・大鳴門橋','kobe-takamatsu':'神戸～高松フェリー','uno-miyanoura-takamatsu':'宇野～直島（宮浦）～高松フェリー乗継候補'};
const clone=x=>JSON.parse(JSON.stringify(x));
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
function km(a,b){const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,x)))}
function bridgeReference(id,dir,deps){
 if(id==='shimanami-highway'){
  if(deps.e76&&E76){const r=E76.reference(deps.e76,dir);return {entry:r.entry,exit:r.exit,meters:r.meters,source:deps.e76.sourceSha256};}
  // R317 anchor and Imabari-side island centre from the existing router.
  // These are ranking anchors ONLY, not motorway ICs or BRouter waypoints.
  const p=[[34.40917,133.216611],[34.064,132.995]];
  if(dir==='shikoku-to-honshu')p.reverse();
  return {entry:p[0],exit:p[1],meters:59400,source:'JB本四高速 E76 59.4km / 既存しまなみ参考点'};
 }
 const a=id==='seto-highway'?Seto:Akashi,d=id==='seto-highway'?deps.seto:deps.akashi;
 const v=a.reference(d,dir);
 return {entry:v.entry,exit:v.exit,meters:v.meters,source:d.sourceSha256};
}
function rank(from,to,dir,deps){
 return ids.map(id=>{const ref=bridgeReference(id,dir,deps);
  return {id,name:labels[id],scoreKm:km(from,ref.entry)+ref.meters/1000+km(ref.exit,to),referenceOnly:true};
 }).sort((a,b)=>a.scoreKm-b.scoreKm||ids.indexOf(a.id)-ids.indexOf(b.id));
}
function chooseLeg({from,to,fromRegion,toRegion,vehicle,ferryPolicy='alternative',highwayPolicy='ask'},deps){
 if(!valid(from)||!valid(to)||![0,1,2].includes(vehicle)||!['alternative','prefer','avoid'].includes(ferryPolicy)||!['ask','allow','avoid'].includes(highwayPolicy))throw Error('横断選択条件不正');
 if(!fromRegion||!toRegion)return {kind:'unresolved',reason:'島判定が不確実です'};
 if(fromRegion===toRegion)return {kind:'road',id:null};
 const dir=fromRegion+'-to-'+toRegion;
 if(!['honshu-to-shikoku','shikoku-to-honshu'].includes(dir))return {kind:'outside-phase4',reason:'別地域の横断は既存処理で扱います'};
 const ranked=rank(from,to,dir,deps),best=ranked[0];
 const result={direction:dir,ranked,geographicCorridor:best.id,scoreBasis:'straight-line-access-plus-corridor-length',navigable:false};
 const west=best.id==='shimanami-highway';
 const ferry=best.id==='akashi-naruto'?'kobe-takamatsu':best.id==='seto-highway'?'uno-miyanoura-takamatsu':null;
 if(vehicle<2||highwayPolicy==='avoid'){
  if(west&&vehicle<2&&ferryPolicy!=='prefer')return {...result,kind:'moped-bridge',id:'shimanami-moped',name:labels['shimanami-moped'],requiresVerification:true};
  if(ferryPolicy==='avoid')return {...result,kind:'unresolved',id:null,reason:'利用可能な近隣横断を確認できません。しまなみへ強制迂回しません。'};
  if(!ferry)return {...result,kind:'ferry-pending',id:null,name:'西側フェリー候補',reason:'工程5で港と車種条件を確認'};
  return {...result,kind:'ferry-pending',id:ferry,name:labels[ferry],requiresVerification:true,requiresApproval:true,reason:'フェリーの便・乗継・車種・港接続を工程5で確認'};
 }
 // Large bikes retain road mode for approaches; corridor selection never
 // implicitly enables motorway elsewhere. Explicit ferry preference is
 // respected as a pending request, not silently overridden by a bridge.
 if(ferryPolicy==='prefer')return {...result,kind:'ferry-pending',id:ferry,name:ferry?labels[ferry]:'西側フェリー候補',requiresVerification:true,requiresApproval:true};
 return {...result,kind:'highway',id:best.id,name:best.name,requiresVerification:true};
}
function select({points,regions,vehicle,journey,style,options={},ferryPolicy='alternative',highwayPolicy='ask'},deps){
 P.plan({points,regions,vehicle,journey,style,options,ferryPolicy,highwayPolicy});
 const legs=points.slice(1).map((to,i)=>({index:i+1,...chooseLeg({from:points[i],to,fromRegion:regions[i],toRegion:regions[i+1],vehicle,ferryPolicy,highwayPolicy},deps)}));
 const crossings=legs.filter(l=>l.kind!=='road');
 const crossIds=[...new Set(crossings.map(l=>l.id).filter(Boolean))];
 const pending=crossings.filter(l=>['unresolved','ferry-pending','outside-phase4'].includes(l.kind));
 // Mixed crossings remain an ordered plan, never silently collapse to
 // one bridge. Full mixed-region Dig integration is phase 6.
 const dispatch=!crossings.length?'ordinary':pending.length?'pending':crossIds.length===1?crossIds[0]:'mixed';
 return {version:1,vehicle,journey,style,profile:P.profileFor(vehicle,journey,style),points:clone(points),regions:clone(regions),options:clone(options),ferryPolicy,highwayPolicy,legs,crossIds,dispatch,executable:false,navigable:false};
}
function prepare(spec,deps){
 const selection=select(spec,deps);
 if(selection.dispatch==='shimanami-highway'&&deps.e76&&E76){return {selection,kind:'regional-runner',compiled:E76.compile({...spec,data:deps.e76}),adapter:E76,data:deps.e76};}
 if(selection.dispatch==='seto-highway'||selection.dispatch==='akashi-naruto'){
  const seto=selection.dispatch==='seto-highway',adapter=seto?Seto:Akashi,data=seto?deps.seto:deps.akashi;
  const compiled=adapter.compile({...spec,data});
  return {selection,kind:'regional-runner',compiled,adapter,data};
 }
 if(['shimanami-moped','shimanami-highway'].includes(selection.dispatch))return {selection,kind:'legacy-shimanami'};
 return {selection,kind:selection.dispatch==='ordinary'?'ordinary':'pending'};
}
const api={rank,chooseLeg,select,prepare};root.BNaviRegionalCrossingChoice=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
