/* 15.6.3: normal-guide adapter and pre-departure preview controller. */
(function(root){'use strict';
const W=root.BNaviWeather||(typeof require==='function'?require('./weather-core.js'):null);
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
const A=root.BNaviWeatherAvoid||(typeof require==='function'?require('./weather-avoid.js'):null);
function neutralProfile(vehicle,mode,tuning){
 if(![0,1,2].includes(vehicle)||![0,1,2,3].includes(mode)||mode===3&&vehicle!==2)throw Error('車種・走行条件を確認できません');
 const motorway=vehicle===2&&(mode===3||tuning?.allowMotorway===true),toll=vehicle===2&&(mode===3||tuning?.allowToll===true);
 return {vehicle,mode:1,tuning:motorway||toll?{allowMotorway:motorway,allowToll:toll}:null};
}
function orderedStops(points,stops,tolerance=300){
 if(!Array.isArray(points)||points.length<2||!points.every(W.valid)||!Array.isArray(stops)||stops.length<2||!stops.every(W.valid))return false;
 if(R.km(points[0],stops[0])*1000>tolerance||R.km(points.at(-1),stops.at(-1))*1000>tolerance)return false;
 let j=0,frac=0;
 for(const p of stops.slice(1,-1)){let found=false;const sy=111195,sx=111320*Math.cos(p[0]*Math.PI/180);
  for(;j<points.length-1;j++,frac=0){const a=points[j],b=points[j+1],ax=(a[1]-p[1])*sx,ay=(a[0]-p[0])*sy,dx=(b[1]-a[1])*sx,dy=(b[0]-a[0])*sy,n=dx*dx+dy*dy,t=Math.max(frac,Math.min(1,n?-(ax*dx+ay*dy)/n:0));
   if(Math.hypot(ax+t*dx,ay+t*dy)<=tolerance){frac=t;found=true;break}}
  if(!found)return false;
 }
 return true;
}
async function searchGuide({baseline,stops,profile,depart,averageKmh=35,client,routeQuery,current,onProgress,signal}){
 if(baseline?.sections?.length!==1||baseline.sections[0].type!=='road'||!orderedStops(baseline.sections[0].points,stops)||typeof routeQuery!=='function')throw Error('確定ルートと指定地点が一致しません。先に通常ルートを再計算してください。');
 return A.search({baseline,stops,depart,averageKmh,client,current,onProgress,signal,
  query:async(option)=>{const r=await routeQuery(stops,profile,{alternativeIndex:option.alternativeIndex,nogos:option.stageNogos.filter(n=>n.stageIndex===0).map(({point,radius})=>({point,radius})),reviewArrival:false});if(!r?.track?.points||typeof r.gpx!=='string'||!r.gpx||r.arrivalReview)throw Error('候補の走行GPXを確認できません');return {sections:[{type:'road',points:r.track.points,gpx:r.gpx,label:'雨雲回避ルート',color:'#348b66',width:5}],mainGpx:r.gpx,profile}},
  validate:r=>orderedStops(r.sections[0].points,stops)});
}
function bind({getContext,isCurrent,routeQuery,apply,restore,redraw,client,confirmSearch=()=>true,confirmApply=()=>true,confirmRestore=()=>true,search=(ctx,options)=>searchGuide({...ctx,...options})}){
 const $=id=>document.getElementById(id),button=$('map-rain-avoid'),panel=$('map-rain-avoid-result'),status=$('map-rain-avoid-status'),adopt=$('map-rain-avoid-adopt'),back=$('map-rain-avoid-restore'),cancel=$('map-rain-avoid-cancel');
 if(!button||!panel||!status||!adopt||!back||!cancel)return null;
 let task=null,preview=null,saved=null;
 const radar=()=>root.BNaviWeatherMap?.isRadarOn()===true;
 const say=s=>{status.textContent=s;status.hidden=!s||!radar()};
 const valid=c=>!!c&&radar()&&isCurrent(c);
 function sync(){if(preview&&!valid(preview.context))preview=null;if(saved&&!isCurrent(saved.active))saved=null;panel.hidden=!radar()||!preview&&!saved&&!task;adopt.hidden=!preview;back.hidden=!saved;cancel.hidden=!task&&!preview;button.disabled=!!task;button.textContent=task?'☂ 比較中…':'☂ 雨雲回避'}
 function cancelSearch(){const old=task;task=null;old?.controller.abort();preview=null;say('');sync();redraw()}
 async function run(){if(!radar()||task)return;preview=null;sync();redraw();let ctx;try{ctx=getContext()}catch(e){say(String(e.message||e));return}
  if(!valid(ctx)){say('現在の経路を確認してください。');return}if(!confirmSearch(ctx)||!valid(ctx))return;
  const controller=new AbortController(),job={context:ctx,controller};task=job;sync();say('雨雲回避：通過時刻の降雨予報を確認中');
  const limit=setTimeout(()=>controller.abort(),120000);
  const abort=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('雨雲回避検索を中止しました。元の経路を保持します。')),{once:true}));
  try{const out=await Promise.race([search(ctx,{depart:R.jst(Date.now()),averageKmh:ctx.averageKmh,client,routeQuery,current:()=>task===job&&valid(ctx),signal:controller.signal,onProgress:p=>{if(task===job&&valid(ctx))say(p.message)}}),abort]);
   if(task!==job||!valid(ctx))return;
   if(out.improved){preview={context:ctx,out};say('降雨予測 約'+out.base.wetKm.toFixed(1)+'→'+out.best.wetKm.toFixed(1)+'km ／ 距離 '+out.base.totalKm.toFixed(1)+'→'+out.best.totalKm.toFixed(1)+'km。緑の候補を確認して採用してください。')}
   else say(out.reason+'（通過時刻の概算）');
  }catch(e){if(task===job&&radar())say(String(e.message||e))}finally{clearTimeout(limit);if(task===job){task=null;sync();redraw()}}
 }
 adopt.addEventListener('click',()=>{if(!preview||!valid(preview.context)){cancelSearch();return}const p=preview;if(!confirmApply(p.context)||!valid(p.context))return;preview=null;try{const original=saved&&saved.active?.kind===p.context.kind&&isCurrent(saved.active)?saved.original:p.context;const active=apply(p.context,p.out.route);saved={original,active};say(p.context.kind==='live'?'一時回避を採用。元の道路へ合流します。停車位置が変わる前なら復帰できます。':'雨雲回避候補を採用。元の経路に戻せます（出発前・経路変更前）。')}catch(e){say(String(e.message||e))}sync();redraw()});
 back.addEventListener('click',()=>{if(!saved||!valid(saved.active)){saved=null;sync();return}if(!confirmRestore(saved.active)||!valid(saved.active))return;try{restore(saved.original);saved=null;preview=null;say('元の経路に戻しました。')}catch(e){say(String(e.message||e))}sync();redraw()});
 cancel.addEventListener('click',cancelSearch);
 root.BNaviWeatherMap?.registerRainAvoid(run);
 const refresh=()=>{if(task&&!valid(task.context)){cancelSearch();return}if(preview&&!valid(preview.context)){preview=null;say('');sync();redraw();return}sync()};
 new MutationObserver(()=>{refresh();redraw()}).observe($('map-rain-avoid-row'),{attributes:true,attributeFilter:['hidden']});
 return {refresh,paths:()=>{refresh();return preview?preview.out.route.sections.map(s=>({...s,color:'#348b66',width:6,dash:'10 5'})):[]}};
}
const api={neutralProfile,orderedStops,searchGuide,bind};root.BNaviRainGuide=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
