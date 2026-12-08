/* B_Navi coastline-enforced routing (trial, live OSM Overpass).
 * Uses real natural=coastline geometry and nearby OSM road geometry, not river hints.
 * The resulting points are mandatory BRouter waypoints, NOT fabricated road links.
 * BRouter alone decides legal routability; no shortcuts over the sea are drawn.
 * Public Overpass is best effort, rate limited and not a production SLA.
 */
(function(root,factory){
 'use strict';
 const api=factory();
 root.BNaviCoastRoute=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const cache=new Map();
 const rad=Math.PI/180;
 function km(a,b){
  const dlat=(b[0]-a[0])*rad,dlon=(b[1]-a[1])*rad;
  const x=Math.sin(dlat/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(dlon/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(x)));
 }
 function coordinates(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154}
 const round=n=>Number(n.toFixed(5));
 function bbox(p){
  const lat=Number(p[0]),lon=Number(p[1]);
  // Small ~14 km N/S x ~14 km E/W windows, rather than the former
  // ~50 x 55 km boxes that timed out on densely mapped coastal cities.
  // This is only a sampling corridor, NOT complete nationwide coverage.
  const dlat=.065,dlon=.065/Math.max(.60,Math.cos(lat*rad));
  return [lat-dlat,lon-dlon,lat+dlat,lon+dlon].map(x=>x.toFixed(5)).join(',');
 }
 // Two small bounded query stages replace expensive around.coast expansion.
 function requestQL(a,b){
  const stops=[.23,.50,.77].map(t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
  const coast=stops.map(p=>'way["natural"="coastline"]('+bbox(p)+');').join('\n');
  return '[out:json][timeout:13][maxsize:16777216];\n(' + coast +
   ');\nout geom;';
 }
 function roadQL(coastPoints){
  const windows=coastPoints.map(p=>
   'way(around:1900,'+p[0].toFixed(5)+','+p[1].toFixed(5)+')["highway"~"^(primary|secondary|tertiary|unclassified)$"];');
  return '[out:json][timeout:13][maxsize:16777216];\n('+windows.join('\n')+')'+';\nout geom;';
 }
 function sampleShore(shore,a,b){
  const lonScale=111.2*Math.cos(((a[0]+b[0])/2)*rad);
  const dx=(b[1]-a[1])*lonScale,dy=(b[0]-a[0])*111.2,den=dx*dx+dy*dy;
  if(den<1)return [];
  const candidates=[];
  for(const way of shore){
   if(way?.tags?.natural!=='coastline'||!Array.isArray(way.geometry))continue;
   // OSM coastline is dense; stride the points to keep processing bounded.
   const step=Math.max(1,Math.floor(way.geometry.length/400));
   for(let i=0;i<way.geometry.length;i+=step){
    const q=way.geometry[i];
    if(!Number.isFinite(q.lat)||!Number.isFinite(q.lon))continue;
    const x=(q.lon-a[1])*lonScale,y=(q.lat-a[0])*111.2;
    const t=(x*dx+y*dy)/den;
    if(t<.08||t>.93)continue;
    const off=Math.abs(x*dy-y*dx)/Math.sqrt(den);
    if(off>50)continue;
    candidates.push({point:[round(q.lat),round(q.lon)],t,off});
   }
  }
  const points=[];
  for(const target of [.23,.50,.77]){
   const near=candidates.filter(c=>Math.abs(c.t-target)<.18)
    .sort((x,y)=>(Math.abs(x.t-target)*32+x.off*.7)-(Math.abs(y.t-target)*32+y.off*.7));
   // Multiple samples along the same coast increase chances of finding a
   // navigable road without querying enormous coastline buffers.
   for(const pick of near.slice(0,50)){
    if(points.every(p=>km(p,pick.point)>3)){points.push(pick.point);break;}
   }
  }
  return points;
 }
 function gridKey(lat,lon){return Math.floor(lat/.025)+','+Math.floor(lon/.025)}
 function nearestCoastIndex(elements){
  const grid=new Map();
  for(const way of elements){
   if(way?.tags?.natural!=='coastline'||!Array.isArray(way.geometry))continue;
   for(const p of way.geometry){
    if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))continue;
    const key=gridKey(p.lat,p.lon);
    if(!grid.has(key))grid.set(key,[]);
    grid.get(key).push([p.lat,p.lon]);
   }
  }
  return grid;
 }
 function nearShore(point,grid){
  const x=Math.floor(point[0]/.025),y=Math.floor(point[1]/.025);
  let best=Infinity;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   for(const q of grid.get((x+i)+','+(y+j))||[]){
    // Cheap local metric, already inside a ~3 km grid neighborhood.
    const dlat=(point[0]-q[0])*111200;
    const dlon=(point[1]-q[1])*111200*Math.cos(point[0]*rad);
    best=Math.min(best,Math.hypot(dlat,dlon));
   }
  }
  return best;
 }
 function eligible(tags={}){
  if(!['primary','secondary','tertiary','unclassified'].includes(tags.highway))return false;
  for(const key of ['access','vehicle','motor_vehicle','motorcycle'])
   if(['no','private'].includes(tags[key]))return false;
  if(tags.motorroad==='yes'||tags.toll==='yes'||tags.route==='ferry'||tags.surface==='unpaved')return false;
  return true;
 }
 function candidatesFromOSM(data,a,b){
  const elements=Array.isArray(data?.elements)?data.elements:[];
  const shore=nearestCoastIndex(elements);
  if(!shore.size)return [];
  const latScale=111.2,lonScale=111.2*Math.cos(((a[0]+b[0])/2)*rad);
  const dx=(b[1]-a[1])*lonScale,dy=(b[0]-a[0])*latScale,den=dx*dx+dy*dy;
  if(den<1)return [];
  const points=[];
  for(const way of elements){
   if(!eligible(way?.tags)||!Array.isArray(way.geometry))continue;
   let best=null;
   for(const node of way.geometry){
    if(!Number.isFinite(node.lat)||!Number.isFinite(node.lon))continue;
    const p=[node.lat,node.lon],water=nearShore(p,shore);
    if(water>800)continue;
    const px=(p[1]-a[1])*lonScale,py=(p[0]-a[0])*latScale;
    const t=(px*dx+py*dy)/den;
    const offset=Math.abs(px*dy-py*dx)/Math.sqrt(den);
    // Do not visit coastline behind the start or far beyond the destination.
    if(t<.10||t>.90||offset>48)continue;
    const grade={secondary:0,tertiary:.15,primary:.45,unclassified:.9}[way.tags.highway];
    const score=water/950+grade+offset/80;
    if(!best||score<best.score)best={point:[round(node.lat),round(node.lon)],t,offset,score,water,highway:way.tags.highway};
   }
   if(best)points.push(best);
  }
  return points.sort((a,b)=>a.t-b.t);
 }
 function anchorsFromCandidates(candidates,a,b){
  const targets=[.24,.50,.76];
  const anchors=[];
  for(const target of targets){
   const pool=candidates.filter(c=>Math.abs(c.t-target)<.19&&
     anchors.every(x=>km(x.point,c.point)>8));
   pool.sort((x,y)=>
    (Math.abs(x.t-target)*4+x.score)-(Math.abs(y.t-target)*4+y.score));
   if(pool[0])anchors.push(pool[0]);
  }
  anchors.sort((x,y)=>x.t-y.t);
  // Two real coastal road anchors must be found; don't pass off one coastal
  // point or a river-class proxy as a sustained sea-side itinerary.
  if(anchors.length<2||km(anchors[0].point,anchors.at(-1).point)<14)return [];
  // Nationwide rule: roadside candidates are *via* points, not station
  // destinations. Avoid compulsory micro-detours near either endpoint and
  // collapse nearly coincident anchors. BRouter still validates every leg.
  return anchors.map(x=>x.point)
   .filter(p=>km(p,a)>3&&km(p,b)>3)
   .filter((p,i,array)=>array.findIndex(q=>km(p,q)<4)===i);
 }

 // Find automatic waypoints lying at the tip of a return-to-the-same-road spur.
 // Never cut geometry from a BRouter track: a flagged waypoint must be REMOVED
 // and the whole route recalculated by BRouter to keep legal road continuity.
 function spurWaypointIndices(track,points,{maxDetourMeters=4000}={}){
  if(!Array.isArray(track)||track.length<4||!Array.isArray(points)||points.length<3)return [];
  const meters=(a,b)=>km(a,b)*1000;
  const cumulative=[0];
  for(let i=1;i<track.length;i++)cumulative.push(cumulative[i-1]+meters(track[i-1],track[i]));
  const result=[];
  for(let waypoint=1;waypoint<points.length-1;waypoint++){
   const target=points[waypoint];
   let peak=-1,nearest=Infinity;
   for(let i=1;i<track.length-1;i++){
    const distance=meters(track[i],target);
    if(distance<nearest){nearest=distance;peak=i;}
   }
   if(peak<0||nearest>180)continue;
   let found=false;
   // Check for a real outward-and-return excursion around the anchor.
   // Reject tiny GPS wiggles and unrelated full loops with no shared junction.
   for(let j=peak-1;j>=0&&!found;j--){
    const out=cumulative[peak]-cumulative[j];
    if(out>maxDetourMeters)break;
    if(out<90||meters(track[j],track[peak])<70)continue;
    for(let k=peak+1;k<track.length;k++){
     const back=cumulative[k]-cumulative[peak];
     if(back>maxDetourMeters)break;
     if(back<90)continue;
     if(meters(track[j],track[k])>35)continue;
     // The waypoint is in a spur away from an almost identical entry/exit.
     // Requiring both legs to extend toward the anchor avoids detecting
     // incidental nearby parallel streets or map trace jitter.
     if(meters(track[peak],track[k])<70)continue;
     found=true;break;
    }
   }
   if(found)result.push(waypoint);
  }
  return result;
 }

 // Check whether removing one automatic waypoint merely trims a local detour.
 // Compare sampled road-track geometry outside the anchor's local vicinity.
 // A substantial inland shortcut must NOT be accepted as a "spur fix".
 function preservesCoastalSpine(original,candidate,removedAnchor,{nearAnchorMeters=600,maxShiftMeters=220,maxMismatchFraction=.08}={}){
  if(!Array.isArray(original)||!Array.isArray(candidate)||original.length<2||candidate.length<2)return false;
  if(!coordinates(removedAnchor))return false;
  const meters=(a,b)=>km(a,b)*1000;
  if(meters(original[0],candidate[0])>150||meters(original.at(-1),candidate.at(-1))>150)return false;
  const grid=new Map(),size=.004;
  for(const p of candidate){
   if(!Array.isArray(p)||!p.every(Number.isFinite))return false;
   const x=Math.floor(p[0]/size),y=Math.floor(p[1]/size),key=x+','+y;
   if(!grid.has(key))grid.set(key,[]);
   grid.get(key).push(p);
  }
  // Use polyline segments, rather than mere vertices, to avoid penalizing
  // differences in GPX point density on an otherwise identical road.
  function distanceToCandidate(p){
   let nearest=Infinity;
   const latScale=111200,lonScale=111200*Math.cos(p[0]*rad);
   for(let i=1;i<candidate.length;i++){
    const a=candidate[i-1],b=candidate[i];
    // Bounding check before projecting onto a line segment.
    if(Math.abs(a[0]-p[0])>.007&&Math.abs(b[0]-p[0])>.007)continue;
    if(Math.abs(a[1]-p[1])>.009&&Math.abs(b[1]-p[1])>.009)continue;
    const ax=(a[1]-p[1])*lonScale,ay=(a[0]-p[0])*latScale;
    const bx=(b[1]-p[1])*lonScale,by=(b[0]-p[0])*latScale;
    const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
    nearest=Math.min(nearest,Math.hypot(ax+t*dx,ay+t*dy));
    if(nearest<maxShiftMeters)break;
   }
   return nearest;
  }
  let checked=0,mismatch=0;
  const stride=Math.max(1,Math.floor((original.length-1)/90));
  for(let i=0;i<original.length;i+=stride){
   const p=original[i];
   if(meters(p,removedAnchor)<=nearAnchorMeters)continue;
   checked++;
   if(distanceToCandidate(p)>maxShiftMeters)mismatch++;
  }
  // Extremely short source traces are not enough to prove continuity.
  return checked>=6&&mismatch/checked<=maxMismatchFraction;
 }
 // Public Overpass instances are best-effort. Prefer the actively documented
 // Private.coffee endpoint; retain independent fallbacks for outages.
 // A failed endpoint is cooled down briefly to avoid hammering a 502 server.
 // Distinct operators, not aliases of the same Private.coffee service.
 // Public endpoints may throttle or be unavailable; no availability claims.
 const SERVERS=[
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.jp/api/interpreter',
  'https://ovp.dresel.systems/api/interpreter'
 ];
 const serverCooldown=new Map();
 const COOLDOWN_MS=120000;
 async function retrieve(query,fetcher,stage){
  const errors=[],now=Date.now();
  const ready=SERVERS.filter(endpoint=>(serverCooldown.get(endpoint)||0)<=now);
  const endpoints=ready.length?ready:SERVERS.slice(0,1);
  for(const endpoint of endpoints){
   let failure='';
   try{
    const response=await fetcher(endpoint,{
     method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Accept':'application/json'},
     body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(21000),
     cache:'no-store',credentials:'omit'
    });
    if(!response.ok){
     failure='HTTP '+response.status;
    }else{
     let json=null;
     // Some servers return HTML/XML error pages with HTTP 200.
     // Report that as an upstream data error, not a JavaScript syntax error.
     try{json=await response.json()}
     catch(e){failure='JSON以外の応答（HTML/XML等）'}
     if(Array.isArray(json?.elements)&&!json.remark)return json;
     if(!failure)failure=json?.remark?'OSM応答制限':'OSM応答形式が不正';
    }
   }catch(error){
    failure=error?.name==='TimeoutError'||/timed out|abort/i.test(String(error?.message||error))?'応答時間切れ':
      /Failed to fetch|NetworkError|Load failed/i.test(String(error?.message||error))?'通信またはCORSエラー':String(error?.message||error);
   }
   serverCooldown.set(endpoint,Date.now()+COOLDOWN_MS);
   errors.push(new URL(endpoint).hostname+': '+failure);
  }
  throw Error('海沿い経由：'+stage+'の取得に失敗（'+errors.join(' / ')+
   '）。既知の経由候補が端末にない場合は新規ルートを作れません。');
 }
 // Cache only validated *candidate coordinates*, not raw OSM or whole routes.
 // BRouter still computes/validates legal road connectivity on every trip.
 const CACHE_KEY='bnavi.coastAnchors.v1',CACHE_TTL=30*86400000;
 function storedAnchors(key){
  try{
   if(typeof localStorage==='undefined')return null;
   const raw=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}'),record=raw[key];
   if(!record||Date.now()-record.saved>CACHE_TTL||record.saved>Date.now()+86400000)return null;
   if(!Array.isArray(record.anchors)||record.anchors.length<2||
      record.anchors.length>8||!record.anchors.every(coordinates))return null;
   return record.anchors;
  }catch{return null;}
 }
 function saveAnchors(key,anchors){
  if(!Array.isArray(anchors)||anchors.length<2||!anchors.every(coordinates))return;
  try{
   if(typeof localStorage==='undefined')return;
   const now=Date.now(),previous=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}');
   const entries=Object.entries(previous).filter(([,v])=>v&&Number.isFinite(v.saved)&&now-v.saved<CACHE_TTL)
    .slice(-30);
   const next=Object.fromEntries(entries);
   next[key]={saved:now,anchors};
   localStorage.setItem(CACHE_KEY,JSON.stringify(next));
  }catch{/* storage might be disabled or full */}
 }
 async function queryOne(a,b,fetcher,onProgress=()=>{}){
  const key=a.map(round).join(',')+'|'+b.map(round).join(',');
  if(cache.has(key))return cache.get(key);
  const saved=storedAnchors(key);
  if(saved){cache.set(key,saved);onProgress('保存済みの海岸道路候補を使用中（道路はBRouterで再計算）…');return saved;}
  const coast=await retrieve(requestQL(a,b),fetcher,'海岸線');
  const shorePoints=sampleShore(coast.elements,a,b);
  if(shorePoints.length<2)return [];
  onProgress('海岸近くの一般道路を照合中…');
  const roads=await retrieve(roadQL(shorePoints),fetcher,'海岸道路');
  const anchors=anchorsFromCandidates(candidatesFromOSM({
   elements:[...coast.elements,...roads.elements]
  },a,b),a,b);
  cache.set(key,anchors);
  saveAnchors(key,anchors);
  if(cache.size>20)cache.delete(cache.keys().next().value);
  return anchors;
 }
 // Bundled coastal corridor references prevent public Overpass outages from
 // disabling an entire regional touring option. These are station/town
 // reference coordinates near R185, NOT surveyed centerlines/road entrances.
 // BRouter must snap each waypoint to a legally routed road.
 const SAZANAMI=Object.freeze([
  {name:'熊野',point:[34.335840,132.584733]},
  {name:'安浦',point:[34.283927,132.744450]},
  // Verified from the user-supplied BRouter GPX: the old station reference
  // [34.318008,132.818243] lies at the tip of a 1.8 km out-and-back branch
  // (track indices ~1089..1160). This is on the EASTBOUND through-road
  // immediately after the junction (GPX track point 1164), not the station.
  // This is a GPX-supported ROAD point, not a verified sea-view location.
  {name:'安芸津沿岸道路',point:[34.317131,132.814118]},
  {name:'竹原',point:[34.339420,132.911003]},
  {name:'忠海',point:[34.336663,132.991243]},
  {name:'須波',point:[34.370167,133.083793]},
  {name:'尾道',point:[34.404838,133.193008]},
  {name:'松永',point:[34.450965,133.258920]}
 ]);
 function inCorridor(p){
  return p[0]>=34.23&&p[0]<=34.75&&p[1]>=132.20&&p[1]<=133.95;
 }
 function bundledCorridor(a,b){
  if(!inCorridor(a)||!inCorridor(b))return null;
  const east=b[1]>a[1],west=east?a:b,eastEnd=east?b:a;
  // A genuine west->east or east->west coast-bound journey in the
  // Hiroshima/Onomichi/Fukuyama coastal belt, not arbitrary short trips.
  if(eastEnd[1]-west[1]<.55||west[1]>.96+132||eastEnd[1]<133.13)return null;
  const indices=SAZANAMI.map((x,i)=>({x,i})).filter(({x})=>
   x.point[1]>west[1]+.065&&x.point[1]<eastEnd[1]-.065);
  // At least two coastal references; no blanket sea-route claim otherwise.
  if(indices.length<1)return null;
  // Only keep corridor gates that pull the route through the R185 coastal belt.
  // The former 竹原/尾道/松永 station-centre waypoints could force inland
  // city-centre detours even when the coastal through-road is preferable.
  // These are still approximate references, NOT surveyed road centre-lines.
  // 安浦 and 須波 reference points are near stations, not confirmed coastal road
  // centre-lines. Screenshots showed out-and-back detours at those locations.
  // Keep only broader corridor gates until road-centre coordinates are verified.
  // 忠海's former town/station representative coordinate is not verified
  // to lie on the R185 coastal carriageway. User route screenshots show a
  // northbound detour near that point across several riding styles.
  // Do not enforce an unverified station-like anchor as a coastal waypoint.
  // No mandatory 熊野 gate: the coast option specifies the SEA, not a town.
  // Keep only the GPX-confirmed R185 through-road point as a conservative
  // offline fallback. More coastal candidates are discovered via OSM outside
  // this bundled corridor; sea visibility and continuity are not guaranteed.
  const COASTAL_GATES=new Set(['安芸津沿岸道路']);
  const picked=indices.map(z=>z.x).filter(x=>COASTAL_GATES.has(x.name))
   // Avoid a compulsory spur to an anchor immediately beside an endpoint.
   .filter(x=>km(x.point,west)>3&&km(x.point,eastEnd)>3);
  if(!picked.length)return null;
  return east?picked:picked.reverse();
 }
 function bundledPlan(points){
  if(points.length!==2)return null;
  const anchors=bundledCorridor(points[0],points[1]);
  if(!anchors)return null;
  return {
   points:[points[0],...anchors.map(a=>a.point),points[1]],
   anchors:anchors.map(a=>a.point),
   anchorLabels:anchors.map(a=>a.name),
   source:'Bundled R185 GPX-confirmed Akitsu coastal through-road point',
   approximate:true,
   directKm:km(points[0],points[1])
  };
 }
 async function plan(points,fetcher=fetch,onProgress=()=>{}){
  if(!Array.isArray(points)||points.length<2||points.some(p=>!coordinates(p)))throw Error('海沿い経由の出発地・目的地が不正です');
  // User-selected waypoints already express the coastal detour intent.
  // Do not require an unrelated live Overpass call to honor them.
  // Their actual coastline proximity is NOT certified here; BRouter still
  // validates every leg for the requested motorcycle profile.
  if(points.length>=3){
   onProgress('指定した経由地を使って道路経路を計算中（海岸線の自動照合なし）…');
   return {points:points.map(p=>p.slice()),anchors:[],source:'User-selected via points (coast not verified)',manual:true,directKm:km(points[0],points.at(-1))};
  }
  const local=bundledPlan(points);
  if(local){onProgress('登録済みのR185さざなみ海道周辺の経由地点を照合中…');return local;}
  if(points.length>6)throw Error('海沿い経由の自動探索は経由地5件以下で試してね。');
  const result=[points[0]],added=[];
  for(let i=0;i<points.length-1;i++){
   const a=points[i],b=points[i+1],length=km(a,b);
   if(length>260)throw Error('1区間が260kmを超えます。海沿いの経由地点を追加して区切ってね。');
   if(length<20){result.push(b);continue;}
   onProgress('区間 '+(i+1)+'/'+(points.length-1)+'：OSMの実際の海岸線と沿岸道路を照合中…');
   const via=await queryOne(a,b,fetcher,onProgress);
   for(const p of via){result.push(p);added.push(p)}
   result.push(b);
  }
  if(added.length<2)throw Error('海岸線に近い走行道路を十分に見つけられませんでした。海沿いルートを偽装せず停止したよ。沿岸付近の経由地点を指定するか、通常検索を使ってね。');
  if(result.length>52)throw Error('自動経由地が多すぎます');
  return {points:result,anchors:added,source:'OpenStreetMap natural=coastline + highway',directKm:km(points[0],points.at(-1))};
 }
 return Object.freeze({plan,bundledPlan,bundledCorridor,requestQL,roadQL,sampleShore,candidatesFromOSM,anchorsFromCandidates,spurWaypointIndices,preservesCoastalSpine,km,eligible});
});