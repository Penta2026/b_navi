/* Pure virtual travel geometry. Distance in km; input is an ordered road track. */
(function(root){'use strict';
function advance(current,delta,cap){if(![current,delta,cap].every(Number.isFinite)||current<0||delta<0||cap<0)throw Error('invalid demo distance');return Math.min(cap,current+delta)}
function pointAt(points,cum,distance){if(!points?.length||points.length!==cum?.length||!Number.isFinite(distance))return null;if(distance<=0)return points[0].slice();if(distance>=cum.at(-1))return points.at(-1).slice();let lo=0,hi=cum.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(cum[mid]<distance)lo=mid;else hi=mid}const span=cum[hi]-cum[lo],t=span>0?(distance-cum[lo])/span:0;return points[lo].map((v,i)=>v+(points[hi][i]-v)*t)}
function vertexAt(points,cum,distance){if(!points?.length||points.length!==cum?.length||!Number.isFinite(distance))return null;let lo=0,hi=cum.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(cum[mid]<=distance+1e-9)lo=mid;else hi=mid-1}return {point:points[lo].slice(),index:lo};}
const api={advance,pointAt,vertexAt};root.BNaviDigDemo=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
