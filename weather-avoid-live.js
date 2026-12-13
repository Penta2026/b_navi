/* 15.6.6: temporary local rain detour, then rejoin the verified original route.
 * No visited waypoints, bridge crossings or saved route records are rewritten. */
(function(root){'use strict';
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
const A=root.BNaviWeatherAvoid||(typeof require==='function'?require('./weather-avoid.js'):null);
const W=root.BNaviWeather||(typeof require==='function'?require('./weather-core.js'):null);
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function cumulative(points){const cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+R.km(points[i-1],points[i]));return cum}
function locate(points,cum,origin,from=0,to=points.length-1){
 const sy=111195,sx=111320*Math.cos(origin[0]*Math.PI/180),hits=[];
 for(let i=from;i<to;i++){const a=points[i],b=points[i+1],ax=(a[1]-origin[1])*sx,ay=(a[0]-origin[0])*sy,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*sy,n=dx*dx+dy*dy,t=Math.max(0,Math.min(1,n?-(ax*dx+ay*dy)/n:0));const meters=Math.hypot(ax+t*dx,ay+t*dy);if(meters<=35)hits.push({i,t,meters,km:cum[i]+t*(cum[i+1]-cum[i]),point:a.map((v,k)=>v+(b[k]-v)*t)})}
 if(!hits.length)throw Error('現在地が確認済みの道路から35m以上離れています');
 hits.sort((a,b)=>a.meters-b.meters);const hit=hits[0];if(hits.some(h=>Math.abs(h.km-hit.km)>.25&&h.meters<=hit.meters+12))throw Error('重複道路の現在区間を特定できません');return hit;
}
function plan({points,cues,cum,origin,from=0,to=points.length-1,progress=null,target=null,maxKm=15}){
 if(!Array.isArray(points)||points.length<2||!points.every(W.valid)||!W.valid(origin)||!Array.isArray(cues)||!Number.isInteger(from)||!Number.isInteger(to)||from<0||to>=points.length||from>=to)throw Error('現在の道路区間が不正です');
 if(!Array.isArray(cum)||cum.length!==points.length)cum=cumulative(points);
 let lo=from,hi=to;
 if(Number.isInteger(progress)){if(progress<from||progress>to)throw Error('現在の進行区間を確認できません');lo=progress;while(lo>from&&cum[progress]-cum[lo]<.15)lo--;hi=progress;while(hi<to&&cum[hi]-cum[progress]<.2)hi++}
 const hit=locate(points,cum,origin,lo,hi);let limit=Math.min(cum[to]-.1,hit.km+maxKm);
 if(target){let targetKm=null;const sy=111195,sx=111320*Math.cos(target[0]*Math.PI/180);for(let j=hit.i;j<to;j++){const a=points[j],b=points[j+1],ax=(a[1]-target[1])*sx,ay=(a[0]-target[0])*sy,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*sy,n=dx*dx+dy*dy,t=Math.max(j===hit.i?hit.t:0,Math.min(1,n?-(ax*dx+ay*dy)/n:0));if(Math.hypot(ax+t*dx,ay+t*dy)<=300){targetKm=cum[j]+t*(cum[j+1]-cum[j]);break}}if(targetKm===null&&to===points.length-1)throw Error('次の経由地が確認できません');if(targetKm!==null)limit=Math.min(limit,targetKm-.25)}
 let end=hit.i+1;while(end+1<=to&&cum[end+1]<=limit)end++;
 if(cum[end]>limit||cum[end]-hit.km<1)throw Error('次の経由地・橋・ICまでに安全な回避と合流区間を確保できません');
 const segment=[hit.point,...points.slice(hit.i+1,end+1)];
 return {origin:origin.slice(),hit,end,points,cues,cum,segment,join:points[end],remainingKm:cum.at(-1)-hit.km,localKm:cum[end]-hit.km};
}
function splice(p,track){
 if(!Array.isArray(track?.points)||track.points.length<2||!track.points.every(W.valid)||!Array.isArray(track.cues)||track.cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=track.points.length||typeof c.desc!=='string'))throw Error('回避候補の案内情報が不正です');
 if(C.meters(track.points[0],p.origin)>35||C.meters(track.points.at(-1),p.join)>1)throw Error('現在地・元の道路への接続を確認できません');
 const exact=C.meters(track.points.at(-1),p.join)<=1,tail=p.points.slice(p.end+(exact?1:0)),offset=track.points.length-(exact?1:0);
 const points=[...track.points,...tail],cues=[...track.cues.filter(c=>c.desc!=='destination'&&c.desc!=='start'),...p.cues.filter(c=>c.offset>=p.end).map(c=>({...c,offset:offset+c.offset-p.end}))].map(c=>({...c,point:points[c.offset]}));
 return {points,cues};
}
async function searchLive({plan:p,profile,depart,averageKmh,client,routeQuery,validateTrack,validateRemaining,current,onProgress,signal,maxDistanceKm=Infinity}){
 const baseline={sections:[{type:'road',points:p.segment}]};
 return A.search({baseline,stops:[p.origin,p.join],depart,averageKmh,client,current,onProgress,signal,maxDistanceKm,
  query:async option=>{const r=await routeQuery([p.origin,p.join],profile,{alternativeIndex:option.alternativeIndex,nogos:option.stageNogos.map(({point,radius})=>({point,radius})),reviewArrival:false});if(!r?.track||r.arrivalReview||!r.gpx)throw Error('回避候補の道路情報が不正です');validateTrack(r.track);const remaining=splice(p,r.track);validateRemaining(remaining);return {sections:[{type:'road',points:r.track.points}],remaining,connector:r.track}},
  validate:r=>{validateRemaining(r.remaining);return true}});
}
const api={cumulative,locate,plan,splice,searchLive};root.BNaviRainLive=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
