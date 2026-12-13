/* Phase 15.3: ordered route-distance samples and JST hourly forecast matching.
 * Estimates are based on user-set moving average, never a routing ETA. */
(function(root){'use strict';
const W=root.BNaviWeather||(typeof require==='function'?require('./weather-core.js'):null);
const km=(a,b)=>{const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742*Math.asin(Math.min(1,Math.sqrt(x)))};
function prepare(sections,{maxSamples=24,spacingKm=10}={}){
 if(!Array.isArray(sections)||!sections.length||!Number.isInteger(maxSamples)||maxSamples<2||maxSamples>48||!Number.isFinite(spacingKm)||spacingKm<=0)throw Error('確定ルートを確認してください');
 let total=0,gapKm=0,last=null;const edges=[];
 for(const s of sections){const p=s?.points;if(!Array.isArray(p)||p.length<2||!p.every(W.valid))throw Error('ルート座標が不正です');
 if(last){const gap=km(last,p[0]);if(gap>0.15)throw Error('ルートに未接続区間があります。天気の通過時刻を推定できません');total+=gap;gapKm+=gap}
 for(let i=1;i<p.length;i++){const d=km(p[i-1],p[i]);if(d>0){edges.push({a:p[i-1],b:p[i],start:total,end:total+d,reference:s.type==='bridge'||s.type==='walk'||s.referenceOnly===true});total+=d}}last=p.at(-1);}
 if(!edges.length||total<=0)throw Error('走行距離を確認できません');
 const count=Math.min(maxSamples,Math.max(2,Math.ceil(total/spacingKm)+1)),samples=[];let j=0;
 for(let i=0;i<count;i++){const distanceKm=total*i/(count-1);while(j<edges.length-1&&edges[j].end<distanceKm)j++;const e=edges[j],t=Math.max(0,Math.min(1,(distanceKm-e.start)/(e.end-e.start)));samples.push({point:e.a.map((v,k)=>v+(e.b[k]-v)*t),distanceKm,reference:e.reference,label:i===0?'出発':i===count-1?'到着':'約'+Math.round(distanceKm)+'km地点'})}
 return {totalKm:total,gapKm,samples};
}
function departure(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('出発日時を指定してください');const ms=Date.parse(value+':00+09:00');if(!Number.isFinite(ms)||jst(ms)!==value)throw Error('出発日時が不正です');return ms}
function jst(ms){return new Date(ms+9*3600000).toISOString().slice(0,16)}
function itinerary(plan,{depart,averageKmh}){const start=departure(depart),speed=Number(averageKmh);if(!Number.isFinite(speed)||speed<10||speed>100)throw Error('平均速度は10〜100km/hで指定してください');return plan.samples.map(s=>({...s,time:jst(start+s.distanceKm/speed*3600000)}))}
function match(data,time){const hour=time.slice(0,13)+':00';return data?.hours?.find(x=>x.time===hour)||null}
function assess(row){if(!row)return 'unknown';if([95,96,99].includes(row.weather_code)||row.wind_gusts_10m>=15||row.precipitation>=5||Number.isFinite(row.temperature_2m)&&row.temperature_2m<=0)return 'high';if(row.precipitation>0||row.precipitation_probability>=50||row.wind_gusts_10m>=10||Number.isFinite(row.temperature_2m)&&row.temperature_2m<=3)return 'caution';if(![row.precipitation,row.precipitation_probability,row.wind_gusts_10m,row.temperature_2m].every(Number.isFinite))return 'unknown';return 'low'}
async function collect(rows,client,{signal,onProgress=()=>{}}={}){
 const data=new Map(),unique=[...new Map(rows.map(r=>[W.key(r.point),r.point])).entries()];let next=0,done=0;
 async function worker(){while(next<unique.length){if(signal?.aborted)throw Error('中止');const [k,p]=unique[next++];try{data.set(k,await client.get(p,{signal}))}catch(e){if(signal?.aborted)throw e;data.set(k,null)}if(signal?.aborted)throw Error('中止');onProgress(++done,unique.length)}}
 await Promise.all(Array.from({length:Math.min(3,unique.length)},worker));return {data,rows:rows.map(row=>{const forecast=match(data.get(W.key(row.point)),row.time);return {...row,forecast,risk:assess(forecast)}})};
}
const api={km,prepare,departure,jst,itinerary,match,assess,collect};root.BNaviWeatherRouteCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
