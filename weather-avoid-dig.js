/* 15.6.4: rain search for an adopted ordinary DIG loop, independent of DIG generation. */
(function(root){'use strict';
const A=root.BNaviWeatherAvoid||(typeof require==='function'?require('./weather-avoid.js'):null);
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const D=root.BNaviDigRide||(typeof require==='function'?require('./dig-ride.js'):null);
function validateCandidate(record,validateRecord){
 const r=validateRecord(record);D.targetIndices(D.densify(r.track).points,r.stops);return r;
}
async function searchDig({record,baseline,profile,depart,averageKmh=35,client,routeQuery,validateRecord,current,onProgress,signal}){
 if(record?.version!==1||typeof validateRecord!=='function'||typeof routeQuery!=='function'||profile?.vehicle!==record.vehicle||profile.mode!==1||profile.tuning!==null)throw Error('通常ディグの雨雲回避条件が不正です');
 const original=validateCandidate(record,validateRecord),stops=C.validateLoop(original.stops);
 if(baseline?.sections?.length!==1||baseline.sections[0].type!=='road'||baseline.sections[0].points!==record.track.points)throw Error('確定したディグ経路を確認できません');
 return A.search({baseline,stops,depart,averageKmh,client,current,onProgress,signal,maxDistanceKm:original.baselineMeters*C.DISTANCE_POLICY.max/1000,
  query:async option=>{
   const r=await routeQuery(stops,profile,{alternativeIndex:option.alternativeIndex,nogos:option.stageNogos.filter(n=>n.stageIndex===0).map(({point,radius})=>({point,radius})),reviewArrival:false});
   if(!r?.track?.points||r.arrivalReview||typeof r.gpx!=='string'||!r.gpx)throw Error('周遊候補の道路GPXが不正です');
   const next=validateCandidate({...original,track:r.track,preferences:{terrain:'auto'},rainAvoid:true},validateRecord);
   return {sections:[{type:'road',points:next.track.points,gpx:r.gpx,label:'DIG 雨雲回避',color:'#348b66',width:5}],mainGpx:r.gpx,record:next};
  },validate:r=>{validateCandidate(r.record,validateRecord);return true}});
}
const api={searchDig,validateCandidate};root.BNaviRainDig=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
