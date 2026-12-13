/* Phase 15.4: compare the same route at different departures without new weather requests. */
(function(root){'use strict';
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
const W=root.BNaviWeather||(typeof require==='function'?require('./weather-core.js'):null);
const fields=['weather_code','temperature_2m','precipitation','precipitation_probability','wind_gusts_10m','wind_speed_10m'];
const complete=f=>!!f&&fields.every(k=>Number.isFinite(f[k]))&&f.precipitation>=0&&f.precipitation_probability>=0&&f.precipitation_probability<=100&&f.wind_gusts_10m>=0&&f.wind_speed_10m>=0;
function evaluate(plan,data,{depart,averageKmh}){
 const rows=R.itinerary(plan,{depart,averageKmh}).map(row=>{const forecast=R.match(data.get(W.key(row.point)),row.time);return {...row,forecast,risk:R.assess(forecast),complete:complete(forecast)}});
 const count=k=>rows.filter(r=>r.risk===k).length,known=rows.filter(r=>r.complete).length;
 const finite=k=>rows.map(r=>r.forecast?.[k]).filter(Number.isFinite);
 const max=k=>{const v=finite(k);return v.length?Math.max(...v):null},min=k=>{const v=finite(k);return v.length?Math.min(...v):null};
 const wet=rows.filter(r=>r.forecast?.precipitation>0||r.forecast?.precipitation_probability>=50).length;
 return {depart,arrival:rows.at(-1).time,rows,known,total:rows.length,high:count('high'),caution:count('caution'),unknown:rows.length-known,wet,maxRain:max('precipitation'),maxProbability:max('precipitation_probability'),maxGust:max('wind_gusts_10m'),minTemp:min('temperature_2m')};
}
function compare(plan,data,{depart,averageKmh,now=Date.now(),span=3}){
 if(!(data instanceof Map)||!plan?.samples?.length||!Number.isFinite(now)||!Number.isInteger(span)||span<0||span>6)throw Error('比較条件が不正です');
 const base=R.departure(depart),options=[];
 for(let h=-span;h<=span;h++){const t=base+h*3600000;if(t<now-60000||t>now+2*86400000)continue;options.push({...evaluate(plan,data,{depart:R.jst(t),averageKmh}),offset:h})}
 // Do not recommend a departure with incomplete coverage. Prefer fewer
 // high-risk samples, then fewer wet and caution samples. A tie favors
 // smaller schedule changes and then the earlier departure.
 const ranked=options.filter(x=>x.unknown===0).sort((a,b)=>a.high-b.high||a.wet-b.wet||a.caution-b.caution||Math.abs(a.offset)-Math.abs(b.offset)||a.depart.localeCompare(b.depart));
 return {options,best:ranked[0]?.depart||null};
}
const api={complete,evaluate,compare};root.BNaviWeatherCompare=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
