/* 16.5: compact, read-only junction information inside existing navigation HUD. */
(function(root){'use strict';
const J=root.BNaviLaneJunction||(typeof require==='function'?require('./lane-junction-core.js'):null);
const D=root.BNaviLaneData||(typeof require==='function'?require('./lane-data.js'):null);
const R=root.BNaviLaneRules||(typeof require==='function'?require('./lane-rules-core.js'):null);
const V=root.BNaviLaneVoice||(typeof require==='function'?require('./lane-voice.js'):null);
const SHOW=500,REFRESH=120000,MAX_FIX_AGE=10000;
const directions={left:'左折',through:'直進',right:'右折',unknown:'方向不明'};
const symbols={left:'↰',slight_left:'↖',sharp_left:'↰',through:'↑',right:'↱',slight_right:'↗',sharp_right:'↱',reverse:'↶',merge_to_left:'↖',merge_to_right:'↗'};
function model(candidate,rules,source){
 if(!candidate||!Number.isFinite(candidate.distanceMeters)||candidate.distanceMeters<5||candidate.distanceMeters>SHOW)return null;
 const lanes=(rules.lanes||[]).map(l=>({index:l.index,arrows:l.turns?.map(t=>symbols[t]||'?').join(' ')||'?',label:l.access==='restricted'?'制限':l.access==='special-use'?'専用等':l.turns?l.turns.map(t=>directions[t]||t.replace('slight_','').replace('sharp_','')).map(t=>directions[t]||t).join('・'):'不明',match:rules.compatible?.includes(l.index)===true,restricted:['restricted','special-use'].includes(l.access)}));
 // A map hint is not a recommended lane or permission; do not use green.
 const changes=(rules.boundaries||[]).flatMap(b=>[b.leftToRight===false?b.leftLane+'→'+b.rightLane:null,b.rightToLeft===false?b.rightLane+'→'+b.leftLane:null].filter(Boolean));
 const note=rules.issues?.includes('moped-right-turn-unresolved')&&rules.state!=='restricted'?'原付の右折方法は現地標識を確認（車線誘導なし）':rules.state==='restricted'?'地図に経路方向の規制情報あり。現地標識を確認':!lanes.length?'車線情報不明':rules.state==='reference'?'青枠は地図の矢印と経路方向の一致のみ':'車線情報は参考・通行条件未確認';
 return {distance:Math.ceil(candidate.distanceMeters/10)*10,direction:directions[candidate.maneuver]||directions.unknown,lanes,changes,note,source:'OSM '+(source?.dataAt||'').slice(0,10)+'・現地標識優先',state:rules.state};
}
function render(panel,view){
 if(!panel)return;
 if(!view){panel.hidden=true;panel.replaceChildren();return}
 const doc=panel.ownerDocument,make=(tag,cls,text,parent=panel)=>{const e=doc.createElement(tag);e.className=cls;e.textContent=text;parent.append(e);return e};
 panel.replaceChildren();panel.hidden=false;
 make('div','lane-panel-title',view.distance+'m先　'+view.direction+'　車線情報');
 if(view.lanes.length&&view.lanes.length<=8){const row=make('div','lane-panel-row','');row.style.gridTemplateColumns='repeat('+view.lanes.length+',minmax(0,1fr))';
 for(const l of view.lanes){const cell=make('div','lane-panel-cell'+(l.match?' lane-match':'')+(l.restricted?' lane-restricted':''),'',row);cell.setAttribute('aria-label','左から'+l.index+'車線 '+l.label);make('span','lane-panel-arrow',l.arrows,cell);make('span','lane-panel-label',l.index+' '+(l.restricted?l.label:''),cell)}}
 else if(view.lanes.length)make('div','lane-panel-note',view.lanes.length+'車線（詳細表示対象外）');
 if(view.changes.length)make('div','lane-panel-note','地図上の進路変更制限：'+view.changes.slice(0,8).join('・')+' 禁止'+(view.changes.length>8?' ほか':''));
 make('div','lane-panel-note',view.note);make('div','lane-panel-source',view.source);
}
function create({client,getSnapshot,display,announce=()=>false,now=()=>Date.now()}){
 const voice=V.createGate({now,announce});
 let routeRef=null,routeKey=null,route=null,signature=null,pending=null,data=null,loadedAt=0,lastView=null;
 const show=v=>{const k=v?JSON.stringify(v):null;if(k!==lastView){lastView=k;display(v)}};
 const cancel=()=>{pending?.controller.abort();pending=null;data=null;loadedAt=0;signature=null;show(null)};
 const clear=()=>{cancel();routeRef=null;routeKey=null;route=null};
 function context(){
  const s=getSnapshot();if(!s||s.blocked||!Array.isArray(s.points)||s.points.length<2||!Number.isFinite(s.fixAt)||now()-s.fixAt>MAX_FIX_AGE||now()-s.fixAt<0)return null;
  if(routeRef!==s.points||routeKey!==s.routeKey){clear();routeRef=s.points;routeKey=s.routeKey;try{route=J.prepare(s.points)}catch{return null}}
  if(!route)return null;const fix=s.fix;let keys;try{keys=D.corridor(route,fix)}catch{return null}if(!keys.length)return null;
  return {s,fix,keys,signature:keys.join('|')};
 }
 function draw(c,allowVoice=false){
  if(!data||!data.sources?.osm?.complete||data.sources.osm.state!=='ready'){show(null);return}
  const at=Date.parse(data.sources.osm.dataAt);if(!Number.isFinite(at)||now()-at>30*86400000){show(null);return}
  const candidates=J.ahead(route,data.junctions,c.fix);
  const candidate=candidates[0];if(!candidate||candidate.distanceMeters>SHOW){show(null);return}
  const junction=data.junctions.find(j=>j.id===candidate.junctionId);
  try{const rules=R.analyze(candidate,junction,{vehicle:c.s.vehicle??null,jartic:data.regulations||[],sourceStatus:data.sources.osm});show(model(candidate,rules,data.sources.osm));if(allowVoice)voice.tick({candidate,rules,vehicle:c.s.vehicle,routeKey:c.s.voiceRouteKey??c.s.routeKey,enabled:c.s.voiceEnabled===true,turnMeters:c.s.turnMeters,blocked:c.s.voiceBlocked===true})}catch{show(null)}
 }
 function tick(){
  if(!client){clear();return}
  const c=context();if(!c){clear();return}
  if(signature!==c.signature){cancel();signature=c.signature}
  draw(c,true);
  if(pending||loadedAt&&now()-loadedAt<REFRESH)return;
  const task={controller:new AbortController(),route:routeRef,signature};pending=task;
  const prepared=route;Promise.resolve().then(()=>client.load(prepared,c.fix,{signal:task.controller.signal})).then(result=>{
   if(pending!==task)return;pending=null;loadedAt=now();const next=context();if(!next||routeRef!==task.route||signature!==task.signature||next.signature!==task.signature){clear();return}
   data=result;draw(next);
  }).catch(()=>{if(pending===task){pending=null;data=null;loadedAt=now();show(null)}});
 }
 // State invalidation never starts network work; useful during pause/bridge/route changes.
 function invalidate(){if(!client){clear();return}const c=context();if(!c||signature!==c.signature){clear();return}draw(c)}
 return {tick,clear,invalidate,resetVoice:voice.reset};
}
function bind({getSnapshot,client=null,base=null,announce=()=>false}){
 const panel=document.getElementById('lane-guidance-panel');if(!panel)return null;
 if(!client&&base){try{client=D.createClient({base,storage:D.cacheStorage(base),online:()=>navigator.onLine!==false})}catch{}}
 const c=create({client,getSnapshot,display:v=>render(panel,v),announce});
 if(client){let timer=setInterval(()=>c.invalidate(),1000);root.addEventListener('pagehide',()=>{clearInterval(timer);timer=null;c.clear()});root.addEventListener('pageshow',()=>{if(timer===null)timer=setInterval(()=>c.invalidate(),1000)});new MutationObserver(()=>c.invalidate()).observe(document.body,{attributes:true,attributeFilter:['class']});}
 return c;
}
const api={model,render,create,bind};root.BNaviLanePanel=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
