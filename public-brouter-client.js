/* B_Navi older-PWA-compatible public BRouter client. Trial-only.
 * Uses BRouter's /profile upload and GeoJSON timode=3 voicehints, exactly the
 * routing interface used by Penta2026/BikeNavigator in October 2026.
 * Service availability/limits and legal motorcycle access are NOT guaranteed.
 * Local/private Java B_Navi special Shimanami/Kanmon API is independent.
 */
(function(root){
'use strict';
const SERVER='https://brouter.de/brouter';
const IDS=new Map();
const PENDING_UPLOADS=new Map();
// A shared public router is not an unlimited per-app API. Space live requests
// across both POST /profile and GET /brouter; injected test fetches are unpaced.
const LIVE_REQUEST_SPACING_MS=2500;
function createPacer(spacingMs=LIVE_REQUEST_SPACING_MS,clock=()=>Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 let lastStart=null,chain=Promise.resolve();
 return task=>{
  const run=chain.then(async()=>{
   const wait=lastStart===null?0:Math.max(0,lastStart+spacingMs-clock());
   if(wait>0)await sleep(wait);
   lastStart=clock();
   return task();
  });
  chain=run.then(()=>{},()=>{});
  return run;
 };
}
// Separate public service scheduling from routing policy. Do not submit a
// second request before the response to the first has been fully consumed.
// Fail fast during backoff; never queue an automatic retry during congestion.
function createPublicCoordinator({clock=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),spacing=2500}={}){
 let chain=Promise.resolve(),lastEnd=null,blockedUntil=0,blockReason='';
 const blocked=()=>{
  const remaining=Math.ceil((blockedUntil-clock())/1000);
  if(remaining>0){
   const e=Error('公開BRouterの追加通信を一時停止中（'+blockReason+'、あと約'+remaining+'秒）。計算済みの経路は保持します。時間を空けて再検索してね。');
   e.code='BROUTER_BACKOFF';throw e;
  }
 };
 const pause=(ms,reason)=>{blockedUntil=Math.max(blockedUntil,clock()+ms);blockReason=reason;};
 const run=task=>{
  const work=chain.then(async()=>{
   blocked();
   const delay=lastEnd===null?0:Math.max(0,lastEnd+spacing-clock());
   if(delay)await sleep(delay);
   blocked();
   try{
    const response=await task();
    // The caller needs text/json only. Read the complete response within the
    // queue, including error text, so overlapping downloads cannot occur.
    const body=await response.text();
    if(!response.ok){
     if(isWatchdogAbort(body))pause(20000,'watchdog');
     else if([403,429,502,503].includes(response.status)){
      const raw=response.headers?.get('retry-after'),n=Number(raw);
      const until=raw&&!Number.isFinite(n)?Date.parse(raw)-clock():raw?n*1000:0;
      pause(Math.max(60000,Number.isFinite(until)?until:0),'HTTP '+response.status);
     }
    }
    return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
   }catch(e){if(e.code!=='BROUTER_BACKOFF')pause(20000,'通信エラー');throw e}
   finally{lastEnd=clock();}
  });
  chain=work.then(()=>{},()=>{});return work;
 };
 return {run,blocked};
}
const publicCoordinator=createPublicCoordinator();
function publicFetch(netFetch,url,options){
 return netFetch===fetch?publicCoordinator.run(()=>netFetch(url,options)):netFetch(url,options);
}
const ROUTE_RESULTS=new Map(); // successful exact road legs, for this open PWA session
const MAX_ROUTE_RESULTS=60;
function routeResultKey(profile,points,nogos=[]){return profile+'|'+points.map(p=>p[0].toFixed(6)+','+p[1].toFixed(6)).join('|')+(nogos.length?'|nogos:'+nogos.map(n=>n.point[0].toFixed(6)+','+n.point[1].toFixed(6)+','+n.radius).join('|'):'');}
function rememberRoute(key,result){
 ROUTE_RESULTS.delete(key);ROUTE_RESULTS.set(key,result);
 if(ROUTE_RESULTS.size>MAX_ROUTE_RESULTS)ROUTE_RESULTS.delete(ROUTE_RESULTS.keys().next().value);
}
function isWatchdogAbort(body){
 return /thread[\s-]+priority[\s-]+watchdog/i.test(String(body||''));
}
function errorFromResponse(response,body,stage){
 const status=Number(response.status)||0,detail=String(body||'').trim();
 if(isWatchdogAbort(detail)){
  const error=Error('公開BRouter側が経路計算を中断しました（HTTP '+status+'・watchdog）。指定地点の接続不良とは限りません。連続検索は避け、時間を空けて同じ条件で再検索してください。');
  error.code='BROUTER_WATCHDOG';return error;
 }
 if(status===403&&/please[, ]*retry later|try again later|rate|limit/i.test(detail))
  return Error('公開BRouterが要求を一時的に受け付けませんでした（HTTP 403）。しまなみの計算を停止しました。しばらく間隔を空けて再検索してね。外部サービスの制限状況は確認できません。');
 if(status===403)return Error('公開BRouterが要求を拒否しました（HTTP 403）。'+stage+'を完了できません。接続制限などの可能性があります。');
 if(status===429)return Error('公開BRouterへの問い合わせが多すぎます（HTTP 429）。しばらく間隔を空けて再検索してね。');
 if(status===503||status===502)return Error('公開BRouterが一時的に応答できません（HTTP '+status+'）。時間を空けて再検索してね。');
 return Error('公開BRouterの'+stage+'に失敗しました（HTTP '+status+'）。'+detail.slice(0,120));
}

const profileNames=[['bn_50_beginner','bn_50_general','bn_50_explore'],['bn_125_beginner','bn_125_general','bn_125_explore'],['bn_big_beginner','bn_big_general','bn_big_explore','bn_big_fasttravel_priority']];
const commands={1:'straight',2:'left',3:'slight left',4:'sharp left',5:'right',6:'slight right',7:'sharp right',8:'keep left',9:'keep right',10:'u-turn',11:'u-turn',13:'roundabout',14:'roundabout',17:'exit left',18:'exit right',100:'destination'};
function xml(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')}
function profileName(vehicle,mode){const v=Number(vehicle),m=Number(mode);if(!Number.isInteger(v)||!Number.isInteger(m)||!profileNames[v]?.[m])throw Error('車種と走り方の指定が不正です');return profileNames[v][m]}
function digProfileName(vehicle,style){const v=Number(vehicle);if(!Number.isInteger(v)||!['50','125','big'][v]||!['smart','adventure','luxury'].includes(style))throw Error('ディグの車種・スタイルが不正です');return 'bn_'+['50','125','big'][v]+'_dig_'+style}
function validPoint(point){return Array.isArray(point)&&point.length>=2&&point.every((v,i)=>i<2?Number.isFinite(v):true)&&point[0]>=-90&&point[0]<=90&&point[1]>=-180&&point[1]<=180}
function trackFromGeoJSON(data){const f=(data?.type==='FeatureCollection'?data.features:[data]).find(f=>f?.geometry?.type==='LineString'&&Array.isArray(f.geometry.coordinates)&&f.geometry.coordinates.length>=2);
 if(!f)throw Error('公開BRouterから有効な経路が返っていません');
 const coords=f.geometry.coordinates;if(coords.length>100000)throw Error('経路が大きすぎます');
 const pts=coords.map(p=>[Number(p[1]),Number(p[0])]);if(pts.some(p=>!validPoint(p)))throw Error('BRouter経路座標が不正です');
 const hints=Array.isArray(f.properties?.voicehints)?f.properties.voicehints:[];
 const cues=[];for(const h of hints){if(!Array.isArray(h)||h.length<2)continue;
   const index=Number(h[0]),command=commands[Number(h[1])];
   if(!Number.isInteger(index)||index<0||index>=pts.length||!command)continue;
   cues.push({offset:index,desc:command,point:pts[index],roundaboutExit:Number(h[2])||0});
 }
 return {points:pts,cues,hintCount:hints.length,meters:Number(f.properties?.['track-length']??f.properties?.trackLength)||null};
}
function gpxFromTrack(track,profile){
 const points=track.points.map(p=>`<trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('');
 const cues=track.cues.map(c=>`<rtept lat="${c.point[0]}" lon="${c.point[1]}"><desc>${xml(c.desc)}</desc><extensions><offset>${c.offset}</offset>${c.roundaboutExit?`<roundaboutExit>${c.roundaboutExit}</roundaboutExit>`:''}</extensions></rtept>`).join('');
 return `<?xml version="1.0" encoding="utf-8"?><gpx version="1.1" creator="B_Navi public BRouter trial" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>${xml('Published BRouter trial: '+profile)}</desc></metadata><trk><name>B_Navi route</name><trkseg>${points}</trkseg></trk><rte>${cues}</rte></gpx>`;
}
const tuner=root.BNaviRouteTuning||(typeof require!=='undefined'?require('./route-tuning.js'):null);
// Preserve all way/node expressions. Only change the global search heuristic.
// Conservative wide-area opposite-island detection, not a land polygon.
function kanmon125Potential(points){
 if(!Array.isArray(points)||points.length!==2||!points.every(validPoint))return false;
 const honshu=p=>p[0]>=34.05&&p[0]<=37.5&&p[1]>=130.85&&p[1]<=137.5;
 const kyushu=p=>p[0]>=30.9&&p[0]<=33.90&&p[1]>=129.5&&p[1]<=131.9;
 const moji=p=>p[0]>33.90&&p[0]<=33.950&&p[1]>=130.94&&p[1]<=131.08;
 return (honshu(points[0])&&(kyushu(points[1])||moji(points[1])))||
        (honshu(points[1])&&(kyushu(points[0])||moji(points[0])));
}
// A temporary candidate profile, NEVER adopted without the full route audit.
// Keep toll evaluation in the BRF and leave every other legal gate intact.
// Only a trunk-road toll candidate can pass; other toll roads stay blocked.
function kanmon125Profile(base){
 const gate='    switch toll=yes 10000';
 if(base.split(gate).length!==2||!base.includes('    switch motorroad=yes 10000')||
    !(base.includes('    switch highway=motorway|motorway_link 10000')||
    (base.includes('    switch highway=motorway 10000')&&base.includes('    switch highway=motorway_link 10000'))))throw Error('関門専用候補の通行条件を確認できません');
 return base.replace(gate,'    switch and toll=yes not highway=trunk 10000');
}
// Recorded road centreline checkpoints from actual BRouter research 2026-12-16.
// These are validation gates, NEVER waypoints and NEVER inserted into GPX.
const KANMON_GATES=[[33.975192,130.947495],[33.9705,130.950425],
 [33.967231,130.952826],[33.959324,130.965791],[33.951447,130.969047]];
function auditKanmon125(data,track,points){
 const fail=()=>{throw Error('関門トンネル車道と有料・通行禁止道路の照合に失敗したため、候補経路を採用しません');};
 const portalPair=points.length===2&&((geoMeters(points[0],KANMON_GATES[0])<10&&geoMeters(points[1],KANMON_GATES.at(-1))<10)||(geoMeters(points[1],KANMON_GATES[0])<10&&geoMeters(points[0],KANMON_GATES.at(-1))<10));
 if((!kanmon125Potential(points)&&!portalPair)||!track||!Array.isArray(track.points)||!track.meters)fail();
 const pts=track.points,forward=portalPair?geoMeters(points[0],KANMON_GATES[0])<10:points[0][0]>=34.05;
 const gates=forward?KANMON_GATES:[...KANMON_GATES].reverse();
 let cursor=0;
 for(const gate of gates){
  while(cursor<pts.length&&geoMeters(pts[cursor],gate)>65)cursor++;
  if(cursor===pts.length)fail();
 }
 // Count distinct visits to the tunnel midpoint. Reject returns/repeated crossings.
 let visits=0,inside=false;
 for(const p of pts){
  const near=geoMeters(p,KANMON_GATES[2])<=100;
  if(near&&!inside)visits++;
  inside=near;
 }
 if(visits!==1)fail();
 const f=data?.features?.find(x=>x?.geometry?.type==='LineString');
 const rows=f?.properties?.messages,header=rows?.[0];
 if(!Array.isArray(rows)||rows.length<2||!Array.isArray(header))fail();
 const ix=['Longitude','Latitude','Distance','WayTags','NodeTags'].map(k=>header.indexOf(k));
 if(ix.some(i=>i<0))fail();
 const [lon,lat,dist,tags,nodeTags]=ix;
 const corridor=p=>p[0]>=33.949&&p[0]<=33.980&&p[1]>=130.944&&p[1]<=130.972;
 const forbidden=/(?:^|\s)(?:highway=motorway(?:_link)?|motorroad=yes|motorcycle=no|motorcycle=private|access=no|access=private|motor_vehicle=no|motor_vehicle=private|vehicle=no|vehicle=private|route=ferry|highway=footway|highway=pedestrian|highway=steps)(?:\s|$)/;
 let previous=pts[0],sum=0,tunnelRows=0,tollRows=0;
 // BRouter messages describe the road ending at each row's coordinate.
 for(const row of rows.slice(1)){
  if(!Array.isArray(row)||typeof row[tags]!=='string'||typeof row[nodeTags]!=='string')fail();
  const p=[Number(row[lat])/1e6,Number(row[lon])/1e6],d=Number(row[dist]),way=row[tags];
  if(!validPoint(p)||!Number.isFinite(d)||d<0||!/(?:^|\s)highway=\S+/.test(way)||forbidden.test(way)||forbidden.test(row[nodeTags]))fail();
  sum+=d;
  const trunk=/(?:^|\s)highway=trunk(?:\s|$)/.test(way);
  if(/(?:^|\s)toll=yes(?:\s|$)/.test(way)){
   tollRows++;
   if(!trunk||!corridor(previous)||!corridor(p)||d>4000)fail();
  }
  if(trunk&&d>=3000&&d<=3900&&
   geoMeters(previous,gates[0])<=100&&geoMeters(p,gates.at(-1))<=100)tunnelRows++;
  previous=p;
 }
 // Fail closed if road-message coverage or the real 3.4km trunk tunnel is missing.
 if(Math.abs(sum-track.meters)>Math.max(150,track.meters*.015)||geoMeters(previous,pts.at(-1))>100||tunnelRows!==1)fail();
 return {rows:rows.length-1,tollRows,tunnelRows};
}
// Portal POIs, not riding waypoints inside the building.
// MapFan SC5Y4/J/ZE and SCAQC/J/2Z56QW; tourism authority confirms
// separate elevators and the 780m pedestrian tunnel. Reference line only.
const KANMON_PUSH_PORTALS=[[33.9653136,130.9560572],[33.9611968,130.9628709]];
function auditPushRoad(raw,track){
 const f=raw?.features?.find(x=>x?.geometry?.type==='LineString'),rows=f?.properties?.messages,h=rows?.[0];
 const fail=()=>{throw Error('関門人道への道路区間の通行条件を確認できません');};
 if(!Array.isArray(h)||rows.length<2||!track.meters)fail();
 const wi=h.indexOf('WayTags'),ni=h.indexOf('NodeTags'),di=h.indexOf('Distance');
 if([wi,ni,di].some(i=>i<0))fail();
 const bad=/(?:^|\s)(?:highway=motorway(?:_link)?|motorroad=yes|toll=yes|motorcycle=no|motorcycle=private|moped=no|mofa=no|access=no|access=private|vehicle=no|vehicle=private|motor_vehicle=no|motor_vehicle=private|route=ferry|highway=footway|highway=pedestrian|highway=steps)(?:\s|$)/;
 let sum=0;
 for(const row of rows.slice(1)){
  if(!Array.isArray(row)||typeof row[wi]!=='string'||typeof row[ni]!=='string'||!Number.isFinite(Number(row[di]))||Number(row[di])<0||bad.test(row[wi])||bad.test(row[ni]))fail();
  sum+=Number(row[di]);
 }
 if(Math.abs(sum-track.meters)>Math.max(150,track.meters*.015))fail();
 // No actual road leg may pass the vehicle tunnel midpoint.
 if(track.points.some(p=>geoMeters(p,KANMON_GATES[2])<=100))fail();
}
// Conservative road-only audit for regional approaches. Never grants access.
// A fasttravel side leg may use motorways, but must not cross the strait
// a second time. Exclude both fixed crossing corridors during search and
// independently check all actual line segments and road-message locations.
function fastRoadNoGos(){
 const bridge=Object.values(KANMON_HIGHWAY_LINES).map(line=>line[0].map((v,i)=>(v+line.at(-1)[i])/2));
 return [KANMON_GATES[2],...bridge].map(point=>({point:point.slice(),radius:200}));
}
function fastRoadCrosses(points){
 const near=(a,b,g)=>{
  const scale=111195*Math.cos(g.point[0]*Math.PI/180),xy=p=>[(p[1]-g.point[1])*scale,(p[0]-g.point[0])*111195];
  const [x,y]=xy(a),[u,v]=xy(b),dx=u-x,dy=v-y,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,-(x*dx+y*dy)/len)):0;
  return Math.hypot(x+t*dx,y+t*dy)<=g.radius;
 };
 const hits=g=>points.some((b,i)=>near(points[Math.max(0,i-1)],b,g));
 if(fastRoadNoGos().some(hits))return true;
 // Also reject evidence visiting IC approach areas on both sides, even
 // if a sparse response jumps across the middle of the strait.
 const ic=icModule(),a=ic.reference('honshu-to-kyushu'),b=ic.reference('kyushu-to-honshu');
 return [a.entry,b.exit].some(point=>hits({point,radius:100}))&&[a.exit,b.entry].some(point=>hits({point,radius:100}));
}
function fastRoadAllowed(points,role){
 if(!['approach','departure'].includes(role)||!Array.isArray(points)||points.length!==2)return false;
 const ic=icModule();if(!ic)return false;
 return ['honshu-to-kyushu','kyushu-to-honshu'].some(d=>{
  const ref=ic.reference(d),index=role==='approach'?1:0,gate=role==='approach'?ref.entry:ref.exit;
  return JSON.stringify(points[index])===JSON.stringify(gate)&&geoMeters(points[1-index],gate)>1&&!fastRoadCrosses([points[1-index],points[1-index]]);
 });
}
function auditRegionalRoad(raw,track,vehicle,fastRoad=false){
 if(![0,1,2].includes(vehicle)||fastRoad&&vehicle!==2)throw Error('車種不正');
 const f=raw?.features?.find(x=>x?.geometry?.type==='LineString'),rows=f?.properties?.messages,h=rows?.[0];
 const fail=()=>{throw Error('広域接続道路の通行条件を確認できません');};
 if(!Array.isArray(h)||rows.length<2||!Number.isFinite(track?.meters)||track.meters<=0)fail();
 const ix=['Longitude','Latitude','WayTags','NodeTags','Distance'].map(k=>h.indexOf(k));
 if(ix.some(i=>i<0))fail();
 const [lo,la,wi,ni,di]=ix;
 const bad=/(?:^|\s)(?:motorcycle=no|motorcycle=private|access=no|access=private|vehicle=no|vehicle=private|motor_vehicle=no|motor_vehicle=private|route=ferry|highway=footway|highway=pedestrian|highway=steps|highway=cycleway|highway=path)(?:\s|$)/;
 const small=/(?:^|\s)(?:motorroad=yes|highway=motorway(?:_link)?|toll=yes)(?:\s|$)/;
 const moped=/(?:^|\s)(?:moped=no|moped=private|mofa=no|mofa=private)(?:\s|$)/;
 const fastForbidden=/(?:^|\s)(?:highway=bridleway|highway=construction|highway=proposed|highway=abandoned|highway=track|barrier=bollard|barrier=cycle_barrier|barrier=stile|barrier=block|barrier=kissing_gate)(?:\s|$)/;
 let sum=0,last=null;
 const messagePoints=[];
 for(const row of rows.slice(1)){
  if(!Array.isArray(row)||typeof row[wi]!=='string'||typeof row[ni]!=='string'||!/(?:^|\s)highway=\S+/.test(row[wi]))fail();
  const tags=row[wi]+' '+row[ni],d=Number(row[di]);
  last=[Number(row[la])/1e6,Number(row[lo])/1e6];
  if(!validPoint(last)||!Number.isFinite(d)||d<0||bad.test(tags)||(!fastRoad&&small.test(tags))||fastRoad&&fastForbidden.test(tags)||vehicle===0&&moped.test(tags))fail();
  messagePoints.push(last);sum+=d;
 }
 if(!last||Math.abs(sum-track.meters)>Math.max(150,track.meters*.015)||geoMeters(last,track.points.at(-1))>100)fail();
 if(track.points.some(p=>geoMeters(p,KANMON_GATES[2])<=100))fail();
 if(fastRoad&&(fastRoadCrosses(track.points)||fastRoadCrosses([track.points[0],...messagePoints])))fail();
 return {rows:rows.length-1,vehicle,roadOnly:true,...(fastRoad?{fastRoad:true}:{})};
}
async function queryKanmonPush(points,netFetch=fetch,onProgress=null,custom=null,isCurrent=()=>true){
 if(!kanmon125Potential(points))throw Error('関門人道の本州・九州接続条件を確認できません');
 const forward=points[0][0]>=34.05,portals=forward?KANMON_PUSH_PORTALS:[...KANMON_PUSH_PORTALS].reverse();
 const pairs=[[points[0],portals[0]],[portals[1],points[1]]],legs=[];
 for(let i=0;i<2;i++){
  if(!isCurrent())throw Error('経路計算を中止しました');
  const r=await query(pairs[i],0,1,netFetch,onProgress,custom,{kanmonPushLeg:true});
  if(!isCurrent())throw Error('経路計算を中止しました');
  const end=i===0?r.track.points.at(-1):r.track.points[0];
  if(geoMeters(end,portals[i])>120)throw Error('人道入口と走行道路が離れています。安全な接続を確認できません');
  legs.push(r);
 }
 const walk=[legs[0].track.points.at(-1),...portals,legs[1].track.points[0]];
 return {legs,walk,portals};
}
function longGeneralProfile(base){
 if(!base.includes('---context:global')||!base.includes('---context:way')||
    !base.includes('---context:node')||/\bassign\s+pass[12]coefficient\b/.test(base))
  throw Error('長距離一般道プロファイルの探索設定を安全に変更できません');
 return base.replace('---context:global','---context:global\n# Long-distance search: approximate first pass; no full refinement.\nassign pass1coefficient = 2.5\nassign pass2coefficient = -1');
}
// Phase 3: verified bridge carriageway references from user-supplied OSM
// export (2026-12-16T23:50:16Z, ODbL). Internal motorway endpoints are
// for isolated diagnostics only; never an IC or a navigation start/goal.
const KANMON_HIGHWAY_LINES=Object.freeze({
 'honshu-to-kyushu':[[33.964882,130.9527913],[33.9643978,130.9537045],[33.9642827,130.9539166],[33.9592252,130.9636026],[33.959191,130.9636682],[33.9587507,130.9645319],[33.9585552,130.9649631],[33.9584821,130.9651353]],
 'kyushu-to-honshu':[[33.9573763,130.9667869],[33.9574153,130.9667082],[33.9579117,130.9657586],[33.9586723,130.9643931],[33.9591047,130.9635876],[33.9591306,130.963538],[33.9641845,130.9538415],[33.9647817,130.9527184]]
});
function kanmonHighwayProfile(base){
 // Fixed, separate diagnostic derivative of bn_big_general; no original
 // BRF is changed. Access, motorcycle, one-way and node rules stay intact.
 const gates=['    switch toll=yes 10000','    switch motorroad=yes 10000','    switch highway=motorway|motorway_link 10000'];
 if(gates.some(g=>base.split(g).length!==2)||!base.includes('assign costfactor\n'))throw Error('関門橋専用BRFの形式不一致');
 return base.replace(gates[0],'    switch not highway=motorway 10000').replace(gates[1],'').replace(gates[2],'    switch highway=motorway 1.0');
}
function highwayReference(direction){
 if(!Object.hasOwn(KANMON_HIGHWAY_LINES,direction))throw Error('関門橋の方向不正');
 return KANMON_HIGHWAY_LINES[direction].map(p=>p.slice());
}
function auditKanmonHighway(raw,track,direction){
 const line=highwayReference(direction),fail=()=>{throw Error('関門橋の方向別高速本線の照合に失敗しました')};
 if(!Array.isArray(track?.points)||track.points.length<2||!track.points.every(validPoint)||!Number.isFinite(track.meters)||track.meters<=0)fail();
 const origin=line[0],scaleX=111195*Math.cos(origin[0]*Math.PI/180),xy=p=>[(p[1]-origin[1])*scaleX,(p[0]-origin[0])*111195];
 const ref=line.map(xy),total=ref.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-ref[i][0],p[1]-ref[i][1]),0);
 function project(p){
  const q=xy(p);let best={d:Infinity,s:0},offset=0;
  for(let i=1;i<ref.length;i++){const a=ref[i-1],b=ref[i],x=b[0]-a[0],y=b[1]-a[1],len=Math.hypot(x,y),t=Math.max(0,Math.min(1,((q[0]-a[0])*x+(q[1]-a[1])*y)/(len*len)));const d=Math.hypot(q[0]-a[0]-t*x,q[1]-a[1]-t*y);if(d<best.d)best={d,s:offset+t*len};offset+=len;}
  return best;
 }
 const pts=track.points;
 if(geoMeters(pts[0],line[0])>8||geoMeters(pts.at(-1),line.at(-1))>8||Math.abs(track.meters-total)>Math.max(35,total*.035))fail();
 let last=0;
 for(let i=1;i<pts.length;i++){
  const a=pts[i-1],b=pts[i],n=Math.max(1,Math.ceil(geoMeters(a,b)/20));if(n>200)fail();
  for(let j=0;j<=n;j++){const q=project([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);if(q.d>8||q.s<last-2)fail();last=Math.max(last,q.s);}
 }
 if(last<total-8)fail();
 const rows=raw?.features?.find(f=>f?.geometry?.type==='LineString')?.properties?.messages,h=rows?.[0];
 if(!Array.isArray(h)||rows.length<2)fail();
 const ix=['Longitude','Latitude','Distance','WayTags','NodeTags'].map(k=>h.indexOf(k));if(ix.some(i=>i<0))fail();
 const [lo,la,di,wi,ni]=ix,bad=/(?:^|\s)(?:motorcycle=no|motorcycle=private|access=no|access=private|vehicle=no|vehicle=private|motor_vehicle=no|motor_vehicle=private|route=ferry)(?:\s|$)/;
 let sum=0,progress=0,tail=null;
 for(const r of rows.slice(1)){
  if(!Array.isArray(r)||typeof r[wi]!=='string'||typeof r[ni]!=='string'||!/(?:^|\s)highway=motorway(?:\s|$)/.test(r[wi])||bad.test(r[wi]+' '+r[ni]))fail();
  const p=[Number(r[la])/1e6,Number(r[lo])/1e6],d=Number(r[di]);if(!validPoint(p)||!Number.isFinite(d)||d<0)fail();
  const q=project(p);if(q.d>8||q.s<progress-2||Math.abs(d-(q.s-progress))>Math.max(20,d*.04))fail();
  progress=Math.max(progress,q.s);sum+=d;tail=p;
 }
 if(!tail||geoMeters(tail,pts.at(-1))>8||Math.abs(sum-track.meters)>Math.max(30,track.meters*.03))fail();
 return {direction,bridgeWay:direction==='honshu-to-kyushu'?139531689:569000669,rows:rows.length-1,referenceMeters:total,navigable:false};
}
async function queryKanmonHighwayPreview(direction,netFetch=fetch,onProgress=null){
 const line=highwayReference(direction);
 const r=await query([line[0],line.at(-1)],2,1,netFetch,onProgress,null,{regionalHighway:direction});
 // Deliberately return no GPX or cues: motorway-only endpoints are not
 // suitable for actual navigation until IC and general-road joins pass.
 return {direction,points:r.track.points,meters:r.track.meters,audit:r.kanmonHighwayAudit,baseProfile:r.baseProfile,evidence:r.regionalEvidence,navigable:false,referenceOnly:true};
}
// KinematicModel uses a different access/cost expression from ordinary BRFs.
// Preserve its original speed model, heuristic and all tuned soft preferences.
// For this non-navigable regional candidate, impose the same hard road gates
// that the independent road/tunnel audits expect. No generic car fallback.
function regionalFasttravelProfile(base,tunnel=false,fastRoad=false){
 if(typeof base!=='string'||typeof tunnel!=='boolean'||typeof fastRoad!=='boolean'||tunnel&&fastRoad||!base.includes('---model:btools.router.KinematicModel')||
    !base.includes('assign fasttravel_road_penalty =')||!base.includes('assign pass1coefficient    = 1.3')||
    !base.includes('assign avoid_toll          = false')||!base.includes('assign avoid_motorways     = false')||
    /\bassign\s+considerTurnRestrictions\b/.test(base))throw Error('高速優先専用BRFの形式不一致');
 const way='assign costfactor =\n  if ( equal maxspeed 0 ) then 10000';
 const node='assign initialcost =\n       switch and avoid_toll barrier=toll_booth 1000000';
 const global='assign pass1coefficient    = 1.3';
 for(const a of [way,node,global])if(base.split(a).length!==2)throw Error('高速優先専用BRFの変更位置不一致');
 const wayGates=['highway=motorway|motorway_link','motorroad=yes','access=no|private','vehicle=no|private','motor_vehicle=no|private','motorcycle=no|private','route=ferry','highway=footway|pedestrian|cycleway|steps|path|bridleway|construction|proposed|abandoned|track'];
 const toll=tunnel?'( and toll=yes not highway=trunk )':'toll=yes';
 const gates=fastRoad?wayGates.slice(2):[...wayGates,toll];
 const wayPrefix='assign costfactor =\n  if '+gates[0]+' then 10000\n'+gates.slice(1).map(g=>'  else if '+g+' then 10000\n').join('')+'  else if ( equal maxspeed 0 ) then 10000';
 const nodeGates=['access=no|private','vehicle=no|private','motor_vehicle=no|private','motorcycle=no|private','barrier=bollard|cycle_barrier|stile|block|kissing_gate'];
 if(!tunnel&&!fastRoad)nodeGates.push('barrier=toll_booth');
 const nodePrefix='assign initialcost =\n'+nodeGates.map(g=>'       switch '+g+' 1000000\n').join('')+'       switch and avoid_toll barrier=toll_booth 1000000';
 // A long-distance high-speed side leg uses the already established
 // approximate first-pass policy. Keep every user cost and hard gate.
 if(fastRoad&&/\bassign\s+pass2coefficient\b/.test(base))throw Error('高速優先BRFの探索設定不一致');
 const search=fastRoad?'assign pass1coefficient    = 2.5\nassign pass2coefficient = -1':global;
 return base.replace(global,search+'\nassign considerTurnRestrictions = true').replace(way,wayPrefix).replace(node,nodePrefix);
}
function regionalConnectionProfile(base,tunnel=false,fastRoad=false){
 if(base.includes('---model:btools.router.KinematicModel'))return regionalFasttravelProfile(base,tunnel,fastRoad);
 return longGeneralProfile(tunnel?kanmon125Profile(base):base);
}
function icModule(){return root.BNaviRegionalIC||(typeof require==='function'?require('./regional-ic.js'):null)}
// Only ordinary general BRFs; preserve every hard gate and node cost.
function stableBasicProfile(base){
 const marker='    max 1.01\n    add\n',end='    contextual_ride_bias';
 if(base.split(marker).length!==2||base.split(end).length!==2)throw Error('基本道路BRF形式不一致');
 const i=base.indexOf(marker)+marker.length,j=base.indexOf(end,i);
 if(j<i)throw Error('基本道路BRF評価範囲不一致');
 const weights={trunk:1.05,primary:1.10,secondary:1.15,tertiary:1.20},seen=new Set();
 const middle=base.slice(i,j).replace(/^(\s*switch highway=(trunk|primary|secondary|tertiary)\|\2_link )([\d.]+)$/gm,(line,prefix,key,value)=>{
  if(seen.has(key)||Number(value)<1||Number(value)>=10000)throw Error('基本道路BRF評価値不一致');
  seen.add(key);return prefix+weights[key].toFixed(3);
 });
 if(seen.size!==4)throw Error('基本道路BRF幹線評価不足');
 return base.slice(0,i)+middle+base.slice(j);
}
async function upload(name,cacheKey,netFetch=fetch,custom=null,vehicle=1,mode=1,longGeneral=false,kanmon125=false,regionalHighway=false,regionalIC=false,stableBaseRoad=false,fastRoad=false){
 const fixedIC=regionalIC&&name==='bn_big_fasttravel_priority';
 const fixedDigTunnel=kanmon125&&/^bn_(125|big)_dig_(smart|adventure|luxury)$/.test(name);
 // The audited IC connector is a fixed corridor, not a free fasttravel search.
 // Use the previously live-verified motorcycle general-derived IC profile only here.
 const sourceName=fixedIC?'bn_big_general':fixedDigTunnel?profileName(vehicle,1):name;
 const url=new URL('./profiles/'+sourceName+'.brf',location.href);
 const p=await netFetch(url,{cache:'no-store'});if(!p.ok)throw Error('走行プロファイルを取得できません HTTP '+p.status);
 const baseline=await p.text();if(!baseline.includes('---context:way')||!baseline.includes('---context:node'))throw Error('プロファイルが不正です');
 const digStyle=name.match(/_dig_(smart|adventure|luxury)$/)?.[1];
 let brf=fixedIC||fixedDigTunnel?baseline:digStyle&&custom?tuner.tuneDigPreferences(baseline,custom.preferences,vehicle,digStyle):custom&&tuner?!tuner.isDefault(custom,vehicle)?tuner.tuneProfile(baseline,custom,vehicle,mode):baseline:baseline;
 if(stableBaseRoad){if(custom!=null||kanmon125||regionalIC||regionalHighway||name!==profileName(vehicle,1))throw Error('基本道路BRF条件不正');brf=stableBasicProfile(brf);}
 if(regionalIC)brf=icModule().profile(brf,regionalFasttravelProfile);
 if(regionalHighway)brf=kanmonHighwayProfile(brf);
 if(longGeneral&&name==='bn_big_fasttravel_priority')brf=regionalConnectionProfile(brf,kanmon125,fastRoad);
 else{if(kanmon125)brf=kanmon125Profile(brf);if(fixedDigTunnel){
  // Only the separately audited portal-to-portal Dig connection.
  // Keep all vehicle-specific access gates; never widen access to other roads.
  const marker='assign costfactor\n',cost=Number(vehicle)===1?'3.850':'2.050',trunk='switch highway=trunk|trunk_link '+cost;
  if(brf.split(marker).length!==2||brf.split(trunk).length!==2)throw Error('関門専用BRF形式不一致');
  brf=brf.replace(marker,marker+'    switch not highway=trunk 10000\n').replace(trunk,'switch highway=trunk|trunk_link 1.010');
 }if(longGeneral)brf=longGeneralProfile(brf);}
 let resp;
 try{
  resp=await publicFetch(netFetch,SERVER+'/profile',{method:'POST',headers:{'Content-Type':'text/plain'},body:brf,signal:AbortSignal.timeout(30000),credentials:'omit'});
 }catch(error){
  if(error?.code==='BROUTER_BACKOFF')throw error;
  throw Error('公開BRouterの走行プロファイル送信で通信エラー（'+(error?.name==='TimeoutError'?'30秒で時間切れ':String(error?.message||error))+')。海沿い経由地の問題とは限りません。');
 }
 const body=await resp.text();if(!resp.ok)throw errorFromResponse(resp,body,'走行プロファイル登録');
 let obj;try{obj=JSON.parse(body)}catch{obj=body}
 const options=[obj?.profileId,obj?.id,obj?.profile,obj?.name,obj?.profileName,typeof obj==='string'?obj:null];
 const id=options.find(v=>typeof v==='string'&&/^(custom_|shared_)[A-Za-z0-9_-]+$/.test(v))||body.match(/(?:custom_|shared_)[A-Za-z0-9_-]+/)?.[0];
 if(!id)throw Error('BRouterのカスタムプロファイルIDを取得できません');IDS.set(cacheKey,id);return id;
}
async function ensureProfile(name,cacheKey,netFetch,custom,vehicle,mode,longGeneral=false,kanmon125=false,regionalHighway=false,regionalIC=false,stableBaseRoad=false,fastRoad=false){
 if(IDS.has(cacheKey))return IDS.get(cacheKey);
 if(!PENDING_UPLOADS.has(cacheKey)){
  const task=upload(name,cacheKey,netFetch,custom,vehicle,mode,longGeneral,kanmon125,regionalHighway,regionalIC,stableBaseRoad,fastRoad).finally(()=>PENDING_UPLOADS.delete(cacheKey));
  PENDING_UPLOADS.set(cacheKey,task);
 }
 return PENDING_UPLOADS.get(cacheKey);
}
function validateNogos(options){
 const nogos=options?.nogos??[];
 if(!Array.isArray(nogos)||nogos.length>8)throw Error('回避エリアが多すぎるか不正です');
 return nogos.map(n=>{
  if(!n||!validPoint(n.point)||n.point.length!==2||!Number.isInteger(n.radius)||n.radius<40||n.radius>2000)throw Error('回避エリアの座標または半径が不正です');
  return {point:n.point,radius:n.radius};
 });
}
// Separate car-only fallback. No motorbike/custom route, avoidance or
// special bridge itinerary is silently replaced by this provider.
const CAR_SERVER='https://routing.openstreetmap.de/routed-car/route/v1/driving/';
const osrmPace=createPacer(2500);
function geoMeters(p,q){
 const r=Math.PI/180,a=Math.sin((p[0]-q[0])*r/2)**2+Math.cos(p[0]*r)*Math.cos(q[0]*r)*Math.sin((p[1]-q[1])*r/2)**2;
 return 12742000*Math.asin(Math.sqrt(Math.min(1,a)));
}
function osrmTrack(data,points,reviewArrival=false){
 const route=data?.routes?.[0],wps=data?.waypoints;
 if(data?.code!=='Ok'||!route||!Array.isArray(wps)||wps.length!==points.length||
    !Array.isArray(route.legs)||route.legs.length!==points.length-1||
    route.geometry?.type!=='LineString'||!Array.isArray(route.geometry.coordinates))
  throw Error('OSRMから有効な道路経路が返りません');
 const convert=p=>{
  if(!Array.isArray(p)||p.length<2||!validPoint([p[1],p[0]]))throw Error('OSRM座標が不正です');
  return [p[1],p[0]];
 };
 const pts=route.geometry.coordinates.map(convert);
 if(pts.length<2||pts.length>100000||!Number.isFinite(route.distance)||route.distance<=0)throw Error('OSRM経路サイズが不正です');
 // Check every requested stop in order, including its returned snapped point.
 let wi=0;
 for(let i=0;i<wps.length;i++){
  const snap=convert(wps[i].location);
  if(geoMeters(snap,points[i])>(i===wps.length-1&&reviewArrival?1500:300))
   throw Error('OSRMの道路側地点が指定地点から離れています');
  if(i===0||i===wps.length-1){
   if(geoMeters(snap,i===0?pts[0]:pts.at(-1))>5)throw Error('OSRMの経路端点が一致しません');
  }else{
   while(wi<pts.length&&geoMeters(pts[wi],snap)>5)wi++;
   if(wi===pts.length)throw Error('OSRMの中継地点順序を確認できません');
  }
 }
 const cues=[];let cursor=0;
 const mods={'left':'left','right':'right','slight left':'slight left','slight right':'slight right','sharp left':'sharp left','sharp right':'sharp right','uturn':'u-turn'};
 for(const leg of route.legs){
  if(!Array.isArray(leg.steps)||!leg.steps.length)throw Error('OSRMの案内区間がありません');
  for(const step of leg.steps){
   const m=step.maneuver;
   if(!m||typeof m.type!=='string')throw Error('OSRMの案内形式が不正です');
   const point=convert(m.location);
   while(cursor<pts.length&&geoMeters(pts[cursor],point)>3)cursor++;
   if(cursor===pts.length)throw Error('OSRM案内位置と道路経路が一致しません');
   let desc=null;
   if(['turn','end of road','fork','merge','on ramp','off ramp','continue','new name'].includes(m.type)){
    desc=mods[m.modifier]||null;
    if(m.type==='fork'&&['slight left','slight right'].includes(m.modifier))desc=m.modifier==='slight left'?'keep left':'keep right';
   }else if(m.type==='roundabout'||m.type==='rotary')desc='roundabout';
   else if(m.type==='arrive'&&cursor===pts.length-1)desc='destination';
   if(desc)cues.push({offset:cursor,desc,point:pts[cursor],roundaboutExit:desc==='roundabout'&&Number.isInteger(m.exit)?m.exit:0});
  }
 }
 const goalOffset=Math.round(geoMeters(pts.at(-1),points.at(-1)));
 return {track:{points:pts,cues,hintCount:cues.length,meters:route.distance},arrivalReview:reviewArrival&&goalOffset>300?{distanceMeters:goalOffset,roadPoint:pts.at(-1).slice(),requestedPoint:points.at(-1).slice()}:null};
}
async function queryCarFallback(points,netFetch=fetch,reviewArrival=false){
 if(points.length<2||points.length>25||points.some(p=>!validPoint(p)))throw Error('OSRM代替計算の地点数・座標が不正です');
 const url=new URL(CAR_SERVER+points.map(p=>p[1].toFixed(6)+','+p[0].toFixed(6)).join(';'));
 url.searchParams.set('overview','full');url.searchParams.set('geometries','geojson');url.searchParams.set('steps','true');url.searchParams.set('alternatives','false');url.searchParams.set('continue_straight','true');
 const request=()=>netFetch(url,{signal:AbortSignal.timeout(30000),credentials:'omit',cache:'no-store',referrerPolicy:'strict-origin-when-cross-origin'});
 const response=await (netFetch===fetch?osrmPace(request):request());
 if(!response.ok)throw Error('OSRM代替計算 HTTP '+response.status);
 const raw=await response.text();
 if(raw.length>16000000)throw Error('OSRM応答が大きすぎます');
 return osrmTrack(JSON.parse(raw),points,reviewArrival);
}
async function query(points,vehicle,mode,netFetch=fetch,onProgress=null,custom=null,requestOptions=null){
 const started=Date.now();const progress=(phase,message)=>{if(typeof onProgress==='function')onProgress({phase,message,elapsedMs:Date.now()-started})};
 if(!Array.isArray(points)||points.length<2||points.length>52||points.some(p=>!validPoint(p)))throw Error('経路地点が不正です');
 const regionalIC=requestOptions?.regionalIC??null;
 if(regionalIC!==null){const ref=icModule()?.reference(regionalIC);if(!ref||Number(vehicle)!==2||JSON.stringify(points)!==JSON.stringify([ref.entry,ref.mid,ref.exit])||requestOptions?.allowCarFallback||requestOptions?.regionalRoad||requestOptions?.regionalTunnel||requestOptions?.regionalPushLeg||requestOptions?.regionalHighway||requestOptions?.kanmonPushLeg||requestOptions?.allowLongGeneral||requestOptions?.allowLongDig||requestOptions?.reviewArrival)throw Error('関門IC専用条件が不正です');}
 const regionalHighway=requestOptions?.regionalHighway??null;
 if(regionalHighway!==null){
  const line=highwayReference(regionalHighway);
  if(Number(vehicle)!==2||Number(mode)!==1||custom!=null||points.length!==2||JSON.stringify(points)!==JSON.stringify([line[0],line.at(-1)])||Object.keys(requestOptions).some(k=>k!=='regionalHighway'))throw Error('関門橋試験専用条件が不正です');
 }
 const profile=requestOptions?.digStyle!==undefined?digProfileName(vehicle,requestOptions.digStyle):profileName(vehicle,mode);
 if(requestOptions?.digStyle!==undefined&&custom&&(!custom.preferences||Object.keys(custom).some(k=>k!=='preferences')))throw Error('ディグ追加オプション以外の調整は未対応です');
 const isCustomized=custom&&tuner&&!tuner.isDefault(custom,vehicle);
 if(custom&&!tuner)throw Error('ルート微調整モジュールがありません');
 // Default 126cc+ fasttravel uses the server's built-in car-fast profile.
 // Explicit additional preferences retain the existing custom model.
 const builtinCar=!regionalIC&&!requestOptions?.regionalTunnel&&!requestOptions?.regionalRoad&&Number(vehicle)===2&&Number(mode)===3&&requestOptions?.digStyle===undefined&&!isCustomized;
 // The standard UI always passes normalized preferences in ordinary modes.
 // isDefault intentionally treats that object as a customization because
 // standard preferences also compile the default signal cost. Keep that
 // compiled BRF, but recognize the absence of *additional* preferences.
 const normalized=custom&&tuner?tuner.normalize(custom,vehicle):null;
 const prefs=normalized?.preferences;
 const standardGeneralPrefs=Boolean(prefs&&prefs.view==='normal'&&prefs.ride==='normal'&&
  prefs.cruiseWidth==='standard'&&!prefs.backroad&&!prefs.coast&&!prefs.signalUltra&&
  !normalized.style&&!normalized.explore&&!normalized.width&&!normalized.scenic&&
  !normalized.allowMotorway&&!normalized.allowToll&&!normalized.biwakoBridgeToll);
 const ordinaryGeneral=requestOptions?.allowLongGeneral===true&&[1,2].includes(Number(vehicle))&&Number(mode)===1&&
  requestOptions?.digStyle===undefined&&(!isCustomized||standardGeneralPrefs)&&points.length===2&&
  !requestOptions?.nogos?.length&&(requestOptions?.alternativeIndex??0)===0;
 const regionalTunnel=requestOptions?.regionalTunnel===true;
 if(regionalTunnel&&(![1,2].includes(Number(vehicle))||points.length!==2||requestOptions?.allowCarFallback))throw Error('関門車道接続条件が不正です');
 const kanmon125=regionalTunnel||ordinaryGeneral&&kanmon125Potential(points);
 const regionalRoad=requestOptions?.regionalRoad===true;
 if(regionalRoad&&(![0,1,2].includes(Number(vehicle))||points.length!==2||requestOptions?.allowCarFallback))throw Error('広域道路接続条件が不正です');
 const fastRoad=requestOptions?.regionalFastRoad??null;
 if(fastRoad!==null&&(!regionalRoad||regionalTunnel||regionalIC||regionalHighway||Number(vehicle)!==2||Number(mode)!==3||requestOptions?.digStyle!==undefined||!fastRoadAllowed(points,fastRoad)))throw Error('関門高速優先道路の条件不正');
 const stableBaseRoad=requestOptions?.stableBaseRoad===true;
 if(stableBaseRoad&&(!regionalRoad||regionalTunnel||regionalIC||regionalHighway||custom!=null||Number(mode)!==1||requestOptions?.digStyle!==undefined||(requestOptions?.alternativeIndex??0)!==0))throw Error('基本道路軽量計算条件不正');
 const regionalPush=requestOptions?.regionalPushLeg===true;
 if(regionalPush&&(Number(vehicle)!==0||points.length!==2||requestOptions?.allowCarFallback))throw Error('人道接続条件が不正です');
 const pushLeg=regionalPush|| (requestOptions?.kanmonPushLeg===true&&Number(vehicle)===0&&Number(mode)===1&&
  requestOptions?.digStyle===undefined&&(!isCustomized||standardGeneralPrefs)&&points.length===2&&
  !requestOptions?.nogos?.length&&(requestOptions?.alternativeIndex??0)===0);
 const longDig=requestOptions?.allowLongDig===true&&[0,1,2].includes(Number(vehicle))&&Number(mode)===1&&
  points.length>=3&&geoMeters(points[0],points.at(-1))<=.01&&
  points.slice(1).reduce((sum,p,i)=>sum+geoMeters(points[i],p),0)>=180000&&
  !requestOptions?.nogos?.length&&(requestOptions?.digStyle!==undefined||!isCustomized);
 const longGeneral=longDig||pushLeg||regionalTunnel||regionalRoad||ordinaryGeneral&&(kanmon125||geoMeters(points[0],points[1])>=(Number(vehicle)===1?120000:180000));
 const baseCacheKey=regionalIC?profile+':ic-profile-v4:'+icModule().revision+':'+regionalIC+':'+JSON.stringify(custom??null):regionalHighway?profile+':kanmon-highway-diagnostic-v1':regionalRoad||regionalTunnel?profile+(regionalRoad?':regional-road-v2:':(Number(vehicle)===1&&requestOptions?.digStyle!==undefined?':regional-tunnel-125-fixed-v1:':':regional-tunnel-v2:'))+JSON.stringify(custom??null):longDig?profile+':dig-long-v1'+(custom?':'+tuner.key(custom,vehicle)+':terrain:'+tuner.digTerrainChoice(custom.preferences):''):longGeneral?profile+(pushLeg?(regionalPush?':regional-push-v1':':kanmon-push-leg-v1'):kanmon125?(regionalTunnel?':regional-tunnel-v1':':kanmon125-v1'):':long-search-v2')+(isCustomized?':'+tuner.key(custom,vehicle):''):builtinCar?'car-fast':requestOptions?.digStyle!==undefined&&custom?profile+':dig-options-v2:'+tuner.key(custom,vehicle)+':terrain:'+tuner.digTerrainChoice(custom.preferences):isCustomized?profile+':'+tuner.key(custom,vehicle):profile;
 const cacheKey=baseCacheKey+(requestOptions?.digStyle!==undefined?':dig-tune-v3':'')+(regionalTunnel&&requestOptions?.digStyle!==undefined?':fixed-dig-tunnel-v2':'')+(stableBaseRoad?':stable-basic-v1':'')+(fastRoad?':fast-road-v2':'');
 const nogos=[...validateNogos(requestOptions),...(fastRoad?fastRoadNoGos():[])];
 const reviewArrival=requestOptions?.reviewArrival===true;
 const alternative=requestOptions?.alternativeIndex??0;if(!Number.isInteger(alternative)||alternative<0||alternative>2)throw Error('代替経路番号が不正です');
 const resultKey=routeResultKey(cacheKey,points,nogos)+(reviewArrival?'|reviewArrival':'')+(alternative?'|alt:'+alternative:'')+(requestOptions?.allowCarFallback===true?'|carFallback':'');
 if(netFetch===fetch&&ROUTE_RESULTS.has(resultKey)){
  const cached=ROUTE_RESULTS.get(resultKey);progress('done','保存済みの島内道路計算結果を再利用しました');
  return {...cached,elapsedMs:Date.now()-started,cached:true};
 }
 if(longDig)progress('profile','公開BRouter：ディグ長距離近似探索を使用中…');
 else if(kanmon125)progress('profile','公開BRouter：関門トンネル車道の候補を計算中…');
 else if(longGeneral)progress('profile','公開BRouter：長距離一般道（探索範囲優先）を使用中…');
 else if(builtinCar)progress('profile','公開BRouter：標準自動車（car-fast）を使用中…');
 else progress('profile',IDS.has(cacheKey)?'公開BRouter：前回の走行プロファイルを使用中…':'公開BRouter：走行プロファイルを送信中…');
 // Exact cached results above remain available even during public backoff.
 if(netFetch===fetch&&!builtinCar)publicCoordinator.blocked();
 let id=builtinCar?'car-fast':await ensureProfile(profile,cacheKey,netFetch,custom,vehicle,mode,longGeneral,kanmon125,Boolean(regionalHighway),Boolean(regionalIC),stableBaseRoad,Boolean(fastRoad));
 // For the large-bike Kanmon search, split the server's search at the
 // observed road tunnel portals, not the interior or pedestrian entrances.
 // Original start/goal and returned road geometry remain unchanged.
 const routePoints=kanmon125&&!regionalTunnel&&Number(vehicle)===2?
  [points[0],...(points[0][0]>=34.05?[KANMON_GATES[0],KANMON_GATES.at(-1)]:[KANMON_GATES.at(-1),KANMON_GATES[0]]),points[1]]:points;
 const calc=async()=>{const url=new URL(SERVER);url.searchParams.set('lonlats',routePoints.map(p=>p[1]+','+p[0]).join('|'));url.searchParams.set('profile',id);url.searchParams.set('alternativeidx',String(alternative));url.searchParams.set('format','geojson');url.searchParams.set('timode','3');if(nogos.length)url.searchParams.set('nogos',nogos.map(n=>n.point[1].toFixed(6)+','+n.point[0].toFixed(6)+','+n.radius).join('|'));
 return publicFetch(netFetch,url,{signal:AbortSignal.timeout(90000),cache:'no-store',credentials:'omit'});};
 progress('route','公開BRouter：道路ルートを計算中…');
 let r;
 try{r=await calc()}
 catch(error){if(error?.code==='BROUTER_BACKOFF')throw error;throw Error('公開BRouterの道路経路計算で通信エラー（'+(error?.name==='TimeoutError'?'90秒で時間切れ':String(error?.message||error))+')。経由地を生成した後の通信段階で失敗しました。')}
 if(!r.ok){
  let detail=await r.text();
  // Watchdog rejection is server-side scheduling, not a stale profile.
  // Respect shared-server capacity: no immediate retry or profile upload.
  if(isWatchdogAbort(detail)){
   if(longGeneral){
    const error=errorFromResponse(r,detail,'経路計算');
    error.message+=' 長距離軽量版は適用済みですが公開サーバーが中断しました。';
    throw error;
   }
   if(builtinCar&&requestOptions?.allowCarFallback===true&&alternative===0&&!nogos.length&&points.length<=25){
    progress('route','BRouter計算中断：OSRM標準自動車ルートを一度だけ検索中…');
    let fallback;
    try{fallback=await queryCarFallback(points,netFetch,reviewArrival)}
    catch(error){throw Error('BRouter計算中断・OSRM代替も失敗：'+String(error?.message||error));}
    const result={...fallback,profile:'OSRM（標準自動車・代替）',gpx:gpxFromTrack(fallback.track,'OSRM / © OpenStreetMap contributors'),elapsedMs:Date.now()-started};
    if(netFetch===fetch)rememberRoute(resultKey,result);
    progress('done','OSRM標準自動車経路を受信しました');return result;
   }
   throw errorFromResponse(r,detail,'経路計算');
  }
  if(!regionalIC&&!builtinCar&&(stableBaseRoad||fastRoad?r.status===404&&/profile/i.test(detail):[400,404].includes(r.status))){
   IDS.delete(cacheKey);progress('retry','公開BRouter：プロファイル期限切れを確認・再送信中…');
   id=await ensureProfile(profile,cacheKey,netFetch,custom,vehicle,mode,longGeneral,kanmon125,Boolean(regionalHighway),Boolean(regionalIC),stableBaseRoad,Boolean(fastRoad));progress('route','公開BRouter：経路を再計算中…');
   try{r=await calc()}catch(error){if(error?.code==='BROUTER_BACKOFF')throw error;throw Error('公開BRouterの道路経路再計算で通信エラー（'+String(error?.message||error)+'）。')}
   if(!r.ok)detail=await r.text();
  }
  if(!r.ok)throw errorFromResponse(r,detail,'経路計算');
 }
 const raw=await r.json();
 const track=trackFromGeoJSON(raw);
 const regionalICAudit=regionalIC?icModule().audit(raw,track,regionalIC):null;
 const kanmonHighwayAudit=regionalHighway?auditKanmonHighway(raw,track,regionalHighway):null;
 const kanmonAudit=kanmon125?auditKanmon125(raw,track,points):null;
 if(pushLeg)auditPushRoad(raw,track);
 const regionalRoadAudit=regionalRoad?auditRegionalRoad(raw,track,Number(vehicle),Boolean(fastRoad)):null;
 const farMeters=(p,q)=>{const rad=Math.PI/180,dlat=(p[0]-q[0])*rad,dlon=(p[1]-q[1])*rad,a=Math.sin(dlat/2)**2+Math.cos(p[0]*rad)*Math.cos(q[0]*rad)*Math.sin(dlon/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,a)))};
 const startOffset=Math.round(farMeters(track.points[0],points[0]));
 const goalOffset=Math.round(farMeters(track.points.at(-1),points.at(-1)));
 // Accept a nearby *candidate* end only for the interactive main search.
 // The UI must explicitly obtain approval before adopting this route.
 if(startOffset>300||goalOffset>(reviewArrival?1500:300)){
  const error=Error('BRouterの計算起終点が指定位置と一致しません（出発地 '+startOffset+'m／目的地 '+goalOffset+'m）。道路上の地点を指定してね。');
  // A rejected route stays rejected. Only an already audited ordinary road
  // may supply candidate coordinates; never a tunnel, IC, port or ferry.
  if(regionalRoadAudit?.roadOnly===true){
   error.code='BROUTER_ENDPOINT_MISMATCH';
   if(requestOptions?.captureEndpointEvidence===true&&requestOptions?.digStyle!==undefined)error.endpointEvidence=raw;
   error.endpointOffsets=[
    {side:'from',requested:points[0].slice(),road:track.points[0].slice(),meters:startOffset},
    {side:'to',requested:points.at(-1).slice(),road:track.points.at(-1).slice(),meters:goalOffset}
   ];
  }
  throw error;
 }
 progress('done','公開BRouter：経路を受信しました');
 const result={kanmonAudit,kanmonHighwayAudit,regionalRoadAudit,regionalICAudit,...(regionalIC?{connectorProfile:profile==='bn_big_fasttravel_priority'?'bn_big_general (audited IC only)':profile}:regionalTunnel&&requestOptions?.digStyle!==undefined?{connectorProfile:profileName(vehicle,1)+' (audited trunk tunnel only)'}:{}),regionalEvidence:regionalIC||regionalRoad||regionalTunnel||regionalPush||regionalHighway?raw:null,baseProfile:profile,pushRoadAudited:pushLeg,profile:(longDig?profile+'（ディグ長距離・近似探索）':pushLeg?profile+'（人道接続道路）':kanmon125?profile+'（関門トンネル車道照合・長距離近似探索）':longGeneral?profile+'（長距離・近似探索）':builtinCar?'car-fast（標準自動車）':profile)+(isCustomized?'・カスタム '+tuner.key(custom,vehicle):''),track,
  arrivalReview:reviewArrival&&goalOffset>300?{distanceMeters:goalOffset,roadPoint:track.points.at(-1).slice(),requestedPoint:points.at(-1).slice()}:null,
  gpx:regionalHighway?null:gpxFromTrack(track,cacheKey),elapsedMs:Date.now()-started};
 if(netFetch===fetch)rememberRoute(resultKey,result);
 return result;
}
// Isolated E30 crossing request. Same audited motorcycle connector BRF as
// Kanmon, but entirely separate data, route cache and geometry audit.
async function querySetoCrossing(data,direction,netFetch=fetch){
 const seto=root.BNaviRegionalSeto||(typeof require==='function'?require('./regional-seto.js'):null);
 if(!seto)throw Error('瀬戸大橋資料未読込');
 const ref=seto.reference(data,direction),key='bn_big_general:seto-connector-v1:'+data.sourceSha256+':'+direction;
 const id=await ensureProfile('bn_big_general',key,netFetch,null,2,1,false,false,false,true);
 const url=new URL(SERVER);
 url.searchParams.set('lonlats',[ref.entry,ref.mid,ref.exit].map(p=>p[1]+','+p[0]).join('|'));
 url.searchParams.set('profile',id);url.searchParams.set('alternativeidx','0');url.searchParams.set('format','geojson');url.searchParams.set('timode','3');
 const response=await publicFetch(netFetch,url,{signal:AbortSignal.timeout(90000),cache:'no-store',credentials:'omit'});
 if(!response.ok)throw errorFromResponse(response,await response.text(),'瀬戸大橋経路計算');
 const raw=await response.json(),track=trackFromGeoJSON(raw);
 const audited=seto.audit(data,raw,track,direction);
 return {track,gpx:gpxFromTrack(track,key),regionalEvidence:raw,baseProfile:'bn_big_general',connectorProfile:'bn_big_general (fixed E30)',audited};
}
async function queryE76Crossing(data,direction,netFetch=fetch){
 const e76=root.BNaviRegionalE76||(typeof require==='function'?require('./regional-e76.js'):null);
 if(!e76)throw Error('しまなみ高速資料未読込');
 const ref=e76.reference(data,direction),key='bn_big_general:e76-connector-v1:'+data.sourceSha256+':'+direction;
 const id=await ensureProfile('bn_big_general',key,netFetch,null,2,1,false,false,false,true);
 const url=new URL(SERVER);
 url.searchParams.set('lonlats',[ref.entry,ref.mid,ref.exit].map(p=>p[1]+','+p[0]).join('|'));
 url.searchParams.set('profile',id);url.searchParams.set('alternativeidx','0');url.searchParams.set('format','geojson');url.searchParams.set('timode','3');
 const response=await publicFetch(netFetch,url,{signal:AbortSignal.timeout(90000),cache:'no-store',credentials:'omit'});
 if(!response.ok)throw errorFromResponse(response,await response.text(),'しまなみ高速経路計算');
 const raw=await response.json(),track=trackFromGeoJSON(raw);
 const audited=e76.audit(data,raw,track,direction);
 return {track,gpx:gpxFromTrack(track,key),regionalEvidence:raw,baseProfile:'bn_big_general',connectorProfile:'bn_big_general (fixed E76)',audited};
}
async function queryAkashiNarutoCrossing(data,direction,netFetch=fetch){
 const akashi=root.BNaviRegionalAkashiNaruto||(typeof require==='function'?require('./regional-akashi.js'):null);
 if(!akashi)throw Error('明石・鳴門資料未読込');
 const ref=akashi.reference(data,direction),key='bn_big_general:akashi-connector-v1:'+data.sourceSha256+':'+direction;
 const id=await ensureProfile('bn_big_general',key,netFetch,null,2,1,false,false,false,true);
 const url=new URL(SERVER);
 url.searchParams.set('lonlats',[ref.entry,ref.mid,ref.exit].map(p=>p[1]+','+p[0]).join('|'));
 url.searchParams.set('profile',id);url.searchParams.set('alternativeidx','0');url.searchParams.set('format','geojson');url.searchParams.set('timode','3');
 const response=await publicFetch(netFetch,url,{signal:AbortSignal.timeout(90000),cache:'no-store',credentials:'omit'});
 if(!response.ok)throw errorFromResponse(response,await response.text(),'明石・鳴門経路計算');
 const raw=await response.json(),track=trackFromGeoJSON(raw);
 const audited=akashi.audit(data,raw,track,direction);
 return {track,gpx:gpxFromTrack(track,key),regionalEvidence:raw,baseProfile:'bn_big_general',connectorProfile:'bn_big_general (fixed E28)',audited};
}
const api={fastRoadNoGos,stableBasicProfile,queryE76Crossing,queryAkashiNarutoCrossing,querySetoCrossing,SERVER,LIVE_REQUEST_SPACING_MS,createPacer,createPublicCoordinator,errorFromResponse,profileName,digProfileName,trackFromGeoJSON,gpxFromTrack,validateNogos,query,queryCarFallback,osrmTrack,longGeneralProfile,kanmon125Potential,kanmon125Profile,auditKanmon125,queryKanmonPush,auditPushRoad,auditRegionalRoad,kanmonHighwayProfile,auditKanmonHighway,queryKanmonHighwayPreview,highwayReference,regionalConnectionProfile,regionalFasttravelProfile};root.BNaviPublicBrouter=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
