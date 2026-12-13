/* 16.6: optional, non-interrupting lane information voice. No legal instructions. */
(function(root){'use strict';
const KEY='bnavi.lane.voice.v1',MIN=180,MAX=300,COOLDOWN=15000;
function vehicleClass(active,selected){
 // B_Navi option 0 explicitly includes traditional and new-standard general mopeds.
 // Do not derive from displacement, an imported GPX, or a missing selected class.
 if(!Number.isInteger(active)||typeof selected!=='string'||String(active)!==selected)return null;
 return active===0?'moped':active===1||active===2?'motorcycle':null;
}
function load(storage){try{return storage.getItem(KEY)==='true'}catch{return false}}
function save(storage,on){try{storage.setItem(KEY,on===true?'true':'false')}catch{}return on===true}
function message(c,r,vehicle){
 if(!c||!r||!['moped','motorcycle'].includes(vehicle)||!['left','through','right'].includes(c.maneuver)||!Number.isFinite(c.distanceMeters)||c.distanceMeters<MIN||c.distanceMeters>MAX)return null;
 if(r.state==='restricted'&&r.legalPermission==='mapped-prohibition')return 'この先の交差点は、地図に通行規制情報があります。現地の標識を確認してください。';
 if(vehicle==='moped'&&c.maneuver==='right'&&r.issues?.includes('moped-right-turn-unresolved'))return 'この先の交差点では、原付の右折方法を現地の標識で確認してください。';
 if(r.state!=='reference'||!r.compatible?.length||!Array.isArray(r.lanes)||r.lanes.length<2||r.lanes.some(l=>!Array.isArray(l.turns)||!l.turns.length))return null;
 const sets=new Set(r.lanes.map(l=>l.turns.slice().sort().join(';')));
 if(sets.size<2&&!r.boundaries?.some(b=>b.leftToRight===false||b.rightToLeft===false))return null;
 const d={left:'左折',through:'直進',right:'右折'}[c.maneuver];
 return 'この先の交差点は、'+d+'方向の車線情報があります。現地の標識を確認してください。';
}
function createGate({now=()=>Date.now(),announce=()=>false}={}){
 let route=null,seen=new Set(),last=-Infinity;
 function reset(){route=null;seen.clear();last=-Infinity}
 function tick({candidate,rules,vehicle,routeKey,enabled=false,turnMeters=null,blocked=false}={}){
  if(blocked||!enabled||routeKey==null||!(turnMeters===Infinity||Number.isFinite(turnMeters)&&turnMeters>180))return false;
  if(route!==routeKey){route=routeKey;seen.clear()}
  const text=message(candidate,rules,vehicle);if(!text||!Number.isFinite(candidate.routeDistance))return false;
  const key=[candidate.junctionId,candidate.approachId,candidate.departureId,Math.round(candidate.routeDistance)].join('|');
  const t=now();if(seen.has(key)||t-last<COOLDOWN)return false;
  // Only mark after actual speech accepted, never queue or cancel another announcement.
  if(!announce(text))return false;
  seen.add(key);last=t;if(seen.size>512)seen.delete(seen.values().next().value);return true;
 }
 return {tick,reset};
}
const api={KEY,MIN,MAX,vehicleClass,load,save,message,createGate};root.BNaviLaneVoice=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
