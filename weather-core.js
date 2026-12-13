/* B_Navi weather phase 15.1: read-only point forecasts. */
(function(root){'use strict';
const endpoint='https://api.open-meteo.com/v1/forecast';
const fields=['temperature_2m','apparent_temperature','weather_code','precipitation','wind_speed_10m','wind_direction_10m','wind_gusts_10m'];
const hourlyFields=[...fields,'precipitation_probability'];
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;
function key(p){if(!valid(p))throw Error('天気の地点が不正です');return p.map(v=>v.toFixed(3)).join(',')}
function url(p){const [latitude,longitude]=key(p).split(',');return endpoint+'?'+new URLSearchParams({latitude,longitude,current:fields.join(','),hourly:hourlyFields.join(','),forecast_days:'3',timezone:'Asia/Tokyo',wind_speed_unit:'ms'});}
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
function weather(code){if(code===0)return '☀ 晴れ';if(code===1||code===2)return '⛅ 晴れ時々くもり';if(code===3)return '☁ くもり';if([45,48].includes(code))return '霧';if([51,53,55,56,57].includes(code))return '霧雨';if([61,63,65,66,67,80,81,82].includes(code))return '🌧 雨';if([71,73,75,77,85,86].includes(code))return '❄ 雪';if([95,96,99].includes(code))return '雷雨';return '不明'}
const stamp=t=>typeof t==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t);
function parse(raw){const c=raw?.current,h=raw?.hourly;if(!stamp(c?.time)||!Array.isArray(h?.time)||!h.time.length||!h.time.every(stamp)||h.time.some((t,i)=>i>0&&t<=h.time[i-1]))throw Error('予報データの形式が不正です');const row=(data,i)=>Object.fromEntries(hourlyFields.map(k=>[k,num(i===undefined?data[k]:data[k]?.[i])]));const hours=h.time.map((time,i)=>({time,...row(h,i)}));const index=hours.findIndex(x=>x.time.slice(0,13)===c.time.slice(0,13));return {current:{time:c.time,...row(c),precipitation_probability:index<0?null:hours[index].precipitation_probability},hours:hours.filter(x=>x.time>=c.time.slice(0,13)+':00')};}
function createClient(fetcher,clock=()=>Date.now()){const cache=new Map();return {async get(p,{signal,force=false}={}){const k=key(p),old=cache.get(k);if(signal?.aborted)throw Error('中止');if(!force&&old&&clock()-old.fetchedAt<600000)return old;const response=await fetcher(url(p),{signal,cache:'no-store'});if(!response.ok)throw Error('天気取得失敗 HTTP '+response.status);const value={...parse(await response.json()),fetchedAt:clock()};if(signal?.aborted)throw Error('中止');cache.set(k,value);if(cache.size>32)cache.delete(cache.keys().next().value);return value;}}}
const fmt=(x,unit)=>num(x)===null?'—':Math.round(x*10)/10+unit;
const api={valid,key,url,weather,parse,createClient,fmt};root.BNaviWeather=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
