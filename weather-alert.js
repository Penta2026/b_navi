/* Live weather: piggyback on real navigation GPS only. */
(function(root){'use strict';
const C=root.BNaviWeatherAlertCore,W=root.BNaviWeather;
const $=id=>document.getElementById(id);
let enabled=false,active=false,client=null,speak=null,getSpeed=null,source=null,cache=null,request=null,lastFetch=-Infinity,lastDistance=-Infinity,gate=C.createGate(),epoch=0;
function status(s){const n=$('nav-weather-status');if(n){n.textContent=s;n.hidden=!s}}
function sync(){const b=$('nav-weather-toggle');if(b){b.hidden=!active;b.textContent=enabled?'☀ 天気 ON':'☀ 天気 OFF';b.setAttribute('aria-pressed',String(enabled))}if(!active||!enabled)status('')}
function reset(){epoch++;request?.abort();request=null;source=null;cache=null;lastFetch=-Infinity;lastDistance=-Infinity;gate.reset()}
function suspend(){epoch++;request?.abort();request=null;source=null;cache=null;lastFetch=-Infinity;lastDistance=-Infinity;if(active&&enabled)status('天気通知：一時停止')}
function setEnabled(on){enabled=!!on;if(!enabled)reset();sync();if(active&&enabled)status('天気通知：GPS待ち')}
function start(on){reset();active=true;setEnabled(on)}
function stop(){active=false;setEnabled(false)}
function bind({forecastClient,announce,speed,onToggle}){client=forecastClient;speak=announce;getSpeed=speed;$('nav-weather-toggle')?.addEventListener('click',()=>{if(active){setEnabled(!enabled);onToggle?.(enabled)}});sync()}
function tick({points,cum,index,accuracy,nearestMeters,turnMeters=Infinity,blocked=false}){
 if(!active||!enabled||!client)return;
 if(blocked||!Number.isFinite(accuracy)||accuracy>35||!Number.isFinite(nearestMeters)||nearestMeters>80){if(source||request)suspend();return}
 const speed=Number(getSpeed?.())||35,progress=cum?.[index];if(!Number.isFinite(progress))return;
 const now=Date.now();if(source!==points){suspend();source=points}
 if(cache&&now-cache.at>900000){cache=null;status('天気通知：予報更新待ち')}
 if(cache){const items=C.candidates(cache.samples,cache.data,progress,now,speed);const h=gate.pick(items,now,{turnMeters});if(h){status('天気注意：'+C.message(h));if(speak?.(C.message(h)))gate.mark(h,now)}}
 if(request||now-lastFetch<60000||now-lastFetch<300000&&progress-lastDistance<5)return;
 const samples=C.ahead(points,cum,index,speed);if(!samples.length)return;
 const id=epoch,ac=new AbortController();request=ac;lastFetch=now;lastDistance=progress;
 const timer=setTimeout(()=>ac.abort(),15000);
 status('天気通知：前方予報を確認中');
 Promise.all(samples.map(s=>client.get(s.point,{signal:ac.signal}).catch(()=>null))).then(data=>{
  if(id!==epoch||!active||!enabled||request!==ac)return;
  if(ac.signal.aborted||!data.some(Boolean)){cache=null;status('天気通知：予報取得不可');return}
  cache={samples,data,at:Date.now()};status('天気通知：前方予報確認済み（参考）');
 }).finally(()=>{clearTimeout(timer);if(request===ac)request=null});
}
root.BNaviWeatherAlert={bind,start,stop,setEnabled,suspend,tick};
})(window);
