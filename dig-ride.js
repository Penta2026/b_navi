/* DIG adopted route: independent stored records and ordered GPS progress. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function validate(record,access){
 if(record?.version!==1||![0,1,2].includes(record.vehicle)||!['smart','adventure','luxury'].includes(record.style)||!Number.isFinite(record.baselineMeters)||record.baselineMeters<=0)throw Error('ディグ保存条件が不正です');
 const points=C.validateLoop(record.stops),track=record.track;const meters=C.verifyTrack(track,points);
 if(meters>record.baselineMeters*C.DISTANCE_POLICY.max)throw Error('ディグ距離上限を超えています');
 if(typeof access==='function'){access(points,record.vehicle,false);access(track.points,record.vehicle,true)}
 if(!Array.isArray(track.cues)||track.cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=track.points.length||typeof c.desc!=='string'))throw Error('案内指示が不正です');
 return {...record,stops:points,meters};
}
function progressIndex(points,cum,position,previous=0,{maxAdvanceKm=.65,backKm=.08}={}){
 const from=Math.max(0,Math.min(points.length-1,previous));const base=cum[from]||0;let best=from,min=Infinity;
 for(let i=from;i>=0&&base-cum[i]<=backKm;i--){const d=C.meters(position,points[i]);if(d<min){best=i;min=d}}
 for(let i=from+1;i<points.length&&cum[i]-base<=maxAdvanceKm;i++){const d=C.meters(position,points[i]);if(d<min){best=i;min=d}}
 return {index:Math.max(from,best),distanceMeters:min};
}
function targetIndices(points,stops){let start=0;return stops.slice(1).map((p,i)=>{if(i===stops.length-2)return points.length-1;let best=-1,min=Infinity;for(let j=start;j<points.length;j++){const d=C.meters(p,points[j]);if(d<min){best=j;min=d}if(min<=100&&d>min+120)break}if(best<0||min>300)throw Error('経由地の案内位置が確認できません');start=best;return best})}
function densify(track,step=100){const points=[],offsets=[];for(let i=0;i<track.points.length;i++){const b=track.points[i];if(i){const a=track.points[i-1],n=Math.ceil(C.meters(a,b)/step);for(let j=1;j<n;j++)points.push([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n])}offsets[i]=points.length;points.push(b);if(points.length>200000)throw Error('案内経路が大きすぎます')}return {...track,points,cues:(track.cues||[]).map(c=>({...c,offset:offsets[c.offset],point:points[offsets[c.offset]]}))}}
const api={validate,progressIndex,targetIndices,densify};root.BNaviDigRide=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
