/* Read-only weather panel, no navigation state writes or GPS watcher. */
(function(root){'use strict';
function bind({getLocation,getCenter,getMarkers,isBusy=()=>false}){
 const $=id=>document.getElementById(id),button=$('weather-toggle'),panel=$('weather-panel');if(!button||!panel)return;
 const C=root.BNaviWeather,client=C.createClient((...a)=>fetch(...a));let token=0,controller=null,opened=false;
 root.BNaviWeatherMap?.bind();
 const select=$('weather-point'),status=$('weather-status'),content=$('weather-result');
 function cancel(){token++;controller?.abort();controller=null}
 function points(){const list=[{id:'center',label:'地図の中心',point:getCenter()},{id:'gps',label:'現在地',point:getLocation()}];getMarkers().forEach((m,i)=>list.push({id:'p'+i,label:m.label,point:m.point}));return list}
 function refreshChoices(){const previous=select.value;select.replaceChildren();for(const p of points()){const o=document.createElement('option');o.value=p.id;o.textContent=p.label;select.append(o)}if([...select.options].some(o=>o.value===previous))select.value=previous;else select.value=C.valid(getLocation())?'gps':'center'}
 function close(){opened=false;cancel();root.BNaviWeatherMap?.setEnabled(false);panel.hidden=true;button.setAttribute('aria-pressed','false');button.classList.remove('weather-on');status.textContent='';content.replaceChildren()}
 function render(data,label){content.replaceChildren();const c=data.current,el=(tag,t,parent=content)=>{const n=document.createElement(tag);n.textContent=t;parent.append(n);return n};el('strong',label+'：'+C.weather(c.weather_code)+' '+C.fmt(c.temperature_2m,'℃'));el('p','体感 '+C.fmt(c.apparent_temperature,'℃')+' ／ 降水確率 '+C.fmt(c.precipitation_probability,'%')+' ／ 風 '+C.fmt(c.wind_speed_10m,'m/s')+' ／ 突風 '+C.fmt(c.wind_gusts_10m,'m/s'));el('small','予報基準時刻 '+c.time.replace('T',' ')+'（日本時間）・取得 '+new Date(data.fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}));
 const table=el('table','');const head=el('tr','',table);for(const t of ['時刻','天気','気温','降水確率','雨量','風／突風'])el('th',t,head);
 for(const h of data.hours.slice(0,24)){const tr=el('tr','',table);for(const t of [h.time.slice(5).replace('T',' '),C.weather(h.weather_code),C.fmt(h.temperature_2m,'℃'),C.fmt(h.precipitation_probability,'%'),C.fmt(h.precipitation,'mm'),C.fmt(h.wind_speed_10m,'')+'／'+C.fmt(h.wind_gusts_10m,'m/s')])el('td',t,tr)}
 }
 async function load(force=false){cancel();if(!opened)return;const id=token;const request=new AbortController();controller=request;const signal=request.signal;const item=points().find(p=>p.id===select.value);content.replaceChildren();if(!item){status.textContent='地点を選び直してください。';return}status.textContent='天気を取得中…';try{let p=item.point;if(item.id==='gps'&&!C.valid(p)){if(!navigator.geolocation)throw Error('現在地を取得できません');p=await new Promise((ok,fail)=>navigator.geolocation.getCurrentPosition(x=>ok([x.coords.latitude,x.coords.longitude]),()=>fail(Error('現在地を取得できません。位置情報の許可を確認してください。')),{timeout:10000,maximumAge:60000,enableHighAccuracy:false}));if(!opened||id!==token)return}if(!C.valid(p))throw Error('地点を確認できません');const timer=setTimeout(()=>request.abort(),15000);let data;try{data=await client.get(p,{signal,force})}finally{clearTimeout(timer)}if(!opened||id!==token)return;render(data,item.label);status.textContent='地点予報（参考情報）';}catch(e){if(opened&&id===token)status.textContent=signal.aborted?'天気取得がタイムアウトしました。再取得してください。':String(e.message||e)}}
 button.addEventListener('click',()=>{if(opened){close();return}if(isBusy())return;opened=true;panel.hidden=false;root.BNaviWeatherMap?.setEnabled(true);button.setAttribute('aria-pressed','true');button.classList.add('weather-on');refreshChoices();load()});
 $('weather-close').addEventListener('click',close);select.addEventListener('change',()=>load());$('weather-refresh').addEventListener('click',()=>{refreshChoices();load(true)});document.addEventListener('keydown',e=>{if(opened&&e.key==='Escape'){close();button.focus()}});new MutationObserver(()=>{if(opened&&isBusy())close()}).observe(document.body,{attributes:true,attributeFilter:['class']});return {close};
}
root.BNaviWeatherUI={bind};
})(window);
