/* 16.2: read-only, nationwide forward junction detection.
 * Input junctions are normalized topology records, NOT geometric road crossings.
 * All distances in metres; coordinates [latitude, longitude].
 * No routing, GPS watcher, network or display side effects. */
(function(root){'use strict';
const P=Object.freeze({ahead:800,accuracy:35,offRoute:35,nodeTolerance:8,armAngle:30,armOffset:12,armTolerance:8,ambiguityDistance:45,maxCandidates:20});
const major=new Set(['trunk','primary','secondary','tertiary']);
const roads=new Set([...major,'unclassified','residential','living_street','service']);
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;
const xy=(p,o)=>[(p[1]-o[1])*111320*Math.cos(o[0]*Math.PI/180),(p[0]-o[0])*111195];
const meters=(a,b)=>{const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742000*Math.asin(Math.min(1,Math.sqrt(x)))};
const bearing=(a,b)=>{const [x,y]=xy(b,a);return (Math.atan2(x,y)*180/Math.PI+360)%360};
const delta=(a,b)=>((b-a+540)%360)-180;
function prepare(points){
 if(!Array.isArray(points)||points.length<2||points.length>200000||!points.every(valid))throw Error('案内経路の座標が不正です');
 const cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+meters(points[i-1],points[i]));
 if(cum.at(-1)<1)throw Error('案内距離がありません');
 return {points,cum,length:cum.at(-1)};
}
function at(route,d){
 d=Math.max(0,Math.min(route.length,d));const {points,cum}=route;let lo=0,hi=cum.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m}
 const l=cum[hi]-cum[lo],t=l?(d-cum[lo])/l:0;return points[lo].map((v,k)=>v+(points[hi][k]-v)*t);
}
function projections(route,point,min=0,max=route.length,tolerance=35){
 const {points,cum}=route,hits=[];let lo=0,hi=cum.length-1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(cum[m]<min)lo=m;else hi=m}
 for(let i=lo;i<points.length-1&&cum[i]<=max;i++){
  const len=cum[i+1]-cum[i];if(len<=0||cum[i+1]<min)continue;
  const a=xy(points[i],point),b=xy(points[i+1],point),dx=b[0]-a[0],dy=b[1]-a[1],n=dx*dx+dy*dy;if(!n)continue;
  const t=Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/n)),d=cum[i]+t*len;
  if(d<min||d>max)continue;
  const error=Math.hypot(a[0]+t*dx,a[1]+t*dy);
  if(error<=tolerance)hits.push({distance:d,error,index:i,heading:bearing(points[i],points[i+1])});
 }
 return hits.sort((a,b)=>a.error-b.error||a.distance-b.distance);
}
function locate(route,{position,accuracy,heading=null,progress=null,blocked=false,sectionType='road'}={}){
 if(blocked||sectionType!=='road'||!valid(position)||!Number.isFinite(accuracy)||accuracy<0||accuracy>P.accuracy)return null;
 if(progress!==null&&(!Number.isFinite(progress)||progress<0||progress>route.length))return null;
 const min=progress===null?0:Math.max(0,progress-80),max=progress===null?route.length:Math.min(route.length,progress+650);
 const hits=projections(route,position,min,max,P.offRoute);
 const matched=Number.isFinite(heading)?hits.filter(h=>Math.abs(delta(h.heading,heading))<=60):hits;
 const h=matched[0];if(!h)return null;
 if(matched.some(x=>Math.abs(x.distance-h.distance)>P.ambiguityDistance&&x.error<=h.error+12))return null;
 // Without an independent heading or trusted prior route progress, suppress.
 if(!Number.isFinite(heading)&&progress===null)return null;
 return h;
}
function armInfo(j,a){
 if(!a||typeof a.id!=='string'||a.nodeId!==j.id||!roads.has(a.highway)||!['in','out','both'].includes(a.direction)||a.connected!==true||!Array.isArray(a.points)||a.points.length<2||!a.points.every(valid)||meters(j.point,a.points[0])>2)return null;
 if(a.grade!==undefined&&j.grade!==undefined&&a.grade!==j.grade)return null;
 let path;try{path=prepare(a.points)}catch{return null}
 if(path.length<P.armOffset)return null;
 const p=at(path,P.armOffset);return {...a,armPoint:p,azimuth:bearing(j.point,p)};
}
function matchArm(arms,point,azimuth,direction){
 const candidates=arms.filter(a=>(a.direction===direction||a.direction==='both')&&Math.abs(delta(a.azimuth,azimuth))<=P.armAngle&&meters(a.armPoint,point)<=P.armTolerance);
 return candidates.length===1?candidates[0]:null;
}
function inspect(route,j,hit){
 if(!j||typeof j.id!=='string'||!valid(j.point)||j.topologyVerified!==true||!Array.isArray(j.arms)||j.arms.length>32||j.gradeSeparated===true)return null;
 const d=hit.distance;if(d<18||route.length-d<18)return null;
 const arms=j.arms.map(a=>armInfo(j,a)).filter(Boolean);
 if(new Set(arms.map(a=>a.id)).size!==arms.length)return null;
 const before=at(route,d-P.armOffset),after=at(route,d+P.armOffset),inAz=bearing(j.point,before),outAz=bearing(j.point,after);
 const incoming=matchArm(arms,before,inAz,'in'),outgoing=matchArm(arms,after,outAz,'out');
 if(!incoming||!outgoing||incoming.id===outgoing.id)return null;
 // Count physical directions, not duplicate directional edges.
 const corridors=[];for(const a of arms){if(!corridors.some(b=>Math.abs(delta(a.azimuth,b))<20))corridors.push(a.azimuth)}
 if(corridors.length<3)return null;
 const substantial=j.signal===true||incoming.lanes>=2||incoming.hasLaneData===true||major.has(incoming.highway)&&arms.some(a=>a.id!==incoming.id&&a.id!==outgoing.id&&major.has(a.highway));
 if(!substantial)return null;
 const angle=delta((inAz+180)%360,outAz),abs=Math.abs(angle);
 // Geometry is a hint, not a turn regulation or lane recommendation.
 if(abs>=150)return null;
 return {junctionId:j.id,point:j.point.slice(),routeDistance:d,approachId:incoming.id,departureId:outgoing.id,approachWayId:incoming.wayId??null,departureWayId:outgoing.wayId??null,maneuver:abs<=30?'through':abs>=45?(angle>0?'right':'left'):'unknown',angle,signal:j.signal===true,source:j.source||'unknown',laneDataAvailable:incoming.hasLaneData===true};
}
function ahead(route,junctions,fix){
 if(!route||!Array.isArray(junctions)||junctions.length>10000)return [];
 const pos=locate(route,fix);if(!pos)return [];
 const end=Math.min(route.length,pos.distance+P.ahead),out=[];
 for(const j of junctions){if(!valid(j?.point))continue;
  // Nearby geographic coordinates alone are insufficient: inspect connected arms.
  const hits=projections(route,j.point,Math.max(0,pos.distance-20),Math.min(route.length,end+20),P.nodeTolerance);
  const accepted=[];
  for(const h of hits){if(hits.some(x=>Math.abs(x.distance-h.distance)<20&&x.error+0.1<h.error))continue;if(h.distance<pos.distance+5||h.distance>end)continue;const item=inspect(route,j,h);if(item&&!accepted.some(x=>Math.abs(x.routeDistance-item.routeDistance)<20))accepted.push(item)}
  for(const item of accepted)out.push({...item,distanceMeters:Math.round(item.routeDistance-pos.distance)});
 }
 out.sort((a,b)=>a.routeDistance-b.routeDistance);
 // Two source records at the same approach are not independently actionable.
 return out.filter((a,i)=>!out.some((b,k)=>k!==i&&Math.abs(a.routeDistance-b.routeDistance)<15)).slice(0,P.maxCandidates);
}
const api={P,meters,bearing,delta,prepare,at,projections,locate,inspect,ahead};root.BNaviLaneJunction=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
