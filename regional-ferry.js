/* Phase 5: ferry catalogue and region-pair candidate enumeration.
 * This does not promise a sailing or produce a road/sea route.
 * No invented coordinates; port transfer is same-terminal only.
 */
(function(root){'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
const idOk=s=>typeof s==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const sourceOk=s=>typeof s==='string'&&/^https:\/\/[^\s]+$/.test(s);
const pointOk=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
const fail=m=>{throw Error('フェリー資料：'+m)};
function createCatalogue(raw){
 if(raw?.schema!==1||!idOk(raw.revision)||!Array.isArray(raw.ports)||!Array.isArray(raw.routes)||!Array.isArray(raw.excluded)||raw.ports.length>5000||raw.routes.length>10000)fail('形式不正');
 const ports=new Map(),routes=new Map(),excluded=new Set();
 for(const p of raw.ports){
  if(!idOk(p.id)||ports.has(p.id)||!idOk(p.region)||typeof p.name!=='string'||!p.name||!sourceOk(p.source)||p.status!=='facility-confirmed'||p.roadGate!==null)fail('港資料不正・未監査ゲート');
  ports.set(p.id,clone(p));
 }
 for(const x of raw.excluded){if(!idOk(x.id)||excluded.has(x.id)||!sourceOk(x.source)||!x.reason)fail('除外資料不正');excluded.add(x.id)}
 for(const r of raw.routes){
  if(!idOk(r.id)||routes.has(r.id)||excluded.has(r.id)||!Array.isArray(r.ports)||r.ports.length!==2||r.ports[0]===r.ports[1]||!r.ports.every(p=>ports.has(p))||r.bidirectional!==true||!Array.isArray(r.vehicleClasses)||!r.vehicleClasses.length||r.vehicleClasses.some(v=>![0,1,2].includes(v))||new Set(r.vehicleClasses).size!==r.vehicleClasses.length||!sourceOk(r.source)||!/^\d{4}-\d{2}-\d{2}$/.test(r.reviewed)||!['vehicle-ferry','limited-motorcycle-passenger-ship'].includes(r.service)||r.service==='limited-motorcycle-passenger-ship'&&(!r.vessel||r.vehicleClasses.includes(2))||!['first-come','reservation-recommended','operator-check'].includes(r.boarding)||r.sailingStatus!=='unknown'||r.fare!==null||r.seaGeometry!==null||r.minutes!==null&&(!Array.isArray(r.minutes)||r.minutes.length!==2||r.minutes.some(n=>!Number.isFinite(n)||n<=0)))fail('航路資料不正 '+r.id);
  routes.set(r.id,clone(r));
 }
 return {revision:raw.revision,ports:()=>[...ports.values()].map(clone),routes:()=>[...routes.values()].map(clone),port:id=>ports.has(id)?clone(ports.get(id)):null};
}
function candidates(cat,{fromRegion,toRegion,vehicle,ferryPolicy='alternative',maxSailings=2}){
 if(!idOk(fromRegion)||!idOk(toRegion)||![0,1,2].includes(vehicle)||!['alternative','prefer','avoid'].includes(ferryPolicy)||![1,2].includes(maxSailings))fail('選択条件不正');
 if(fromRegion===toRegion||ferryPolicy==='avoid')return [];
 const byPort=new Map(),out=[];
 for(const r of cat.routes()){
  if(!r.vehicleClasses.includes(vehicle))continue;
  for(const i of [0,1]){
   const from=cat.port(r.ports[i]),to=cat.port(r.ports[1-i]),s={routeId:r.id,from,to,operator:r.operator,service:r.service,vessel:r.vessel??null,minutes:r.minutes?.[i]??null,boarding:r.boarding,source:r.source,notes:r.notes};
   if(!byPort.has(from.id))byPort.set(from.id,[]);byPort.get(from.id).push(s);
  }
 }
 const add=legs=>{
  if(legs.at(-1).to.region!==toRegion)return;
  out.push({id:legs.map(l=>l.routeId+':'+l.from.id).join('|'),legs,transferCount:legs.length-1,seaMinutes:legs.every(l=>l.minutes!==null)?legs.reduce((n,l)=>n+l.minutes,0):null,waitingMinutes:null,fare:null,requiresApproval:true,requiresSailingCheck:true,requiresRoadGateAudit:true,executable:false,navigable:false});
 };
 for(const p of cat.ports().filter(p=>p.region===fromRegion))for(const a of byPort.get(p.id)||[]){
  add([a]);
  // Only transfer at the identical port on a third region. No implied road
  // journey through another island, no guaranteed connection or cross-port hop.
  if(maxSailings===2&&a.to.region!==fromRegion&&a.to.region!==toRegion)for(const b of byPort.get(a.to.id)||[])if(b.routeId!==a.routeId&&b.to.id!==a.from.id)add([a,b]);
 }
 return out.sort((a,b)=>a.transferCount-b.transferCount||a.id.localeCompare(b.id));
}
function plan(cat,{points,regions,vehicle,journey,style,ferryPolicy='alternative'}){
 if(!Array.isArray(points)||points.length<2||points.length>52||!points.every(pointOk)||!Array.isArray(regions)||regions.length!==points.length||!regions.every(idOk)||![0,1,2].includes(vehicle)||!['guide','dig'].includes(journey)||!['alternative','prefer','avoid'].includes(ferryPolicy))fail('旅程条件不正');
 const validStyle=journey==='dig'?['smart','adventure','luxury']:vehicle===2?['beginner','general','explore','fasttravel_priority']:['beginner','general','explore'];
 if(!validStyle.includes(style))fail('走行モード不正');
 if(journey==='dig'&&(points.length<3||points[0][0]!==points.at(-1)[0]||points[0][1]!==points.at(-1)[1]))fail('帰着点不一致');
 const legs=points.slice(1).map((to,i)=>({index:i+1,from:clone(points[i]),to:clone(to),fromRegion:regions[i],toRegion:regions[i+1],kind:regions[i]===regions[i+1]?'road':'crossing',candidates:candidates(cat,{fromRegion:regions[i],toRegion:regions[i+1],vehicle,ferryPolicy})}));
 return {version:1,catalogueRevision:cat.revision,vehicle,journey,style,ferryPolicy,legs,executable:false,navigable:false};
}
function extend(base,extra){
 // Keep the original catalogue revision available for old Setouchi records.
 if(base?.schema!==1||extra?.schema!==1||!idOk(extra.revision))fail('全国資料形式');
 createCatalogue(base);createCatalogue(extra);
 return createCatalogue({schema:1,revision:extra.revision,ports:[...base.ports,...extra.ports],routes:[...base.routes,...extra.routes],excluded:[...base.excluded,...extra.excluded]});
}
const api={createCatalogue,extend,candidates,plan};root.BNaviFerryCatalogue=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
