/* B_Navi nationwide search-position quality checks.
 * Provider coordinate proximity alone does not prove a facility/entrance.
 * No user-specific POI corrections and no invented coordinates.
 */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(root)root.BNaviPositionQuality=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const clean=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/株式会社|有限会社|合同会社|㈱|㈲|（株）/g,'').replace(/[\s\u3000・･、，,.．()（）\-‐-‒–—―ー－]/g,'');
 const areaTypes=new Set(['administrative','municipality','city','town','village','suburb','quarter','neighbourhood','neighborhood','locality','hamlet','county','state','region','postcode','postal_code','residential','district']);
 const areaClasses=new Set(['boundary','place']);
 const facilityClasses=new Set(['amenity','shop','tourism','office','craft','industrial','healthcare','leisure','historic','building']);
 function distance(a,b){
  const la=Number(a?.lat),lb=Number(b?.lat),oa=Number(a?.lon),ob=Number(b?.lon);
  if(![la,lb,oa,ob].every(Number.isFinite))return Infinity;
  const rad=Math.PI/180,dLat=(lb-la)*rad,dLon=(ob-oa)*rad;
  const z=Math.sin(dLat/2)**2+Math.cos(la*rad)*Math.cos(lb*rad)*Math.sin(dLon/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(z)));
 }
 function kind(row){
  if(row?.locationClass==='address'||row?.precision==='area'||row?.source==='地理院住所検索'||row?.source==='OSM住所検索')return 'area';
  const cls=String(row?.osmKey||row?.osmClass||'').toLowerCase();
  const type=String(row?.osmValue||row?.addresstype||'').toLowerCase();
  if(areaClasses.has(cls)||areaTypes.has(type))return 'area';
  if(row?.locationClass==='facility'&&row?.namedFacility===true)return 'facility';
  if(facilityClasses.has(cls))return 'facility';
  if(row?.locationClass==='facility'&&row?.source==='Photon施設名検索')return 'facility';
  // OpenPOI is a facility index (unlike the address-only GSI endpoint);
  // its match still needs name and locality checks upstream.
  if(row?.namedFacility===true&&row?.source==='OpenPOI施設名検索'&&String(row?.category||'').trim())return 'facility';
  return 'unknown';
 }
 function assess(row,expectedName,otherRows=[]){
  const type=kind(row);
  const target=clean(expectedName),name=clean(row?.name);
  const named=target.length>=3&&name.length>=3&&(
   name===target||name.includes(target)||target.includes(name)&&name.length/target.length>=.72);
  const conflicting=(otherRows||[]).some(x=>x!==row&&clean(x?.name)===name&&name.length>=3&&distance(x,row)>350);
  const matching=(otherRows||[]).some(x=>x!==row&&x.source!==row.source&&kind(x)==='facility'&&
   clean(x.name)===name&&distance(x,row)<=150);
  // A facility object is a useful candidate, not a verified entrance.
  const level=type==='area'?'area':type==='facility'&&named&&!conflicting?'facility':'uncertain';
  return {kind:type,level,conflicting,matching,named,
   label:level==='area'?'住所・地域の代表位置':level==='facility'?'施設名と種別が一致する位置候補':'施設位置は未確定',
   note:conflicting?'⚠ 同名の位置候補が離れている':level==='area'?'番地・建物・入口は未確認':level==='facility'?'施設の入口・通行可否は未確認':'位置と入口を地図で確認'};
 }
 function mark(row,expectedName,others=[]){
  const quality=assess(row,expectedName,others);
  return {...row,positionQuality:quality,locationClass:quality.level==='area'?'address':quality.level==='facility'?'facility':'uncertain'};
 }
 return Object.freeze({kind,distance,assess,mark});
});
