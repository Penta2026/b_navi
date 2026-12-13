/* Phase 15.6: bounded rain-aware candidate search; never edit a returned track. */
(function(root){'use strict';
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
function wet(f){return f&&(f.precipitation>0||f.precipitation_probability>=50||[51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99].includes(f.weather_code))}
function score(rows,totalKm){let wetKm=0,severeKm=0,exposure=0,unknown=0;for(let i=0;i<rows.length;i++){const f=rows[i].forecast,d=rows[i].distanceKm,lo=i===0?0:(rows[i-1].distanceKm+d)/2,hi=i===rows.length-1?totalKm:(d+rows[i+1].distanceKm)/2,w=Math.max(0,hi-lo);
 if(!f||![f.precipitation,f.precipitation_probability,f.weather_code].every(Number.isFinite)||f.precipitation<0||f.precipitation_probability<0||f.precipitation_probability>100){unknown++;continue}
 if(wet(f))wetKm+=w;
 if(f.precipitation>=5||[95,96,99].includes(f.weather_code))severeKm+=w;
 exposure+=w*(f.precipitation_probability/100+Math.min(10,f.precipitation)/5+(wet(f)?1:0)+([95,96,99].includes(f.weather_code)?3:0));
 }return {totalKm,wetKm,severeKm,exposure,unknown};}
function nogos(rows,stops){const out=[];const sorted=rows.filter(r=>wet(r.forecast)).sort((a,b)=>(b.forecast.precipitation||0)-(a.forecast.precipitation||0)||(b.forecast.precipitation_probability||0)-(a.forecast.precipitation_probability||0));for(const r of sorted){if(out.length>=6)break;const radius=2000;if(stops.some(p=>R.km(p,r.point)<2.5)||out.some(n=>R.km(n.point,r.point)<3.5))continue;out.push({point:r.point.slice(),radius})}return out}
function prefer(base,candidate){return base.unknown===0&&candidate.unknown===0&&candidate.totalKm<=base.totalKm*1.35+1e-6&&candidate.totalKm-base.totalKm<=40&&candidate.severeKm<=base.severeKm+1e-6&&candidate.wetKm+0.5<base.wetKm&&candidate.exposure<base.exposure}
async function search({baseline,stops,depart,averageKmh=35,client,query,validate=()=>true,current=()=>true,onProgress=()=>{},signal}){
 const check=()=>{if(signal?.aborted||!current())throw Error('雨雲回避検索を中止しました')};
 async function evaluate(route){check();const plan=R.prepare([{type:'road',points:route.track.points}],{spacingKm:5,maxSamples:24});const rows=R.itinerary(plan,{depart,averageKmh});const data=await R.collect(rows,client,{signal});check();return {route,rows:data.rows,score:score(data.rows,plan.totalKm)}}
 onProgress('☂ 通常ルートの降雨予報を確認中…');const base=await evaluate(baseline);let best=base,attempts=0;
 if(base.score.unknown)return {route:baseline,base:base.score,best:base.score,attempts,reason:'予報不足のため通常ルートを保持'};
 if(base.score.wetKm<.5)return {route:baseline,base:base.score,best:base.score,attempts,reason:'通常ルートに顕著な降雨予測なし'};
 const options=[{alternativeIndex:1}];const areas=nogos(base.rows,stops);if(areas.length)options.push({nogos:areas});else options.push({alternativeIndex:2});
 for(const option of options){check();attempts++;onProgress('☂ 雨雲回避候補 '+attempts+'/'+options.length+' を検索中…');try{const route=await query(option);check();if(!validate(route))continue;const candidate=await evaluate(route);if(prefer(base.score,candidate.score)&&(best===base||candidate.score.exposure<best.score.exposure))best=candidate}catch(e){check()}}
 return {route:best.route,base:base.score,best:best.score,attempts,reason:best===base?'改善を確認できる候補なし・通常ルート保持':'降雨予測の少ない候補を採用'};
}
const api={wet,score,nogos,prefer,search};root.BNaviWeatherAvoid=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
