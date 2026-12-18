/* DIG conservative special-region screening. Not a legal road-edge verifier. */
(function(root){'use strict';
const inside=(p,box)=>p[0]>=box[0]&&p[0]<=box[1]&&p[1]>=box[2]&&p[1]<=box[3];
const SHIMANAMI=[34.0,34.45,132.88,133.26],KANMON=[33.89,34.04,130.8,131.10];
function intersects(a,b,box){let lo=0,hi=1;for(let i=0;i<2;i++){const d=b[i]-a[i],min=box[i*2],max=box[i*2+1];if(!d){if(a[i]<min||a[i]>max)return false;continue}const x=(min-a[i])/d,y=(max-a[i])/d;lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));if(lo>hi)return false;}return true}
function check(points,vehicle,shimanami,big,{track=false}={}){
 if(![0,1,2].includes(vehicle)||!Array.isArray(points)||points.length<2||!points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))throw Error('ディグ通行条件が不正です');
 if(!shimanami?.needsSpecialJourney||!big?.potential)throw Error('特殊区間判定モジュールがありません');
 if(!track&&(vehicle<2?shimanami.needsSpecialJourney(points,vehicle):big.potential(points,vehicle)))throw Error('しまなみ島渡りはディグ未対応です。案内モードの専用計算を利用してね。');
 // Screen actual returned geometry conservatively for both corridors.
 // This can reject legal local roads; do not claim precise bridge detection.
 if(track){for(let i=1;i<points.length;i++){if(intersects(points[i-1],points[i],SHIMANAMI))throw Error('しまなみ周辺の道路はディグでは計算できません。案内モードを利用してね。');if(intersects(points[i-1],points[i],KANMON))throw Error('関門周辺の道路はディグでは計算できません。案内モードを利用してね。')}}
 else if(points.some(p=>inside(p,SHIMANAMI)||inside(p,KANMON)))throw Error('しまなみ・関門周辺はディグでは計算できません。案内モードを利用してね。');
 return true;
}
const api={check,intersects};root.BNaviDigAccess=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
