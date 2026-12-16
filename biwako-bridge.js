/* B_Navi: optional, user-requested Biwako Ohashi waypoint (Route 477).
 * Verified bridge centre: JSCE Kansai civil heritage registry.
 * This is a POINT CONSTRAINT, not a promised real-time closure or turn by turn route.
 * A real BRouter road must reach/cross the point; never create a straight bridge.
 */
(function(root,factory){
 const result=factory();
 if(typeof module==='object'&&module.exports)module.exports=result;
 else root.BNaviBiwakoBridge=result;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const CENTER=Object.freeze([35.120902,135.935418]);
 const R=Math.PI/180;
 function meters(a,b){
  const dlat=(b[0]-a[0])*R,dlon=(b[1]-a[1])*R;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a[0]*R)*Math.cos(b[0]*R)*Math.sin(dlon/2)**2)));
 }
 function valid(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<90&&Math.abs(p[1])<180}
 function proximity(point,vertices){
  let best=Infinity;
  for(let i=1;i<vertices.length;i++){
   const a=vertices[i-1],b=vertices[i],sx=111195*Math.cos(point[0]*R),sy=111195;
   const ax=(a[1]-point[1])*sx,ay=(a[0]-point[0])*sy,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*sy;
   const den=dx*dx+dy*dy,t=den?Math.min(1,Math.max(0,-(ax*dx+ay*dy)/den)):0;
   best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
  }
  return best;
 }
 function plan(points){
  if(!Array.isArray(points)||points.length<2||points.length>51||!points.every(valid))
   throw Error('琵琶湖大橋を経由するための地点が多すぎるか不正です');
  if(points.slice(1,-1).some(p=>meters(p,CENTER)<80))
   return {points:points.map(p=>p.slice()),inserted:false,center:CENTER.slice()};
  let best=Infinity,insert=-1;
  for(let i=1;i<points.length;i++){
   const extra=meters(points[i-1],CENTER)+meters(CENTER,points[i])-meters(points[i-1],points[i]);
   if(extra<best){best=extra;insert=i;}
  }
  // Prevent unintentional thousand-kilometre scenic diversions; a forced
  // bridge must be geographically relevant to the user's chosen itinerary.
  if(best>250000)throw Error('琵琶湖大橋は指定した旅程から大きく離れています。経由を外すか地点を見直してね');
  const copy=points.map(p=>p.slice());copy.splice(insert,0,CENTER.slice());
  return {points:copy,inserted:true,index:insert,center:CENTER.slice(),extraMeters:Math.round(best)};
 }
 // Conservative geographic pre-check only; it never claims road connectivity.
 // The selected bridge route is subsequently computed and verified by BRouter.
 function potential(points){
  if(!Array.isArray(points)||points.length<2||!points.every(valid))return false;
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i];
   const west=a[1]<135.925? a : b[1]<135.925?b:null;
   const east=a[1]>135.946? a : b[1]>135.946?b:null;
   if(!west||!east)continue;
   if(meters(a,b)<6000||meters(a,CENTER)>75000||meters(b,CENTER)>75000)continue;
   const extra=meters(a,CENTER)+meters(CENTER,b)-meters(a,b);
   if(extra>18000||proximity(CENTER,[a,b])>22000)continue;
   return true;
  }
  return false;
 }
 // Interior deck gates, not routing waypoints. A broad lateral corridor
 // covers both parallel carriageways; actual BRouter geometry is retained.
 const WEST_GATE=135.930,EAST_GATE=135.941;
 const within=p=>Math.abs(p[0]-CENTER[0])<=0.008;
 function crossingAudit(track){
  const crossings=[];let excursion=null,invalid=false,previous=null;
  const scale=111195*Math.cos(CENTER[0]*R);
  function visit(p,index){
   if(!within(p)){if(excursion?.depth>150)invalid=true;excursion=null;previous=null;return;}
   const side=p[1]<=WEST_GATE?'west':p[1]>=EAST_GATE?'east':null;
   if(side){
    if(excursion){
     if(side!==excursion.side)crossings.push({from:excursion.side,to:side,entryIndex:excursion.entryIndex,exitIndex:index});
     else if(excursion.depth>150)invalid=true;
     excursion=null;
    }
    previous={side,index};return;
   }
   if(!excursion&&previous)excursion={side:previous.side,entryIndex:previous.index,depth:0};
   if(!excursion)return;
   const progress=(excursion.side==='west'?p[1]-WEST_GATE:EAST_GATE-p[1])*scale;
   if(excursion.depth-progress>100)invalid=true;
   excursion.depth=Math.max(excursion.depth,progress);
  }
  visit(track[0],0);
  for(let i=1;i<track.length;i++){
   const a=track[i-1],b=track[i];
   // Skip nonlocal segments; do not connect distinct visits through the lake.
   if(Math.max(a[0],b[0])<CENTER[0]-.008||Math.min(a[0],b[0])>CENTER[0]+.008||
      Math.max(a[1],b[1])<WEST_GATE-.005||Math.min(a[1],b[1])>EAST_GATE+.005){
    if(excursion?.depth>150)invalid=true;excursion=null;previous=null;continue;
   }
   const n=Math.max(1,Math.ceil(meters(a,b)/25));
   if(n>10000){invalid=true;continue;}
   for(let j=1;j<=n;j++){const t=j/n;visit([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],i);}
  }
  if(excursion?.depth>150)invalid=true;
  return {crossings,invalid};
 }
 function expectedDirection(points){
  if(!Array.isArray(points))return null;
  const pairs=[];
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i];
   if(!valid(a)||!valid(b))continue;
   const opposite=(a[1]<135.925&&b[1]>135.946)||(b[1]<135.925&&a[1]>135.946);
   if(opposite&&meters(a,CENTER)<=75000&&meters(b,CENTER)<=75000&&proximity(CENTER,[a,b])<=22000)
    pairs.push(a[1]<b[1]?'west':'east');
  }
  if(pairs.length>1)throw Error('複数回の琵琶湖大橋横断を含む旅程は単一横断モードの対象外です。経由地点を確認してね');
  return pairs[0]||null;
 }
 function verify(track,points=null){
  if(!Array.isArray(track)||track.length<2||track.length>100000||!track.every(valid))
   throw Error('琵琶湖大橋の道路経路を確認できません');
  const d=proximity(CENTER,track);
  const actualBridgeNode=track.some(p=>meters(p,CENTER)<120);
  const west=track.some(p=>p[1]<135.925&&p[0]>35.090&&p[0]<35.155);
  const east=track.some(p=>p[1]>135.946&&p[0]>35.090&&p[0]<35.155);
  if(track.length<4||!actualBridgeNode||d>150||!west||!east)
   throw Error('公開BRouterの経路が琵琶湖大橋を横断したと確認できません。元の道路に直線を足すことはしません');
  const audit=crossingAudit(track),expected=expectedDirection(points);
  if(audit.invalid||audit.crossings.length!==1||(expected&&audit.crossings[0].from!==expected))
   throw Error('琵琶湖大橋の往復・逆方向または不連続な横断を検出しました。案内には採用しません');
  return {distanceMeters:Math.round(d),crossing:audit.crossings[0]};
 }
 async function querySingleCrossing(points,request,isCurrent=()=>true){
  expectedDirection(points);
  const forced=plan(points);
  // First use the actual road network without a central snap constraint.
  // A second ordinary alternative precedes the legacy centre-point fallback.
  const attempts=[{points,alternative:0},{points,alternative:1}];
  if(forced.inserted)attempts.push({points:forced.points,alternative:0});
  let last=null;
  for(const attempt of attempts){
   if(!isCurrent())throw Error('経路計算を中止しました');
   // Transport/rate-limit errors must not trigger more requests.
   const result=await request(attempt.points,attempt.alternative);
   if(!isCurrent())throw Error('経路計算を中止しました');
   try{verify(result.track.points,points);return result}catch(e){last=e;}
  }
  throw Error('琵琶湖大橋を一度だけ横断する道路経路を確認できませんでした。'+(last?.message||''));
 }
 function isAhead(position,track){
  if(!valid(position)||!Array.isArray(track)||track.length<2)return true;
  let closest=Infinity,index=0,bridgeDist=Infinity,bridgeIdx=track.length-1;
  for(let i=0;i<track.length;i++){
   if(!valid(track[i]))return true;
   const d=meters(position,track[i]),bd=meters(CENTER,track[i]);
   if(d<closest){closest=d;index=i;}
   if(bd<bridgeDist){bridgeDist=bd;bridgeIdx=i;}
  }
  // If GPS is not trustworthy against this polyline, keep the bridge waypoint.
  const audit=crossingAudit(track);
  if(audit.invalid||audit.crossings.length!==1)return false;
  // Never force a waypoint behind a rider who is already on the bridge.
  if(within(position)&&position[1]>WEST_GATE&&position[1]<EAST_GATE)return false;
  if(closest>250){
   const crossing=audit.crossings[0];
   const past=within(position)&&(crossing.to==='east'?position[1]>=EAST_GATE:position[1]<=WEST_GATE);
   return !past;
  }
  return index<=audit.crossings[0].entryIndex&&index<bridgeIdx;
 }
 return Object.freeze({CENTER,meters,proximity,potential,plan,verify,crossingAudit,querySingleCrossing,isAhead});
});
