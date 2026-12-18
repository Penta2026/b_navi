/* DIG special-region screening. BRouter profiles remain the road access policy. */
(function(root){'use strict';
const inside=(p,box)=>p[0]>=box[0]&&p[0]<=box[1]&&p[1]>=box[2]&&p[1]<=box[3];
const SHIMANAMI=[34.0,34.45,132.88,133.26],KANMON=[33.89,34.04,130.8,131.10];
function intersects(a,b,box){let lo=0,hi=1;for(let i=0;i<2;i++){const d=b[i]-a[i],min=box[i*2],max=box[i*2+1];if(!d){if(a[i]<min||a[i]>max)return false;continue}const x=(min-a[i])/d,y=(max-a[i])/d;lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));if(lo>hi)return false;}return true}
// Midpoints of the six deck spans between the established entrance_to_deck
// and deck_to_exit reference endpoints in shimanami-geometry.js.
// These are rejection-only screening points, never routable geometry.
const SHIMANAMI_DECKS=[
 [34.35723255,133.18036345],[34.3037132,133.15011865],
 [34.259409588125756,133.06347615278014],[34.21566805,133.0563466],
 [34.19210625,133.0723661],[34.12052245,132.99799275]
];
function nearSegment(a,b,p,radius=250){
 const k=111195,xk=k*Math.cos(p[0]*Math.PI/180);
 const x=(a[1]-p[1])*xk,y=(a[0]-p[0])*k,u=(b[1]-a[1])*xk,v=(b[0]-a[0])*k;
 const t=Math.max(0,Math.min(1,-(x*u+y*v)/(u*u+v*v||1)));
 return Math.hypot(x+t*u,y+t*v)<=radius;
}
function check(points,vehicle,shimanami,big,{track=false}={}){
 if(![0,1,2].includes(vehicle)||!Array.isArray(points)||points.length<2||!points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))throw Error('ディグ通行条件が不正です');
 if(!shimanami?.needsSpecialJourney||!big?.potential)throw Error('特殊区間判定モジュールがありません');
 // The caller dispatches true island crossings to the dedicated composer.
 if(!track&&(vehicle<2?shimanami.needsSpecialJourney(points,vehicle):big.potential(points,vehicle)))throw Error('しまなみ島渡りは専用ディグ計算が必要です。');
 if(track){
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i];
   if(intersects(a,b,KANMON))throw Error('関門周辺の道路はディグ未検証です。案内モードを利用してね。');
   if(!intersects(a,b,SHIMANAMI))continue;
   // 126cc+ ordinary road profiles already exclude motorway, toll, ferry,
   // cycleway and other prohibited roads. Don't reject mainland or island
   // roads merely because they lie in the old Shimanami bounding box.
   // Keep bridge crossings out of ordinary DIG; only the dedicated
   // composer may explicitly enable the highway connection.
   if(vehicle<2)throw Error('しまなみ周辺の道路はディグ未検証です。案内モードを利用してね。');
   if(SHIMANAMI_DECKS.some(p=>nearSegment(a,b,p)))throw Error('しまなみの橋区間は専用ディグ計算が必要です。島の経由地を指定してね。');
  }
 }else if(points.some(p=>inside(p,KANMON)||vehicle<2&&inside(p,SHIMANAMI)))throw Error(vehicle<2?'しまなみ・関門周辺はディグ未検証です。案内モードを利用してね。':'関門周辺はディグ未検証です。案内モードを利用してね。');
 return true;
}
const api={check,intersects};root.BNaviDigAccess=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
