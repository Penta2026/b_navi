/* 15.6.5: island road-only rain avoidance. Crossings and special approaches are immutable. */
(function(root){'use strict';
const A=root.BNaviWeatherAvoid||(typeof require==='function'?require('./weather-avoid.js'):null);
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const fixed=s=>s.fixed===true||s.anchorOnly===true||s.type!=='road'||s.wide===true||!!s.mainlandCrossing;
function sectionsFor(sections,stages){if(!Array.isArray(sections)||!Array.isArray(stages)||sections.length!==stages.length)throw Error('島渡り区間の照合ができません');return sections.map((s,i)=>{const t=stages[i];if(s.type!==t.type)throw Error('島渡り区間種別が不一致です');return {...s,fixed:fixed(s)||fixed(t)||C.length(s.points)<=5}})}
function validateCues(t){if(!Array.isArray(t?.points)||t.points.length<2||!Array.isArray(t.cues)||t.cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=t.points.length||typeof c.desc!=='string'))throw Error('島内道路の案内指示が不正です');return t}
function choose(rows,sections,option){const scores=new Map();for(const r of rows||[]){if(sections[r.stageIndex]&&!fixed(sections[r.stageIndex])&&A.wet(r.forecast))scores.set(r.stageIndex,(scores.get(r.stageIndex)||0)+r.weightKm*(A.severe(r.forecast)?3:1));}const withAreas=new Set(option.stageNogos.map(n=>n.stageIndex));return [...scores].sort((a,b)=>Number(withAreas.has(b[0]))-Number(withAreas.has(a[0]))||b[1]-a[1]).slice(0,3).map(x=>x[0])}
async function searchIsland({baseline,stops,stages,profile,depart,averageKmh=35,client,routeQuery,validateRoad,buildCandidate,validateCandidate,current=()=>true,onProgress,signal,maxDistanceKm=Infinity}){
 if(typeof validateRoad!=='function'||typeof buildCandidate!=='function'||typeof validateCandidate!=='function'||typeof routeQuery!=='function'||!profile||profile.mode!==1||profile.tuning!==null)throw Error('島渡り回避の条件が不正です');
 const sections=sectionsFor(baseline.sections,stages),base={...baseline,sections};
 const check=()=>{if(signal?.aborted||!current())throw Error('島渡り雨雲回避を中止しました')};
 const result=await A.search({baseline:base,stops,depart,averageKmh,client,current,onProgress,signal,maxDistanceKm,
  query:async(option,{baseRows})=>{const picked=choose(baseRows,sections,option);if(!picked.length)throw Error('降雨区間は固定接続のみ、または変更可能区間なし');const next=sections.slice();
   for(const i of picked){check();const s=stages[i],pair=s.via?[s.from,...s.via,s.to]:[s.from,s.to],nogos=option.stageNogos.filter(n=>n.stageIndex===i).map(({point,radius})=>({point,radius}));
    const r=await routeQuery(pair,profile,{alternativeIndex:option.alternativeIndex,nogos,reviewArrival:false});check();if(r?.arrivalReview||typeof r?.gpx!=='string'||!r.gpx)throw Error('島内候補GPXが不正です');const track=validateCues(r.track);validateRoad(s,track,i);
    next[i]={...sections[i],points:track.points,cues:track.cues,gpx:r.gpx};
   }
   const out=await buildCandidate(next);check();return {...out,sections:next};
  },validate:r=>validateCandidate(r)});
 return result;
}
const api={fixed,sectionsFor,validateCues,choose,searchIsland};root.BNaviRainIsland=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
