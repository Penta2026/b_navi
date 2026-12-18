/* B_Navi PC PWA: local interactive map + original Android-derived Java BRouter API.
 * Map tiles are visual only; they never decide vehicle permissions or routing.
 * Bridge reference and Kanmon push-walk lines MUST NOT be exported as riding GPX.
 */
'use strict';
const $=id=>document.getElementById(id);
const ROUTE_POLICIES=['ビギナー：狭い道と曲がりを抑え、走りやすい道を優先。','一般：適度な道幅と連続性を重視し、登録済み信号を強めに回避。','探索：市街地は走りやすい裏道、郊外は緑や水辺の近さを推定評価。','ファストトラベル：高速・有料道路を優先（126cc以上のみ）。'];
const MODES=[['ビギナー','一般','探索'],['ビギナー','一般','探索'],['ビギナー','一般','探索','ファストトラベル（高速・有料優先）']];
// Incrementing this generation invalidates any route calculation still in flight.
let routePlanVersion=0;
const state={shimanamiPlanPoints:[],shimanamiWebBuilt:false,navActive:false,navPaused:false,finishing:false,rerouting:false,targetIndex:0,activeTargets:[],arrivalPolicy:null,offRoutePolicy:null,motionGate:null,lastRerouteError:-Infinity,followGps:true,heading:{heading:null,at:-Infinity},orientation:'north',pick:'start',via:[],routes:[],currentGpx:null,location:null,watchId:null,routeType:null,gpsPoints:[],lastInputHash:'',turnCues:[],demoTimer:null,demoIndex:0,digDemo:false,demoPaused:false,demoTrack:null,demoDistance:0,saidCues:new Set(),cumKm:[],islandLegs:[],islandIndex:0,awaitingBridge:false,gpsAccuracy:Infinity,shimanamiBigMode:false,manualDetour:null,manualDetourLegIndex:null,biwakoBridgeActive:false};
// Temporary alternatives for ONE journey. This deliberately does not affect
// the last saved navigation GPX; visual overlays never carry navigation cues.
let routeComparisonHistory=[];
let routeComparisonActiveId=null;
let routeComparisonCounter=0;
let routeComparisonRecordedVersion=-1;
let routeComparisonVersion=0;
let routeComparisonPathCache=null;
// A single tap is for map inspection only: it must never move S, G, or waypoints.
// Coordinates are committed through the long-press action menu (or explicit search/favorite/edit).
const map=new BNaviMapCore.MapCore($('map-container'),$('tile-layer'),$('map-overlay'),$('path-layer'),$('point-layer'),$('gps-layer'),null);
// The regional PMTiles basemap is a presentation layer only; all navigation stays here.
window.__bnaviMapCore=map;
// Basemap is calm-only for both route planning and live guidance.
// Ignore previously saved 'standard' preferences, without erasing any user data.
document.body.dataset.mapStyle='simple';

// The existing search/favorites action dialog is also used for a map long-press.
map.onLongPress=point=>window.BNaviSelectMapPoint?.(point);

// Rotation follows Android vf1: GPS bearing above 2m/s, at most ~1.2s updates,
// hold the previous trustworthy direction at a standstill. Button shows NEXT action.
function updateOrientationButton(){const btn=$('orientation-toggle');btn.textContent=state.orientation==='north'?'進行方向':'北を上';btn.setAttribute('aria-pressed',String(state.orientation==='head'));btn.setAttribute('aria-label',state.orientation==='north'?'進行方向を上にする':'北を上にする');}
function setOrientationMode(mode){state.orientation=mode==='head'?'head':'north';updateOrientationButton();map.setBearing(BNaviHeading.mapBearing(state.orientation,state.heading.heading));}
function updateHeadingFromPosition(pos){state.heading=BNaviHeading.acceptFix(state.heading,pos,performance.now());map.setGpsHeading(state.heading.heading);if(state.orientation==='head'&&Number.isFinite(state.heading.heading))map.setBearing(BNaviHeading.mapBearing('head',state.heading.heading));}
function receiveUserRotation(){state.orientation='manual';updateOrientationButton();}
map.onManualRotate=receiveUserRotation;map.onUserPan=()=>{state.followGps=false;};
$('orientation-toggle').addEventListener('click',()=>{setOrientationMode(state.orientation==='head'?'north':'head');if(state.orientation==='head'&&!Number.isFinite(state.heading.heading))showGpsMessage('進行方位を待っています。走行中にGPSから取得したら上向きに回します。',3300);});
updateOrientationButton();

// Presentation only: actionable error summaries; original service details stay available.
function userRouteError(message){
 const raw=String(message||'');
 const retry=/30分以内/.test(raw)?' 30分以内に同じ条件で再計算できます。':'';
 if(/ディグ未検証です/.test(raw))return raw.replace(/ディグ未検証です/g,'ディグでは計算できません');
 if(/計算起終点が指定位置と一致しません/.test(raw))return '指定した地点と道路が離れています。地図で道路上の地点を選び直してください。'+retry;
 if(/watchdog|HTTP (?:403|429|502|503)|通信を一時停止中|通信エラー|Failed to fetch|network error|timeout/i.test(raw))return 'ルート計算サービスに一時的に接続できません。少し時間を空けて再計算してください。'+retry;
 if(/一般BRF|BRF不一致|BRF識別|HTTP \d{3}|Overpass/i.test(raw))return 'ルート計算を完了できませんでした。少し時間を空けて再計算してください。'+retry;
 return raw;
}
function showRouteStatus(id,message,error=false){
 const raw=String(message??''),brief=error?userRouteError(raw):raw,detail=$(id+'-detail'),text=$(id+'-detail-text');
 $(id).textContent=brief;
 if(detail&&text){detail.hidden=brief===raw;detail.open=false;text.textContent=detail.hidden?'':raw;}
}
function setMessage(message,error=false){showRouteStatus('message',message,error);$('message').classList.toggle('error',error);}
function setPick(kind){state.pick=kind;for(const btn of document.querySelectorAll('.pick'))btn.classList.toggle('active',btn.dataset.pick===kind);$('map-hint').textContent='地図を長押しし、表示されたメニューから地点を登録（PCは右クリック）';}
const placeLabels={};
function rememberPlaceLabel(coord,name){if(coord&&name){placeLabels[coord]=String(name).slice(0,100);try{localStorage.setItem('bnavi.placeLabels.v1',JSON.stringify(placeLabels))}catch{}}updatePointSummaries();}
function pointLabel(coord){return placeLabels[coord]||'地図で指定した地点';}
function updatePointSummaries(){const dig=window.BNaviJourneyMode?.isDig();if(dig)$('goal').value=$('start').value;for(const [id,title,mark] of [['start',dig?'拠点（出発・帰着）':'出発地','●'],['goal','目的地','◆']]){const el=$(id+'-summary');if(el)el.textContent=mark+' '+title+'：'+($(id).value.trim()?pointLabel($(id).value.trim()):'未設定');}window.BNaviJourneyMode?.updateInputStatus?.();}
try{Object.assign(placeLabels,JSON.parse(localStorage.getItem('bnavi.placeLabels.v1')||'{}'))}catch{}
function fmt(p){return `${Number(p[0]).toFixed(6)},${Number(p[1]).toFixed(6)}`;}
function parsePoint(s){const arr=s.trim().split(',').map(x=>Number(x.trim()));if(arr.length!==2||!arr.every(Number.isFinite)||arr[0]<20||arr[0]>46||arr[1]<122||arr[1]>154)throw new Error('地点は「緯度,経度」で入力してね（日本国内の座標）。');return arr;}
function inputPoint(id){return $(id).value.trim()?parsePoint($(id).value):null;}
let customEnabled=false; // legacy 3 sliders: never shown as a new-route option
let routePreferences=BNaviRouteTuning.normalizePreferences(null);
let biwakoBridgeSelected=false;
const OLD_STYLE_MIGRATION=Object.freeze({
 scenic:{view:'scenic'},efficient:{ride:'efficient'},backroad:{backroad:true},cruise:{ride:'cruise'}
});
const VIEW_NAMES=Object.freeze({normal:'そのまま',scenic:'景観優先',distance:'距離優先'});
const RIDE_NAMES=Object.freeze({normal:'そのまま',cruise:'快走優先',efficient:'効率優先'});
const CRUISE_WIDTH_NAMES=Object.freeze({standard:'',two:'2車線優先',onehalf:'1.5車線以上優先',one:'1車線も許容'});
function selectedBaseMode(){const value=Number($('mode').value);return Number.isInteger(value)?value:1;}
function routingMode(){return customEnabled?1:selectedBaseMode();}
function isFastTravelMode(){return selectedBaseMode()===3;}
function currentPreferences(){return BNaviRouteTuning.normalizePreferences(isFastTravelMode()?null:routePreferences);}
function preferencesActive(){return !customEnabled&&selectedBaseMode()<=2;}
function updateCustomRouteUI(){
 if(isFastTravelMode())routePreferences=BNaviRouteTuning.normalizePreferences(null);
 const note=$('fasttravel-standard-note');if(note)note.hidden=!isFastTravelMode();
 const panel=$('custom-route-panel'),p=currentPreferences();
 if(panel)panel.hidden=!preferencesActive();
 for(const input of document.querySelectorAll('input[name="route-view"]'))input.checked=input.value===p.view;
 for(const input of document.querySelectorAll('input[name="route-ride"]'))input.checked=input.value===p.ride;
 $('cruise-width-options').hidden=p.ride!=='cruise';
 $('cruise-width-select').value=p.cruiseWidth;
 $('route-backroad').checked=p.backroad;
 $('route-coast').checked=p.coast;
 $('route-signal-ultra').checked=p.signalUltra;
 $('route-signal-ultra').disabled=selectedBaseMode()===3; // fast-travel uses a separate kinematic signal model
 $('route-biwako-bridge').checked=biwakoBridgeSelected;
 if(document.getElementById('route-preference-toggle'))updateRoutePreferenceCollapseUI();
}
function preferenceSummary(){
 const p=currentPreferences(),parts=[];
 if(p.view!=='normal')parts.push(VIEW_NAMES[p.view]);
 if(p.ride!=='normal')parts.push(RIDE_NAMES[p.ride]);
 if(p.ride==='cruise'&&p.cruiseWidth!=='standard')parts.push(CRUISE_WIDTH_NAMES[p.cruiseWidth]);
 if(p.backroad)parts.push('裏道優先');
 if(p.coast)parts.push('海沿い経由');
 if(p.signalUltra&&selectedBaseMode()!==3)parts.push('信号超回避');
 if(biwakoBridgeSelected)parts.push('琵琶湖大橋を経由');
 return parts.length?parts.join(' ＋ '):'追加オプションなし';
}
function updatePolicy(){
 const el=$('route-policy');if(!el)return;
 const mode=selectedBaseMode();
 el.textContent=customEnabled?ROUTE_POLICIES[1]+' 保存済みの詳細設定を適用中。'
  :ROUTE_POLICIES[mode]+(mode>2
   ?' 高速・有料道路を優先。追加オプションなしで計算します。'
   :' 通常は道路の自然な流れを優先。信号超回避ON時だけ強い信号回避を適用。＋ '+preferenceSummary()+'。走りやすい道を優先して遠回りする場合があります。');
}
function updateModes(preferredMode){
 const i=Number($('vehicle').value),sel=$('mode'),prev=preferredMode===undefined?sel.value:String(preferredMode);
 sel.replaceChildren();
 MODES[i].forEach((m,n)=>{const o=document.createElement('option');o.value=String(n);o.textContent=m;sel.append(o);});
 sel.value=prev!==''&&MODES[i][Number(prev)]!==undefined&&prev!=='custom'?prev:'1';
 if(customEnabled)sel.value='1';
 updateCustomRouteUI();updatePolicy();
}
function chooseCustom(enabled,openPanel=false){
 // Older named tuning presets remain importable for existing saved routes.
 customEnabled=Boolean(enabled);
 if(customEnabled)$('mode').value='1';
 if(openPanel)$('route-tuning-panel').open=true;
 updateTuningUI();updateCustomRouteUI();updatePolicy();persist();
}
function updateRoutePreferenceCollapseUI(){
 const body=$('route-preference-body'),toggle=$('route-preference-toggle'),status=$('route-preference-collapsed-summary');
 const collapsed=body.hidden;
 toggle.setAttribute('aria-expanded',String(!collapsed));
 toggle.textContent=collapsed?'▾ オプションを開く':'▴ オプションをしまう';
 status.hidden=!collapsed;
 if(collapsed)status.textContent='現在の設定：'+preferenceSummary();
}
function bindRoutePreferenceToggle(){
 const body=$('route-preference-body');
 // Start collapsed on every launch; the user can expand it for this session.
 body.hidden=true;
 updateRoutePreferenceCollapseUI();
 $('route-preference-toggle').addEventListener('click',()=>{
  body.hidden=!body.hidden;
  updateRoutePreferenceCollapseUI();
  try{localStorage.setItem('bnavi.routeOptionsCollapsed.v1',body.hidden?'1':'0')}catch{}
 });
}
function bindRoutePreferenceHelp(){
 const dialog=$('route-preference-help-dialog');
 const open=$('route-preference-help-open');
 const close=$('route-preference-help-close');
 open.addEventListener('click',()=>{
  if(!dialog.open)dialog.showModal();
 });
 close.addEventListener('click',()=>dialog.close());
 // On mobile, tapping the backdrop closes the help without changing any option.
 dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const box=dialog.getBoundingClientRect();
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dialog.close();
 });
 // Escape is handled by the native modal dialog. Focus returns to the ⓘ button.
}
function bindCustomRouteUI(){
 for(const input of document.querySelectorAll('input[name="route-view"],input[name="route-ride"]')){
  input.addEventListener('change',()=>{
   if(!input.checked)return;
   const kind=input.name==='route-view'?'view':'ride';
   routePreferences=BNaviRouteTuning.normalizePreferences({...routePreferences,[kind]:input.value});
   invalidateDisplayedRoute('好みのオプション');updateCustomRouteUI();updatePolicy();persist();
  });
 }
 $('cruise-width-select').addEventListener('change',()=>{
  routePreferences=BNaviRouteTuning.normalizePreferences({...routePreferences,cruiseWidth:$('cruise-width-select').value});
  invalidateDisplayedRoute('快走時の道幅');updateCustomRouteUI();updatePolicy();persist();
 });
 $('route-backroad').addEventListener('change',()=>{
  routePreferences=BNaviRouteTuning.normalizePreferences({...routePreferences,backroad:$('route-backroad').checked});
  invalidateDisplayedRoute('裏道優先');updateCustomRouteUI();updatePolicy();persist();
 });
 $('route-coast').addEventListener('change',()=>{
  routePreferences=BNaviRouteTuning.normalizePreferences({...routePreferences,coast:$('route-coast').checked});
  invalidateDisplayedRoute('海沿い経由');updateCustomRouteUI();updatePolicy();persist();
 });
 $('route-signal-ultra').addEventListener('change',()=>{
  routePreferences=BNaviRouteTuning.normalizePreferences({...routePreferences,signalUltra:$('route-signal-ultra').checked});
  invalidateDisplayedRoute('信号超回避');updateCustomRouteUI();updatePolicy();persist();
 });
 $('route-biwako-bridge').addEventListener('change',()=>{
  biwakoBridgeSelected=$('route-biwako-bridge').checked;
  invalidateDisplayedRoute('琵琶湖大橋経由');updateCustomRouteUI();updatePolicy();persist();
 });
 updateCustomRouteUI();
}

// Independent tuning settings for each capacity. Original general BRFs are
// transmitted byte-for-byte at 0/0/0 with no 126cc exemptions.
const TUNING_STORE='bnavi.routeTuningByVehicle.v1';
const tuningByVehicle={0:BNaviRouteTuning.normalize(null,0),1:BNaviRouteTuning.normalize(null,1),2:BNaviRouteTuning.normalize(null,2)};
function loadTuning(){try{const obj=JSON.parse(localStorage.getItem(TUNING_STORE)||'{}');for(const vehicle of [0,1,2])tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(obj?.[vehicle],vehicle);}catch{}}
function storeTuning(){try{localStorage.setItem(TUNING_STORE,JSON.stringify(tuningByVehicle))}catch{}}
function tuningNow(){const vehicle=Number($('vehicle').value);return BNaviRouteTuning.normalize(tuningByVehicle[vehicle],vehicle);}
function tuningDescription(v,vehicle){
 if(BNaviRouteTuning.isDefault(v,vehicle))return '現在：一般ルート（変更なし）';
 const values=[v.explore,v.width,v.scenic].map(x=>(x>0?'+':'')+x);
 return 'カスタム '+values.join(' / ')+(vehicle===2&&v.allowMotorway?'・高速':'')+(vehicle===2&&v.allowToll?'・有料':'');
}
function updateTuningUI(){
 const vehicle=Number($('vehicle').value),v=tuningNow();
 for(const [key,id] of [['explore','tune-explore'],['width','tune-width'],['scenic','tune-scenic']]){
  $(id).value=String(v[key]);$(id+'-value').textContent=v[key]===0?'基準 0':(v[key]>0?'+':'')+v[key];
 }
 $('tune-big-options').hidden=vehicle!==2;
 $('tune-motorway').checked=v.allowMotorway;$('tune-toll').checked=v.allowToll;
 $('tuning-enabled').checked=customEnabled;
 $('tuning-tag').textContent=customEnabled?'ON：一般を調整':'OFF';
 $('route-tuning-panel').dataset.active=String(customEnabled);
 $('tuning-status').textContent=customEnabled?tuningDescription(v,vehicle):'カスタマイズOFF（調整値は保持）';
 $('tuning-reset').disabled=BNaviRouteTuning.isDefault(v,vehicle);
}
function bindTuning(){
 loadTuning();updateTuningUI();
 $('tuning-enabled').addEventListener('change',()=>chooseCustom($('tuning-enabled').checked));
 for(const [key,id] of [['explore','tune-explore'],['width','tune-width'],['scenic','tune-scenic']]){
   $(id).addEventListener('input',()=>{const vehicle=Number($('vehicle').value);tuningByVehicle[vehicle][key]=BNaviRouteTuning.normalize({[key]:Number($(id).value)},vehicle)[key];storeTuning();chooseCustom(true);});
 }
 for(const [key,id] of [['allowMotorway','tune-motorway'],['allowToll','tune-toll']]){
   $(id).addEventListener('change',()=>{const vehicle=Number($('vehicle').value);if(vehicle!==2)return;tuningByVehicle[vehicle][key]=$(id).checked;storeTuning();chooseCustom(true);});
 }
 $('tuning-reset').addEventListener('click',()=>{const vehicle=Number($('vehicle').value);tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(null,vehicle);storeTuning();updateTuningUI();});
}
// Named presets are separate from the autosaved per-vehicle editing state.
// Loading a preset only changes UI/routing preferences: it does not silently
// replace a planned route, the active navigation, or a recorded GPX track.
let savedRoutePresets=[];
function persistPresets(next){localStorage.setItem(BNaviRoutePresets.KEY,BNaviRoutePresets.pack(next));savedRoutePresets=next;}
function presetStatus(message,error=false){const el=$('preset-status');el.textContent=message;el.classList.toggle('error',!!error);}
function presetSelected(){return savedRoutePresets.find(x=>x.id===$('preset-select').value&&x.vehicle===Number($('vehicle').value));}
function updatePresetUI(selectId){
 const select=$('preset-select'),oldId=selectId===undefined?select.value:selectId;
 const filtered=BNaviRoutePresets.forVehicle(savedRoutePresets,Number($('vehicle').value));
 select.replaceChildren();
 const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=filtered.length?'設定を選んでね':'保存した設定はまだありません';select.append(placeholder);
 filtered.forEach(entry=>{const option=document.createElement('option');option.value=entry.id;option.textContent=entry.name;select.append(option);});
 select.value=filtered.some(x=>x.id===oldId)?oldId:'';
 $('preset-count').textContent=filtered.length+'件';
 $('preset-load').disabled=!select.value;$('preset-delete').disabled=!select.value;
}
function bindPresetUI(){
 try{savedRoutePresets=BNaviRoutePresets.read(localStorage.getItem(BNaviRoutePresets.KEY))}catch{savedRoutePresets=[]}
 updatePresetUI();
 $('preset-select').addEventListener('change',()=>{
  const selected=presetSelected();
  $('preset-load').disabled=!selected;$('preset-delete').disabled=!selected;
  if(selected){$('preset-name').value=selected.name;presetStatus(selected.name+'：選択中。読み込みボタンで調整値を反映します。');}
 });
 $('preset-save').addEventListener('click',()=>{
  try{
   const name=$('preset-name').value,vehicle=Number($('vehicle').value);
   let result;
   try{result=BNaviRoutePresets.upsert(savedRoutePresets,name,vehicle,tuningNow());}
   catch(err){
    if(err.message==='同じ名前の設定があります。'){
     if(!window.confirm('「'+BNaviRoutePresets.nameOf(name)+'」を現在の調整値で上書きする？'))return;
     result=BNaviRoutePresets.upsert(savedRoutePresets,name,vehicle,tuningNow(),{overwrite:true});
    }else throw err;
   }
   persistPresets(result.items);updatePresetUI(result.item.id);
   $('route-preset-panel').open=true;
   presetStatus('「'+result.item.name+'」を'+(result.replaced?'上書き':'保存')+'したよ。この車種でいつでも呼び出せます。');
  }catch(err){presetStatus('保存できませんでした：'+err.message,true)}
 });
 $('preset-load').addEventListener('click',()=>{
  const selected=presetSelected();if(!selected)return;
  const vehicle=Number($('vehicle').value);
  tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(selected.tuning,vehicle);storeTuning();chooseCustom(true,true);
  $('preset-name').value=selected.name;
  presetStatus('「'+selected.name+'」を読み込んだよ。「ルート検索」でこの設定を使えます。');
 });
 $('preset-delete').addEventListener('click',()=>{
  const selected=presetSelected();if(!selected)return;
  if(!window.confirm('「'+selected.name+'」を保存済み設定から削除する？（現在のスライダー値はそのまま）'))return;
  try{persistPresets(BNaviRoutePresets.remove(savedRoutePresets,selected.id));updatePresetUI('');$('preset-name').value='';presetStatus('「'+selected.name+'」を削除したよ。現在の調整値は変わっていません。');}
  catch(err){presetStatus('削除できませんでした：'+err.message,true)}
 });
 $('preset-export').addEventListener('click',()=>{
  try{
   if(!savedRoutePresets.length){presetStatus('書き出す保存済み設定がまだないよ。',true);return;}
   const data=BNaviRoutePresets.backup(savedRoutePresets),blob=new Blob([data],{type:'application/json;charset=utf-8'});
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='B_Navi_ルート設定_'+new Date().toISOString().slice(0,10)+'.json';
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   presetStatus('全車種の保存済み設定をJSONで書き出しました。');
  }catch(err){presetStatus('書き出せませんでした：'+err.message,true)}
 });
 $('preset-import').addEventListener('click',()=>$('preset-import-file').click());
 $('preset-import-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  try{
   if(file.size>200*1024)throw Error('200KB以下のJSONファイルを選んでね。');
   const merged=BNaviRoutePresets.importBackup(savedRoutePresets,await file.text());
   persistPresets(merged.items);updatePresetUI('');
   presetStatus('バックアップ読み込み：追加'+merged.added+'件、同名などでスキップ'+merged.skipped+'件。現在の調整値は変えていません。');
  }catch(err){presetStatus('読み込めませんでした：'+err.message,true)}
  finally{event.target.value='';}
 });
}
function renderVia(){const el=$('via-list');el.replaceChildren();state.via.forEach((v,i)=>{const row=document.createElement('div');row.className='via-row';const info=document.createElement('div');info.className='via-info';const label=document.createElement('strong');label.textContent=(i+1)+'. '+pointLabel(v);info.append(label);const details=document.createElement('details');details.className='coordinate-details';const summary=document.createElement('summary');summary.textContent='座標を確認・編集';details.append(summary);const input=document.createElement('input');input.setAttribute('aria-label',`経由地${i+1}の座標`);input.value=v;input.placeholder='緯度,経度';input.addEventListener('input',()=>{state.via[i]=input.value;label.textContent=(i+1)+'. '+pointLabel(input.value);refreshMap();persist();});details.append(input);info.append(details);row.append(info);for(const [sym,title,action] of [['↑','上へ',()=>swapVia(i,i-1)],['↓','下へ',()=>swapVia(i,i+1)],['×','削除',()=>{state.via.splice(i,1);renderVia();refreshMap();persist();}]]){const b=document.createElement('button');b.textContent=sym;b.type='button';b.title=title;b.setAttribute('aria-label',`経由地${i+1}を${title}`);b.disabled=(sym==='↑'&&i===0)||(sym==='↓'&&i===state.via.length-1);b.addEventListener('click',action);row.append(b);}el.append(row);});$('via-count').textContent=String(state.via.length);updatePointSummaries();}
function swapVia(a,b){if(b<0||b>=state.via.length)return;[state.via[a],state.via[b]]=[state.via[b],state.via[a]];renderVia();refreshMap();persist();}
function routeComparisonKey(){
 return BNaviRouteCompare.key({start:$('start').value,goal:$('goal').value,vehicle:$('vehicle').value});
}
function routeComparisonLabel(){
 const vehicle=Number($('vehicle').value);
 const name=MODES[vehicle]?.[state.activeRoutingMode]||'一般';
 const p=currentPreferences();
 const opts=[];
 if(p.view!=='normal')opts.push(VIEW_NAMES[p.view]);
 if(p.ride!=='normal')opts.push(RIDE_NAMES[p.ride]);
 if(p.ride==='cruise'&&p.cruiseWidth!=='standard')opts.push(CRUISE_WIDTH_NAMES[p.cruiseWidth]);
 if(p.backroad)opts.push('裏道');
 if(p.coast)opts.push('海沿い');
 if(p.signalUltra)opts.push('信号超回避');
 if(biwakoBridgeSelected)opts.push('琵琶湖大橋');
 if(customEnabled)opts.push('詳細調整');
 if(state.via.length)opts.push('経由'+state.via.length+'件');
 return name+(opts.length?'・'+opts.join('＋'):'');
}
function rememberComparedRoute(version=null){
 if(version!==null&&routeComparisonRecordedVersion===version)return;
 if(state.routeType!=='normal'||!state.currentGpx||
   !state.routes.some(x=>x.type==='road'&&x.points?.length>1))return;
 const status=$('route-compare-status');
 try{
  if(typeof BNaviRouteCompare==='undefined')throw Error('ルート比較モジュールが読み込まれていません');
  const start=$('start').value.trim(),goal=$('goal').value.trim();
  if(!start||!goal)throw Error('出発地・目的地の座標が未設定です');
  const vehicle=Number($('vehicle').value),mode=state.activeRoutingMode;
  const sections=offlinePayload().sections;
  // Map paths are simplified for rendering. Save the ORIGINAL unsampled
  // navigation track so GPX turn offsets still match after adopting a route.
  if(sections[0]?.type==='road'&&state.gpsPoints?.length>1)
   sections[0]={...sections[0],points:state.gpsPoints.map(p=>p.slice())};
  const entry={
   id:'comparison-'+(++routeComparisonCounter),type:'normal',
   start,goal,vehicle,mode,via:state.via.slice(),
   preferences:currentPreferences(),customEnabled,
   editTuning:tuningNow(),tuning:BNaviRouteTuning.normalize(state.activeRouteTuning,vehicle),
   customRouting:state.customRouting,biwakoBridge:biwakoBridgeSelected,
   sections,mainGpx:state.currentGpx,
   distanceKm:sections.filter(x=>x.type==='road').reduce((sum,x)=>sum+distance(x.points),0),
   label:routeComparisonLabel(),createdAt:new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}),
   color:BNaviRouteCompare.COLORS[(routeComparisonCounter-1)%BNaviRouteCompare.COLORS.length]
  };
  if(!BNaviRouteCompare.valid(entry))throw Error('比較用の道路座標を保存できません');
  const updated=BNaviRouteCompare.insert(routeComparisonHistory,entry);
  if(!updated.inserted)throw Error('比較用ルートの登録ができません');
  routeComparisonHistory=updated.entries;
  routeComparisonActiveId=entry.id;
  if(version!==null)routeComparisonRecordedVersion=version;
  routeComparisonVersion++;
  routeComparisonPathCache=null;
  if(status)status.textContent='計算したルートを比較用に'+routeComparisonHistory.length+'件保持中。';
  renderRouteComparison();
  refreshMap();
 }catch(error){
  if(status)status.textContent='比較候補に追加できませんでした：'+String(error?.message||error);
  renderRouteComparison();
  // Comparison failure must not destroy an otherwise usable navigation route.
 }
}
function routeComparisonMapPaths(){
 const live=state.routes;
 if(state.routeType==='regional-preview'||!live.length||!$('route-compare-overlay')?.checked||routeComparisonHistory.length<2||
   BNaviRouteCompare.key(routeComparisonHistory[0])!==routeComparisonKey())return live;
 const signature=routeComparisonVersion+'|'+routeComparisonActiveId+'|'+Boolean(live.length);
 if(routeComparisonPathCache?.source===live&&routeComparisonPathCache.signature===signature)
  return routeComparisonPathCache.paths;
 const previews=BNaviRouteCompare.previewPaths(routeComparisonHistory,routeComparisonActiveId,live.length>0);
 const paths=[...previews,...live];
 routeComparisonPathCache={source:live,signature,paths};
 return paths;
}
function renderRouteComparison(){
 const panel=$('route-compare-panel'),list=$('route-compare-list'),count=$('route-compare-count');
 if(!panel||!list)return;
 panel.hidden=false;
 count.textContent=routeComparisonHistory.length+'件';
 list.replaceChildren();
 if(typeof BNaviRouteCompare==='undefined'){
  $('route-compare-status').textContent='比較プログラムを読み込めませんでした。アプリを更新してね。';
  return;
 }
 if(!routeComparisonHistory.length){
  const empty=document.createElement('p');empty.className='smallprint';
  empty.textContent='まだ候補がありません。通常ルートを検索するとここに追加されるよ。';
  list.append(empty);
 }
 const activeKey=$('start').value.trim()&&$('goal').value.trim()
  ?routeComparisonKey():routeComparisonHistory.length
   ?BNaviRouteCompare.key(routeComparisonHistory.at(-1)):null;
 const compatible=routeComparisonHistory.filter(x=>BNaviRouteCompare.key(x)===activeKey);
 const min=compatible.length?Math.min(...compatible.map(x=>x.distanceKm)):Infinity;
 $('route-compare-clear').disabled=!routeComparisonHistory.length;
 for(const row of routeComparisonHistory){
  const item=document.createElement('div');item.className='route-compare-item';
  const title=document.createElement('div');title.className='route-compare-item-title';
  const swatch=document.createElement('span');swatch.className='route-compare-swatch';swatch.style.background=routeComparisonActiveId===row.id&&state.routeType==='normal'&&state.routes.length?'#06799b':row.color;
  const name=document.createElement('strong');name.textContent=row.label;
  title.append(swatch,name);
  const kmText=document.createElement('span');kmText.className='route-compare-km';
  kmText.textContent=row.distanceKm.toFixed(1)+' km';
  const delta=BNaviRouteCompare.distanceDifference(row.distanceKm,min);
  const detail=document.createElement('div');detail.className='route-compare-detail';
  detail.textContent=(delta?delta+' ・ ':'')+row.createdAt+
   (BNaviRouteCompare.key(row)!==activeKey?' ・ 別の出発地/目的地または排気量':'');
  const button=document.createElement('button');button.type='button';
  const selected=routeComparisonActiveId===row.id&&state.routeType==='normal'&&state.routes.length>0;
  button.textContent=selected?'採用中':'このルートを採用';
  button.disabled=selected;
  button.className=selected?'secondary':'primary';
  button.addEventListener('click',()=>selectComparedRoute(row.id));
  item.append(title,kmText,detail,button);
  list.append(item);
 }
}
function clearRouteComparison(){
 routeComparisonHistory=[];routeComparisonActiveId=null;routeComparisonRecordedVersion=-1;
 routeComparisonVersion++;routeComparisonPathCache=null;
 $('route-compare-status').textContent='比較候補はまだありません。';
 renderRouteComparison();refreshMap();
}
function selectComparedRoute(id){
 if(state.navActive||freeRideInProgress()||$('calculate').disabled){
  setMessage('経路計算や走行案内が終わってから比較候補を選んでね。',true);return;
 }
 const selected=routeComparisonHistory.find(x=>x.id===id);
 if(!selected)return;
 if(selected.type!=='normal'||!selected.mainGpx||!selected.sections?.length){
  setMessage('この候補には走行GPXがないため案内ルートには切り替えられません。',true);return;
 }
 ++routePlanVersion;
 settleBigDecision(null);
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null;}
 $('vehicle').value=String(selected.vehicle);customEnabled=selected.mode!==3&&!!selected.customEnabled;
 routePreferences=BNaviRouteTuning.normalizePreferences(selected.preferences);
 biwakoBridgeSelected=!!selected.biwakoBridge;
 updateModes(selected.mode);
 tuningByVehicle[selected.vehicle]=BNaviRouteTuning.normalize(selected.editTuning,selected.vehicle);
 storeTuning();updateTuningUI();updateCustomRouteUI();updatePolicy();
 $('start').value=selected.start;$('goal').value=selected.goal;state.via=selected.via.slice();
 state.activeRoutingVehicle=selected.vehicle;state.activeRoutingMode=selected.mode;
 state.activeRouteTuning=selected.mode===3?null:BNaviRouteTuning.normalize(selected.tuning,selected.vehicle);
 state.customRouting=selected.mode!==3&&!!selected.customRouting;
 renderVia();updatePointSummaries();setPick('start');persist();
 routeComparisonActiveId=id;
 routeComparisonVersion++;routeComparisonPathCache=null;
 routeView('normal',selected.sections,selected.mainGpx,
  '比較候補を採用したよ。実際に案内するのは選択したこの1本だけです。再計算はしていません。',{keepView:true});
 state.biwakoBridgeActive=!!selected.biwakoBridge;
 renderRouteComparison();refreshMap();fitResult();
}
function bindRouteComparison(){
 const toggle=$('route-compare-overlay');
 toggle.addEventListener('change',()=>{routeComparisonVersion++;routeComparisonPathCache=null;refreshMap()});
 $('route-compare-clear').addEventListener('click',()=>{
  clearRouteComparison();
  setMessage('比較候補だけ消したよ。現在の案内ルートはそのまま残っています。');
 });
 renderRouteComparison();
}

function getMarkers(){const markers=[];try{const p=inputPoint('start');if(p)markers.push({point:p,label:window.BNaviJourneyMode?.isDig()?'拠点':'出発',symbol:window.BNaviJourneyMode?.isDig()?'B':'S',color:'#15955f'});}catch{}state.via.forEach((str,i)=>{try{markers.push({point:parsePoint(str),label:'経由'+(i+1),symbol:String((i+1)%10),color:'#df9237'});}catch{}});try{const p=window.BNaviJourneyMode?.isDig()?null:inputPoint('goal');if(p)markers.push({point:p,label:'目的地',symbol:'G',color:'#cc4f57'});}catch{}return markers;}
window.BNaviCanBrowseExploration=()=>!window.BNaviJourneyMode?.isBusy?.()&&!state.navActive&&!freeRideInProgress()&&!state.demoTimer&&!$('calculate').disabled;
window.BNaviApplyExplorationMode=on=>{if(on)state.followGps=false;refreshMap();};
function refreshMap(){
 // Free ride hides ONLY the planned route geometry, never its data or markers.
 // Preserve S/G, via, GPX and the current route for normal navigation after a ride.
 const browse=window.BNaviExplore?.isBrowsing();
 const paths=browse||document.body.classList.contains('free-ride-active')?[]:window.BNaviJourneyMode?.isDig()?(window.BNaviJourneyMode.previewPaths?.()||[]):routeComparisonMapPaths();
 const rainPreview=window.BNaviRainGuideSession?.paths?.()||[];
 map.setData(rainPreview.length?[...paths,...rainPreview]:paths,browse?[]:getMarkers(),state.location);
}
function persist(){if(window.BNaviJourneyMode?.isDig()){window.BNaviJourneyMode.saveDraft();return;}try{localStorage.setItem('bnavi.pc.v1',JSON.stringify({start:$('start').value,goal:$('goal').value,via:state.via,vehicle:$('vehicle').value,mode:$('mode').value,customEnabled,routePreferences:currentPreferences()}));}catch{}}
function restore(){try{
 const x=JSON.parse(localStorage.getItem('bnavi.pc.v1')||'null');if(!x)return;
 $('start').value=x.start||'';$('goal').value=x.goal||'';state.via=Array.isArray(x.via)?x.via.slice(0,50).map(String):[];
 $('vehicle').value=['0','1','2'].includes(x.vehicle)?x.vehicle:'1';
 // The old three-slider UI is retired. Keep its saved data intact but do
 // not silently enable a hidden legacy configuration when restoring this PWA.
 customEnabled=false;
 // Upgrade old single-style "custom" selection into independent preferences.
 routePreferences=BNaviRouteTuning.normalizePreferences(x.routePreferences ??
   (x.mode==='custom'&&OLD_STYLE_MIGRATION[x.customRouteStyle]) ?? null);
 biwakoBridgeSelected=false; // Do not restore a hidden, previously selected bridge option.
 updateModes(String(x.mode??'1'));
 if(isFastTravelMode())persist();
}catch{}}
function getRequestPoints(){if(window.BNaviJourneyMode?.isDig())return window.BNaviJourneyMode.getPoints();if(!$('start').value.trim()||!$('goal').value.trim())throw new Error('出発地と目的地は、地図の長押しメニューや検索から登録してね。');const a=[parsePoint($('start').value)];for(const text of state.via)a.push(parsePoint(text));a.push(parsePoint($('goal').value));if(a.length>52)throw new Error('地点が多すぎます。');return a;}
function gpxTurnCues(xml){const doc=new DOMParser().parseFromString(xml,'application/xml');return [...doc.getElementsByTagNameNS('*','rtept')].map(n=>{const d=n.getElementsByTagNameNS('*','desc')[0]?.textContent||'';const offsetNode=n.getElementsByTagNameNS('*','offset')[0];return {desc:d,offset:offsetNode?Number(offsetNode.textContent):NaN,lat:Number(n.getAttribute('lat')),lon:Number(n.getAttribute('lon'))};}).filter(x=>Number.isFinite(x.offset)&&Number.isFinite(x.lat)&&Number.isFinite(x.lon));}
function gpxPoints(xml){const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw new Error('GPXの解析に失敗しました');let nodes=[...doc.getElementsByTagNameNS('*','trkpt')];if(!nodes.length)nodes=[...doc.getElementsByTagNameNS('*','rtept')];const pts=nodes.map(x=>[Number(x.getAttribute('lat')),Number(x.getAttribute('lon'))]).filter(x=>x.every(Number.isFinite));if(pts.length<2)throw new Error('GPXに道路の軌跡点がありません。');return pts;}
function km(a,b){const rad=Math.PI/180,dLat=(b[0]-a[0])*rad,dLon=(b[1]-a[1])*rad;const t=Math.sin(dLat/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(dLon/2)**2;return 12742*Math.asin(Math.min(1,Math.sqrt(t)));}
function distance(pts){let sum=0;for(let i=1;i<pts.length;i++)sum+=km(pts[i-1],pts[i]);return sum;}
function sampled(pts,max=6500){if(pts.length<=max)return pts;const step=Math.ceil(pts.length/max);const a=pts.filter((_,i)=>i%step===0);if(a.at(-1)!==pts.at(-1))a.push(pts.at(-1));return a;}
function routeView(type,sections,mainGpx,msg,options={}){state.biwakoBridgeActive=false;state.manualDetour=null;state.islandLegs=[];state.islandIndex=0;state.awaitingBridge=false;state.routeType=type;state.currentGpx=mainGpx||null;state.routes=sections.filter(x=>x.points?.length>=2).map(x=>({...x,points:sampled(x.points)}));state.gpsPoints=['normal','imported'].includes(type)?sections[0]?.points||[]:[];state.turnCues=['normal','imported'].includes(type)&&mainGpx?gpxTurnCues(mainGpx):[];state.saidCues=new Set();state.cumKm=[];for(let i=0;i<state.gpsPoints.length;i++)state.cumKm[i]=(state.cumKm[i-1]||0)+(i?km(state.gpsPoints[i-1],state.gpsPoints[i]):0);$('demo-on').disabled=!['normal','imported'].includes(type);$('demo-off').disabled=true;$('save-gpx').disabled=!mainGpx;
 const road=sections.filter(x=>x.type!=='bridge'&&x.type!=='walk'&&x.type!=='ferry'),len=road.reduce((a,b)=>a+distance(b.points),0);const bad=sections.filter(x=>x.type==='bridge'||x.type==='walk'||x.type==='ferry').length;
 $('route-label').textContent=type==='normal'?'通常道路':type==='shimanami'?'しまなみ島内':type==='kanmon50'?'関門・人道':'ルート';
 $('metrics').innerHTML='';const metric=document.createElement('div');const bold=document.createElement('strong');bold.textContent=`${len.toFixed(1)} km`;metric.append(bold);const sub=document.createElement('div');sub.textContent=`道路区間 ${road.length} 本　/　参考区間 ${bad} 本`;metric.append(sub);$('metrics').append(metric);
 const list=$('route-segments');list.replaceChildren();sections.forEach((sec,i)=>{const row=document.createElement('div');row.className='segment';const text=document.createElement('div');text.textContent=sec.label||`区間${i+1}`;if(sec.type==='bridge'||sec.type==='walk'){const s=document.createElement('span');s.className='sub';s.textContent=sec.type==='walk'?(type==='regional-preview'?'押し歩き参考線（計画GPXに別区間で収録）':'押し歩き（走行GPX対象外）'):'橋の参考線（走行GPX対象外）';text.append(s);}const btn=document.createElement('button');btn.type='button';btn.textContent=sec.type==='ferry'?'公式案内':sec.gpx?'GPX':'表示';btn.disabled=sec.type!=='ferry'&&sec.points.length<2;btn.addEventListener('click',()=>{if(sec.type==='ferry'){if(sec.source)window.open(sec.source,'_blank','noopener,noreferrer');return;}if(sec.points.length>=2)map.fit(sec.points);if(sec.gpx)downloadGpx(sec.gpx,`B_Navi_${i+1}_${sanitizeName(sec.label||'route')}.gpx`);});row.append(text,btn);list.append(row);});
 $('shimanami-desk-tools').hidden=type!=='shimanami';
 refreshMap();if(!options.keepView)fitResult();setMessage(msg);syncNavigationButtons();if(!options.keepView)window.BNaviCloseRouteSheet?.();if(!options.skipOfflineSave&&(type==='normal'||type==='imported'))queueOfflineSave();}
// The guide result is a preview, not a normal navigable route.
function showRegionalGuidePreview(result){
 const regionalName=result.regionalPlan?.context?.adapterRevision==='phase4-seto-dev1'?'瀬戸大橋':result.regionalPlan?.context?.adapterRevision==='phase4-akashi-dev1'?'明石・鳴門':result.regionalPlan?.context?.adapterRevision==='phase4-e76-dev1'?'しまなみ高速':'関門';
 const sections=result.results.map(({stage,result:r})=>({type:stage.kind==='push-walk'?'walk':'road',points:r.points,meters:r.meters,gpx:null,referenceOnly:true,color:stage.kind==='push-walk'?'#b87925':'#7957b5',width:5,...(stage.kind==='push-walk'?{dash:'6 6'}:{}),label:stage.id+' '+(stage.kind==='push-walk'?'関門人道・押し歩き参考':stage.kind==='road-tunnel'?'関門トンネル車道':stage.kind==='highway'?regionalName+'・IC':stage.crossingId==='kanmon-highway'&&result.regionalPlan?.context?.style==='fasttravel_priority'?'高速優先道路':'一般道')+' '+(r.meters/1000).toFixed(3)+'km'}));
 const gpx=result.diagnosticOnly?null:BNaviRegionalPreview.planningGpx(result);
 routeView('regional-preview',sections,gpx,regionalName+'経路計算完了：'+result.completed+'/'+result.total+'区間。区間別計画GPXを保存できます。',{skipOfflineSave:true});
 const road=sections.filter(x=>x.type==='road').reduce((n,x)=>n+x.meters,0),walk=sections.filter(x=>x.type==='walk').reduce((n,x)=>n+x.meters,0);
 $('route-label').textContent=regionalName+'広域・区間別経路';$('metrics').textContent='道路 '+(road/1000).toFixed(3)+' km／押し歩き参考 '+walk+' m';
}
const FERRY_PLAN_KEY='bnavi.ferry.plan.v1';
async function ferryDeps(){const d=await BNaviFerryJourney.load(await BNaviRegionalPreview.recordData());d.geometry=BNaviShimanamiGeometry;d.refs=BNaviBridgeReferences;return d}
async function ferryJourney(spec,selection,isCurrent,onProgress,preflight=null){
 const deps=await ferryDeps();if(!isCurrent())throw Error('計算中止');
 return BNaviFerryJourney.calculate(spec,selection,deps,{isCurrent,preflight,onPreflightProgress:onProgress,onProgress:x=>onProgress('フェリー旅程：'+x.completed+'/'+x.total+'区間 '+(x.failure?.message||x.status))});
}
function ferryActions(parent,result,item,current,onStatus){
 const add=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.onclick=async()=>{if(!current()||window.BNaviRegionalRideSession?.active?.())return;try{await fn()}catch(e){onStatus(e.message)}};parent.append(b);};
 add('フェリー計画を保存',async()=>{const deps=await ferryDeps();if(!current())return;const v=BNaviFerryJourney.record(result,item,deps);localStorage.setItem(FERRY_PLAN_KEY,BNaviFerryJourney.encode(v.record,deps));onStatus('フェリー区間別計画を保存しました。');});
 if(!result.plan.endpointBindings&&!result.plan.stages.some(s=>['kanmon-walk','kanmon-road'].includes(s.crossingId)))add('区間別案内',async()=>{const deps=await ferryDeps();if(!current())return;const v=BNaviFerryJourney.record(result,item,deps);startFerryRide(v.record,deps,current,onStatus)});
}
function startFerryRide(record,deps,current,onStatus){
 if(!current()||state.navActive||state.demoTimer||state.digDemo||freeRideInProgress()||window.BNaviExplore?.isBrowsing()||window.BNaviRegionalRideSession?.active?.()||!window.isSecureContext||!navigator.geolocation)throw Error('GPS・HTTPS・走行状態を確認してください');
 if(!window.confirm('区間別案内を開始しますか？ 船・橋参考区間では音声を停止します。区間の切替は安全な場所に停止して確認してください。'))return;
 const panel=$('ferry-ride-panel'),action=$('ferry-ride-next'),stop=$('ferry-ride-stop'),status=$('ferry-ride-status');
 let session,timer=null,ended=false;const ownsGps=state.watchId==null,buttons=['journey-mode-toggle','calculate','dig-calculate'].map(id=>[$(id),$(id).disabled]);
 const valid=()=>current()&&!state.navActive&&!freeRideInProgress()&&!document.hidden&&!window.BNaviExplore?.isBrowsing();
 function cleanup(){if(ended)return;ended=true;if(timer!==null)clearInterval(timer);window.removeEventListener('pagehide',halt);document.removeEventListener('visibilitychange',visibility);for(const [b,d] of buttons)b.disabled=d;action.disabled=true;stop.disabled=true;panel.hidden=true;}
 function halt(){if(ended)return;session?.stop();cleanup();}
 function visibility(){if(document.hidden){halt();if(ownsGps)stopGps()}}
 function display(s){panel.hidden=false;status.textContent='区間 '+(s.index+1)+'/'+s.total+'：'+s.notice;action.textContent=s.status==='manual'?'下船・橋出口確認':s.status==='awaiting-transition'?'次区間へ':s.kind==='ferry'?'乗船区間開始確認':'区間開始確認';action.disabled=!s.active||s.status==='road'||!s.fixReady;stop.disabled=!s.active;if(!s.active){cleanup();if(ownsGps&&state.watchId!=null)stopGps();onStatus(s.notice)}}
 session=BNaviFerryGuidance.create(record,deps,{isCurrent:valid,onState:display,cancelSpeech:()=>window.speechSynthesis?.cancel?.(),speak:(cue,now)=>speak(now?cueText(cue.desc):'およそ'+Math.max(10,Math.round(cue.meters/10)*10)+'メートル先、'+cueText(cue.desc))});
 window.BNaviRegionalRideSession={active:()=>!ended&&session.snapshot().active,observe:pos=>session.observe(pos),stop:halt};
 for(const [b] of buttons)b.disabled=true;
 stop.onclick=()=>{halt();if(ownsGps)stopGps()};action.onclick=()=>{try{if(window.confirm('安全な場所に停止して区間を確認しましたか？'))session.action(true)}catch(e){status.textContent=e.message}};
 window.addEventListener('pagehide',halt);document.addEventListener('visibilitychange',visibility);timer=setInterval(()=>session.tick(),1000);display(session.snapshot());try{startGps()}catch(e){halt();throw e}
}
async function restoreFerryGuide(){if(window.BNaviJourneyMode?.isDig()||state.navActive||freeRideInProgress()||window.BNaviRegionalRideSession?.active?.()||$('calculate').disabled)return;const version=routePlanVersion;try{const deps=await ferryDeps(),v=BNaviFerryJourney.decode(localStorage.getItem(FERRY_PLAN_KEY),deps),r=v.record,c=r.plan.context;if(version!==routePlanVersion||window.BNaviJourneyMode?.isDig()||state.navActive)return;if(c.journey!=='guide'||c.vehicle!==Number($('vehicle').value)||c.style!==['beginner','general','explore','fasttravel_priority'][routingMode()]||JSON.stringify(r.plan.points)!==JSON.stringify(getRequestPoints()))throw Error('保存時と同じ地点・車種・案内モードにしてから復元してください');if(!window.confirm('保存した道路経路・走行設定を復元しますか？ 現在の追加設定は再計算されません。'))return;++routePlanVersion;clearResult();showFerryGuide({plan:r.plan,item:v.item,navigable:false});}catch(e){setMessage(e.message,true)}}
function showFerryGuide(result){
 const item=result.item,version=routePlanVersion;
 routeView('regional-preview',item.sections,BNaviFerryJourney.planningGpx(item),'フェリー区間別計画完了。乗船・下船は現地誘導。道路のみGPX保存可。案内は対応する区間ごとに行います。',{skipOfflineSave:true});
 $('route-label').textContent='フェリー・区間別計画';$('metrics').textContent='道路 '+(item.meters/1000).toFixed(1)+' km／航海 '+(item.seaMinutes===null?'公式時刻表で確認':item.seaMinutes+'分（待ち時間別）');
 ferryActions($('route-segments'),result,item,()=>version===routePlanVersion&&state.routeType==='regional-preview'&&!window.BNaviJourneyMode?.isDig(),setMessage);
}
function sanitizeName(text){return text.replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,36);}
function downloadGpx(xml,name){const blob=new Blob([xml],{type:'application/gpx+xml;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);}
function fitResult(){const points=state.routes.flatMap(x=>x.points);if(points.length)map.fit(sampled(points,4000));else fitMarkers();}
function fitMarkers(){const x=getMarkers().map(m=>m.point);if(x.length)map.fit(x);}
function clearResult(){window.BNaviRegionalRideSession?.stop?.();if($('ferry-ride-panel'))$('ferry-ride-panel').hidden=true;state.rainBigSections=null;state.biwakoBridgeActive=false;state.manualDetour=null;state.manualDetourLegIndex=null;state.shimanamiBigMode=false;$('shimanami-desk-tools').hidden=true;state.shimanamiPlanPoints=[];state.shimanamiWebBuilt=false;stopVoiceGuidance(false);stopDemo();state.islandLegs=[];state.islandIndex=0;state.awaitingBridge=false;state.turnCues=[];state.cumKm=[];$('demo-on').disabled=true;$('demo-off').disabled=true;state.routeType=null;state.currentGpx=null;state.routes=[];state.gpsPoints=[];$('save-gpx').disabled=true;$('route-label').textContent='未計算';$('metrics').textContent='計算すると距離や経路が表示されるよ。';$('route-segments').replaceChildren();refreshMap();syncNavigationButtons();}
function invalidateDisplayedRoute(label){
 // Displayed geometry is a snapshot of its calculated vehicle and profile.
 // Never silently reuse a 125cc moped bridge for a 126cc+ bike.
 if(!state.routeType&&!state.routes.length&&!$('calculate').disabled)return false;
 ++routePlanVersion;
 settleBigDecision(null);
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null;}
 if(state.navActive)stopVoiceGuidance(true);
 clearResult();
 $('calculate').disabled=false;
 setMessage(label+'を変更したので前の経路を解除したよ。出発地・経由地・目的地は残してあるので、ルート検索で再計算してね。');
 return true;
}
function freeRideInProgress(){
 return window.BNaviRideMode?.getMode?.()==='free'||
  document.body.classList.contains('free-ride-active');
}
async function swapEndpointsAndClearVias(){
 const oldStart=$('start').value,oldGoal=$('goal').value;
 if(!oldStart.trim()&&!oldGoal.trim()){setMessage('交換する出発地・目的地がまだないよ。');return false;}
 if(freeRideInProgress()){setMessage('フリー走行中は出発地と目的地を交換できません。走行を終了してから操作してね。',true);return false;}
 const button=$('swap-endpoints'),calculateButton=$('calculate');
 if(button.disabled)return false;
 button.disabled=true;calculateButton.disabled=true;
 const version=++routePlanVersion;
 settleBigDecision(null);
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null;}
 if(state.navActive)stopVoiceGuidance(true);
 clearResult();
 $('start').value=oldGoal;$('goal').value=oldStart;
 state.via=[];
 renderVia();updatePointSummaries();setPick('start');refreshMap();fitMarkers();persist();
 let clearError=null;
 try{
  // Invalidate the previous route auto-restore; named My Routes remain untouched.
  await BNaviOfflineRouteStore.clear();
  if(version===routePlanVersion)$('offline-status').textContent='前の一時保存ルートを解除したよ。マイルート集は残っています。';
 }catch(error){clearError=String(error?.message||error);if(version===routePlanVersion)$('offline-status').textContent='一時保存ルートを解除できませんでした：'+clearError;}
 finally{
  button.disabled=false;
  if(version===routePlanVersion){
   calculateButton.disabled=false;
   setMessage(clearError?
    '出発地と目的地を交換し、経由地をすべてクリアしたよ。ただし前回の一時保存ルートを削除できませんでした：'+clearError:
    '出発地と目的地を交換し、経由地をすべてクリアしたよ。新しい向きのルートは「ルート検索」で再計算してね。',Boolean(clearError));
  }
 }
 return true;
}
// A user can choose options before entering endpoints. Route Clear should
// still reset those choices rather than saying there is nothing to clear.
function hasSelectedRouteOptions(){
 const p=currentPreferences();
 const vehicle=Number($('vehicle').value);
 return customEnabled||biwakoBridgeSelected||
  p.view!=='normal'||p.ride!=='normal'||p.cruiseWidth!=='standard'||
  p.backroad||p.coast||p.signalUltra||
  !BNaviRouteTuning.isDefault(tuningByVehicle[vehicle],vehicle);
}
function hasRoutePlan(){
 return Boolean($('start').value.trim()||$('goal').value.trim()||state.via.length||
  state.routeType||state.routes.length||$('calculate').disabled||
  hasSelectedRouteOptions());
}
function requestFullRouteClear(){if(window.BNaviJourneyMode?.isDig()){if(state.navActive||freeRideInProgress()||window.BNaviJourneyMode.isBusy?.())return;if(confirm('ディグの拠点と経由地をクリアしますか？')){$('start').value='';$('goal').value='';state.via=[];renderVia();refreshMap();persist();}return;}
 if(freeRideInProgress()){
  setMessage('フリー走行中はルートをクリアできません。走行を終了してから操作してね。',true);
  return;
 }
 if(!hasRoutePlan()){setMessage('クリアするルートはまだないよ。');return;}
 const dialog=$('route-clear-confirm-dialog');
 $('route-clear-confirm-description').textContent=state.navActive?
  '音声案内とGPS追従を終了し、地点・経由地・現在のルートと追加オプションを初期化するよ。':
  '地点・経由地・現在のルートと追加オプションを初期化するよ。';
 if(!dialog.open)dialog.showModal();
}
async function clearFullRoutePlan(){
 // This is called ONLY after the user taps "クリアする" in our own modal.
 // Mobile installed PWAs may suppress window.confirm(): never depend on it.
 if(freeRideInProgress()){
  setMessage('フリー走行中はルートをクリアできません。走行を終了してから操作してね。',true);
  return;
 }
 if(!hasRoutePlan()){setMessage('クリアするルートはまだないよ。');return;}
 const version=++routePlanVersion;
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null;}
 if(state.navActive)stopVoiceGuidance(true);
 clearResult();
 $('start').value='';$('goal').value='';state.via=[];
 state.activeTargets=[];state.targetIndex=0;state.lastInputHash='';
 state.activeRouteTuning=null;state.customRouting=false;
 // Keep comparison history across full route clears: the user clears their
 // options BETWEEN trial calculations, then compares all completed routes.
 routeComparisonActiveId=null;routeComparisonRecordedVersion=-1;
 routeComparisonVersion++;routeComparisonPathCache=null;renderRouteComparison();
 // Only clear active route preferences and this vehicle's unsaved slider
 // editing state; do not delete named presets, My Routes or other vehicles.
 routePreferences=BNaviRouteTuning.normalizePreferences(null);
 biwakoBridgeSelected=false;
 customEnabled=false;
 const vehicle=Number($('vehicle').value);
 tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(null,vehicle);
 storeTuning();
 updateTuningUI();
 const optionBody=$('route-preference-body');
 optionBody.hidden=true;
 try{localStorage.setItem('bnavi.routeOptionsCollapsed.v1','1')}catch{}
 updateCustomRouteUI();updatePolicy();
 renderVia();updatePointSummaries();setPick('start');refreshMap();persist();
 $('calculate').disabled=false;
 setMessage('ルートと追加オプションをクリアしたよ。比較候補は残してあるので、条件を変えて次のルートを計算してね。');
 try{
  await BNaviOfflineRouteStore.clear();
  if(version===routePlanVersion)$('offline-status').textContent='一時保存ルートをクリアしました。マイルートの保存データは残っています。';
 }catch(e){
  if(version===routePlanVersion){
   const message='画面はクリアしたよ。ただし一時保存ルートを消せませんでした：'+String(e?.message||e);
   $('offline-status').textContent=message;setMessage(message,true);
  }
 }
}
function bindFullRouteClear(){
 const dialog=$('route-clear-confirm-dialog');
 $('clear-route-plan').addEventListener('click',requestFullRouteClear);
 $('route-clear-dialog-cancel').addEventListener('click',()=>dialog.close());
 $('route-clear-dialog-confirm').addEventListener('click',()=>{
  dialog.close();
  clearFullRoutePlan().catch(e=>setMessage('クリア処理に失敗しました：'+String(e?.message||e),true));
 });
}
const API_CONFIG_KEY='bnavi.routeApiBase.v1';
function hostedOnPages(){return location.hostname.endsWith('.github.io')}
function usePublicBrouter(){return hostedOnPages()&&!(localStorage.getItem(API_CONFIG_KEY)||'').trim()}
let biwakoDecisionResolver=null;
function settleBiwakoDecision(value){
 const fn=biwakoDecisionResolver;if(!fn)return;
 biwakoDecisionResolver=null;
 const dialog=$('biwako-bridge-confirm-dialog');
 if(dialog.open)dialog.close();
 fn(value);
}
function bindBiwakoDecisionDialog(){
 $('biwako-bridge-confirm-accept').addEventListener('click',()=>settleBiwakoDecision('bridge'));
 $('biwako-bridge-confirm-normal').addEventListener('click',()=>settleBiwakoDecision('normal'));
 $('biwako-bridge-confirm-close').addEventListener('click',()=>settleBiwakoDecision(null));
 $('biwako-bridge-confirm-dialog').addEventListener('close',()=>settleBiwakoDecision(null));
}
function askBiwakoDecision(){
 const d=$('biwako-bridge-confirm-dialog');
 if(d.open||biwakoDecisionResolver)return Promise.resolve(null);
 return new Promise(resolve=>{biwakoDecisionResolver=resolve;d.showModal();});
}
let bigDecisionResolver=null;
function settleBigDecision(value){
 const fn=bigDecisionResolver;if(!fn)return;
 bigDecisionResolver=null;
 const dialog=$('shimanami-big-confirm-dialog');
 if(dialog.open)dialog.close();
 fn(value);
}
function bindShimanamiBigDialog(){
 $('shimanami-big-confirm-accept').addEventListener('click',()=>settleBigDecision('cross'));
 $('shimanami-big-confirm-normal').addEventListener('click',()=>settleBigDecision('normal'));
 $('shimanami-big-confirm-close').addEventListener('click',()=>settleBigDecision(null));
 $('shimanami-big-confirm-dialog').addEventListener('close',()=>settleBigDecision(null));
}
function askBigDecision(){
 const d=$('shimanami-big-confirm-dialog');
 if(d.open||bigDecisionResolver)return Promise.resolve(null);
 return new Promise(resolve=>{bigDecisionResolver=resolve;d.showModal();});
}
async function queryBigShimanami(points,mode,tuning,version){
 if(typeof BNaviShimanamiBigRouter==='undefined'||typeof BNaviBridgeReferences==='undefined')
  throw Error('しまなみ126cc以上の道路検証モジュールがありません');
 return BNaviShimanamiBigRouter.compose(points,mode,tuning,{
  refs:BNaviBridgeReferences,
  query:(pair,m,custom)=>BNaviPublicBrouter.query(pair,2,m,fetch,
   progress=>{if(version===routePlanVersion)setMessage(progress.message);},custom),
  onProgress:step=>{if(version===routePlanVersion)setMessage('しまなみ '+step.index+'/'+step.total+'区間：'+(step.crossing?'島渡り（高速・有料）':'一般道')+'を計算中…');}
 });
}
async function calculateBigShimanami(points,version){
 const result=await queryBigShimanami(points,state.activeRoutingMode,state.activeRouteTuning,version);
 if(version!==routePlanVersion)return;
 routeView('normal',[{type:'road',points:result.track.points,color:'#06799b',width:5,label:'しまなみ島渡り（126cc以上・実道路計算）',gpx:result.gpx}],result.gpx,
  'しまなみ島渡り：島渡り'+result.crossingLegs+'区間・橋'+result.bridgeCount+'本。島を渡る区間のみ高速・有料を許可したよ。現地のIC・交通規制は標識を確認してね。');
 state.shimanamiBigMode=true;state.rainBigSections={sections:result.sections,stops:points.map(p=>p.slice()),gpx:state.currentGpx,routes:state.routes};
 $('route-label').textContent='しまなみ島渡り';
}
function needsDedicatedApi(points){
 // Public BRouter has no B_Navi-specific island-bridge or tunnel-push API.
 const inShimanami=p=>p[0]>=34.0&&p[0]<=34.45&&p[1]>=132.88&&p[1]<=133.26;
 const inKanmon=p=>p[0]>=33.89&&p[0]<=34.04&&p[1]>=130.8&&p[1]<=131.10;
 const longTrip=(km(points[0],points.at(-1))>8);
 return Number($('vehicle').value)<=1&&longTrip&&
   ((points.every(inShimanami))||(points.every(inKanmon)));
}
async function queryBiwakoRoad(points,vehicle,mode,progress,tuning,options,version){
 return BNaviBiwakoBridge.querySingleCrossing(points,
  (via,alternativeIndex)=>BNaviPublicBrouter.query(via,vehicle,mode,fetch,progress,tuning,{...options,alternativeIndex}),
  ()=>version===routePlanVersion);
}
async function calculatePublicRoute(points,version,coastPlan=null,precomputed=null){
 if(needsDedicatedApi(points))throw Error('しまなみ・関門の原付専用案内は公開BRouterでは再現できません。専用B_Navi Javaサーバー接続が必要です。');
 if(typeof BNaviPublicBrouter==='undefined')throw Error('経路計算プログラムを読み込めません。アプリを再読み込みしてね。');
 setMessage('公開BRouter：経路計算の準備中…');
 const progress=info=>{if(version===routePlanVersion)setMessage(info.message);};
 let result=precomputed||await (biwakoBridgeSelected
  ?queryBiwakoRoad(points,$('vehicle').value,state.activeRoutingMode,progress,state.activeRouteTuning,{reviewArrival:true},version)
  :BNaviPublicBrouter.query(points,$('vehicle').value,state.activeRoutingMode,fetch,progress,state.activeRouteTuning,{reviewArrival:true,allowCarFallback:true,allowLongGeneral:true}));
 let routedPoints=points;
 let coastRemoved=0;
 // Coast route is an explicit touring choice. Compare small automatic-via
 // detours for ALL tuning styles (distance, efficiency, scenic). Keep the
 // coastal spine and every user waypoint; never cut the returned GPX line.
 if(coastPlan&&!coastPlan.manual&&!coastPlan.prechecked&&typeof BNaviCoastRoute?.preservesCoastalSpine==='function'){
  const length=track=>track.meters||track.points.slice(1).reduce((n,p,i)=>n+BNaviCoastRoute.km(track.points[i],p)*1000,0);
  // Limit extra public BRouter requests. Each accepted change is a new road
  // calculation, not a visual edit. Prefer retaining the working original.
  let attempts=0;
  for(let drop=1;drop<routedPoints.length-1&&attempts<3;){
   if(version!==routePlanVersion)return;
   if(routedPoints.length<=3)break;
   const removedAnchor=routedPoints[drop];
   const candidatePoints=routedPoints.filter((_,i)=>i!==drop);
   attempts++;
   setMessage('🌊 海沿いの不要な寄り道を確認中…');
   try{
    const candidate=await BNaviPublicBrouter.query(candidatePoints,$('vehicle').value,state.activeRoutingMode,fetch,
     progress=>{if(version===routePlanVersion)setMessage(progress.message);},state.activeRouteTuning,{reviewArrival:true});
    if(version!==routePlanVersion)return;
    const missed=candidatePoints.slice(1,-1).some(p=>BNaviRideLogic.distanceToPolyline(p,candidate.track.points)>300);
    const newSpurs=BNaviCoastRoute.spurWaypointIndices(candidate.track.points,candidatePoints).length;
    const oldSpurs=BNaviCoastRoute.spurWaypointIndices(result.track.points,routedPoints).length;
    const sameCoast=BNaviCoastRoute.preservesCoastalSpine(result.track.points,candidate.track.points,removedAnchor);
    // Shorter alone is not enough: must follow the same coastal corridor
    // outside the removed anchor's local neighborhood.
    if(!missed&&sameCoast&&newSpurs<=oldSpurs&&length(candidate.track)<length(result.track)-75){
     result=candidate;routedPoints=candidatePoints;coastRemoved++;
     continue;
    }
   }catch(error){
    if(version===routePlanVersion)setMessage('🌊 経由地比較は省略し、元の道路ルートを保持します。');
    break;
   }
   drop++;
  }
 }
  if(version!==routePlanVersion)return;
 // BRouter can terminate on a road far from a factory's representative
 // geocoder point. Never silently claim that road is a valid entrance.
 if(result.arrivalReview){
  const d=result.arrivalReview.distanceMeters;
  const accepted=window.confirm('目的地の登録位置と道路上の到着候補が約'+d+'m離れています。\n\nこの道路側の到着候補でルートを作りますか？\n\n※入口・私道・通行規制は未確認。採用前に地図で到着位置を確認してね。\nキャンセルすると目的地は変更せず、計算を中止します。');
  if(version!==routePlanVersion)return;
  if(!accepted){setMessage('目的地の道路側補正を採用しなかったよ。地図上の正門・道路を選び直してね。');return;}
 }
 // Verify that the remote route actually passes every requested intermediate stop.
 // A matching start/end alone is not sufficient for an ordered itinerary.
 if(routedPoints.length>2){
  const missed=routedPoints.slice(1,-1).map((p,i)=>({n:i+1,d:BNaviRideLogic.distanceToPolyline(p,result.track.points)})).filter(v=>v.d>300);
  if(missed.length)throw Error('経由地'+missed.map(x=>x.n).join('、')+'を通る道路経路が取得できません（300m以上離れています）。場所とルートを確認してね。');
 }
 if(biwakoBridgeSelected)BNaviBiwakoBridge.verify(result.track.points);
 routeView('normal',[{type:'road',points:result.track.points,color:'#06799b',width:5,label:coastPlan?.prechecked?'沿岸コリドー評価済み道路ルート（景観未保証）':coastPlan?.fallback?'海岸線未照合・通常道路ルート（代替）':biwakoBridgeSelected?'琵琶湖大橋を通る道路ルート':'BRouterで計算した道路ルート',gpx:result.gpx}],result.gpx,
   'BRouter経路を計算しました：'+result.profile+'（通信・計算 '+(result.elapsedMs/1000).toFixed(1)+'秒）。'+(result.arrivalReview?'目的地は施設代表位置から約'+result.arrivalReview.distanceMeters+'m離れた道路側の候補に補正して案内するよ。入口・私道は未確認。':'')+'GPXと案内指示を端末に保存。道路規制・適法性は未検証。'+(result.kanmonAudit?'関門トンネル車道を照合済み（有料）。現地の通行規制を確認してね。':'')+((result.profile.startsWith('car-fast')||result.profile.startsWith('OSRM'))?'標準自動車経路のため二輪車固有の通行規制は現地標識で確認してね。':'')+(biwakoBridgeSelected?'琵琶湖大橋（有料）を経由指定し、湖の両岸へ道路がつながることを確認。':'')+(coastPlan?(coastPlan.prechecked?(coastPlan.note+' '+(coastPlan.assessment?'沿岸近接走行の推定 '+coastPlan.assessment.coastalKm.toFixed(1)+'km（全体の'+Math.round(coastPlan.assessment.fraction*100)+'％）。':'海との距離は未判定。')+'実際の眺望は未確認。'):coastPlan.fallback?'【海岸線未照合・通常道路ルートの代替表示】海沿いONの自動経由は失敗。海岸道路との一致や眺望は確認できていません。':coastPlan.manual?'地図で指定された経由地点を使用（海岸線との一致は未検証）。':(coastPlan.approximate?'登録済みR185周辺の参考座標':'実海岸線近くのOSM道路')+'から'+(coastPlan.anchors.length-coastRemoved)+'地点を自動経由。')+(coastRemoved?'寄り道を減らすため自動経由地'+coastRemoved+'件を再計算で省略。':'')+'実際の海の眺め・路面・通行規制は現地で確認してね。':state.activeRouteTuning?.preferences?.coast?'水辺推定評価のみ適用。海岸線の直接判定は未実施。':'')+(!result.track.cues.length?'今回は音声用右左折指示が返りませんでした。':''));
 state.biwakoBridgeActive=biwakoBridgeSelected;
 if(version===routePlanVersion)rememberComparedRoute(version);
}

function apiRoot(){
 const configured=(localStorage.getItem(API_CONFIG_KEY)||'').trim();
 if(configured){const url=new URL(configured);if(url.protocol!=='https:'&&!(url.hostname==='localhost'&&url.protocol==='http:'))throw Error('経路サーバーはHTTPSのURLを指定してください');return url.href.endsWith('/')?url.href:url.href+'/'}
 if(hostedOnPages())throw Error('オンライン経路サーバーが未設定です。「オンライン経路計算の接続設定」からHTTPS APIを指定してね。');
 return new URL('./',location.href).href;
}
function apiUrl(path){return new URL('api/'+path,apiRoot()).href}
function updateApiSettings(){const u=localStorage.getItem(API_CONFIG_KEY)||'';$('route-api-base').value=u;$('route-api-status').textContent=u?'接続先：'+u:(hostedOnPages()?'通常経路は公開BRouterを使用。しまなみ7島内では島内道路を分割計算し、6橋の原付通路参考線とつなぎます。橋の通行可否は現地標識を優先。関門専用処理には別のAPIが必要です。':'この端末のローカルJavaサーバーを利用します。')}
$('route-api-save').addEventListener('click',()=>{try{const raw=$('route-api-base').value.trim();if(!raw)throw Error('URLを入力してください');const url=new URL(raw);if(url.protocol!=='https:'&&!(url.hostname==='localhost'&&url.protocol==='http:'))throw Error('HTTPSのURLを指定してください');localStorage.setItem(API_CONFIG_KEY,url.href);updateApiSettings();refreshServer()}catch(e){$('route-api-status').textContent='設定エラー：'+e.message}});
$('route-api-clear').addEventListener('click',()=>{localStorage.removeItem(API_CONFIG_KEY);updateApiSettings();refreshServer()});
updateApiSettings();
async function postApi(path,points){const form=new URLSearchParams({vehicle:$('vehicle').value,mode:String(state.activeRoutingMode??routingMode()),points:points.map(fmt).join('|')});const response=await fetch(apiUrl(path),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});const text=await response.text();if(!response.ok)throw new Error(text.slice(0,300));return {response,text};}
async function calculateKanmonPush(points,version){
 const r=await BNaviPublicBrouter.queryKanmonPush(points,fetch,
  p=>{if(version===routePlanVersion)setMessage(p.message);},state.activeRouteTuning,()=>version===routePlanVersion);
 if(version!==routePlanVersion)return;
 const roads=r.legs.map((leg,i)=>({type:'road',points:leg.track.points,color:'#06799b',width:5,
  label:i===0?'関門人道入口付近までの一般道':'関門人道出口付近からの一般道',gpx:leg.gpx}));
 const walk={type:'walk',points:r.walk,color:'#e64a64',width:4,dash:'8 7',
  label:'関門人道・約780m（エンジン停止・押し歩き／概略参考線）',referenceOnly:true};
 routeView('kanmon50',[roads[0],walk,roads[1]],null,
  '関門人道で横断するよ。入口付近でエンジンを停止し、エレベーターと人道を押し歩き。通行時間は通常6〜22時、原付20円。現地標識・運用を確認してね。人道は走行GPXに含めません。');
 state.islandLegs=roads.map((s,i)=>({name:i===0?'関門人道入口まで':'関門人道出口から',points:s.points,turnCues:gpxTurnCues(s.gpx),bridgeAfter:i===0,sectionIndex:i*2}));
 state.islandIndex=0;loadIslandGuidance(0);syncNavigationButtons();queueOfflineSave();
}
async function calculate(){if(window.BNaviExplore?.isBrowsing())return;if(window.BNaviJourneyMode?.isDig()){setMessage('ディグ周遊候補を計算するボタンを使ってください。',true);return;}const version=++routePlanVersion;const btn=$('calculate');btn.disabled=true;clearResult();biwakoBridgeSelected=false;updateCustomRouteUI();updatePolicy();try{
 const userPoints=getRequestPoints();
 state.activeRoutingVehicle=Number($('vehicle').value);state.activeRoutingMode=routingMode();
  // Search-time geographic screening; actual bridge crossing is verified after routing.
  if(!biwakoBridgeSelected&&usePublicBrouter()&&
     typeof BNaviBiwakoBridge!=='undefined'&&typeof BNaviBiwakoBridge.potential==='function'&&
     BNaviBiwakoBridge.potential(userPoints)&&
     !(typeof BNaviShimanamiBigRouter!=='undefined'&&BNaviShimanamiBigRouter.potential(userPoints,2))&&
     !(typeof BNaviShimanamiWebRouter!=='undefined'&&BNaviShimanamiWebRouter.needsSpecialJourney(userPoints,state.activeRoutingVehicle))){
   const answer=await askBiwakoDecision();
   if(version!==routePlanVersion)return;
   if(answer===null){setMessage('琵琶湖大橋の選択を閉じたので、探索を中止したよ。');return;}
   biwakoBridgeSelected=answer==='bridge';
   updateCustomRouteUI();updatePolicy();
  }
 if(biwakoBridgeSelected&&(!usePublicBrouter()||typeof BNaviBiwakoBridge==='undefined'))
  throw Error('琵琶湖大橋の経由指定は公開BRouter専用です。PWAの更新・経路API設定を確認してね');
 if(biwakoBridgeSelected&&(
   (typeof BNaviShimanamiBigRouter!=='undefined'&&BNaviShimanamiBigRouter.potential(userPoints,2))||
   (typeof BNaviShimanamiWebRouter!=='undefined'&&BNaviShimanamiWebRouter.needsSpecialJourney(userPoints,state.activeRoutingVehicle))))
  throw Error('しまなみ専用の橋渡りと同時には選べません。琵琶湖大橋の指定をOFFにしてね');
 const points=userPoints; // Bridge routing first tries the original ordered stops, without a centre snap.
 const wantsOptions=preferencesActive();
 const p=currentPreferences();
 const isFast=state.activeRoutingMode===3;
 const nonDefaultOptions=p.view!=='normal'||p.ride!=='normal'||p.backroad||p.coast||p.signalUltra;
 if(!usePublicBrouter()&&nonDefaultOptions&&!customEnabled)throw Error('追加オプションは公開BRouterでのみ利用できます。専用Java API接続を解除してね。');
 const useExtraPreferences=wantsOptions&&usePublicBrouter()&&!isFast;
 state.customRouting=!isFast&&(customEnabled||useExtraPreferences);
 state.activeRouteTuning=isFast?null:useExtraPreferences
   ?BNaviRouteTuning.normalize({preferences:p},state.activeRoutingVehicle)
   :(customEnabled?tuningNow():null);
 if(biwakoBridgeSelected&&state.activeRoutingMode!==3)
  state.activeRouteTuning=BNaviRouteTuning.normalize({...state.activeRouteTuning,biwakoBridgeToll:true},state.activeRoutingVehicle);
 persist();
 if(usePublicBrouter()&&window.BNaviFerryChoice){
  const f=await BNaviFerryChoice.request({points,vehicle:state.activeRoutingVehicle,journey:'guide',style:['beginner','general','explore','fasttravel_priority'][state.activeRoutingMode]},{isCurrent:()=>version===routePlanVersion});
  if(version!==routePlanVersion)return;
  if(!f){setMessage('フェリー選択を閉じたので検索を中止したよ。');return;}
  if(f.kind==='ferry-pending'){const result=await ferryJourney({points,vehicle:state.activeRoutingVehicle,journey:'guide',style:['beginner','general','explore','fasttravel_priority'][state.activeRoutingMode],options:{custom:state.activeRouteTuning}},f,()=>version===routePlanVersion,setMessage);if(version!==routePlanVersion)return;showFerryGuide(result);return;}
 }
 // Mainland Shikoku selection precedes the legacy local-island dialog.
 const phase4=usePublicBrouter()&&window.BNaviRegionalPreview?.enabled()&&window.BNaviRegionalPreview?.phase4Potential?.(points);
 if(phase4){
  const result=await BNaviRegionalPreview.preview({points,vehicle:state.activeRoutingVehicle,journey:'guide',mode:state.activeRoutingMode,custom:state.activeRouteTuning},{isCurrent:()=>version===routePlanVersion,onProgress:msg=>setMessage(msg)});
  if(version!==routePlanVersion)return;
  if(result){showRegionalGuidePreview(result);return}
 }
 // Never silently enable toll roads: only explicit user confirmation permits island legs.
 if(usePublicBrouter()&&state.activeRoutingVehicle===2&&
    typeof BNaviShimanamiBigRouter!=='undefined'&&BNaviShimanamiBigRouter.potential(points,2)){
  const choice=await askBigDecision();
  if(version!==routePlanVersion)return;
  if(choice===null){setMessage('しまなみ島渡りの確認を閉じたので、探索を中止したよ。');return;}
  if(choice==='cross'){if(p.coast)throw Error('しまなみ大型バイク島渡りと海岸道路の強制経由はまだ併用できません。海沿いをOFFにしてね。');await calculateBigShimanami(points,version);return;}
 }
 if(!usePublicBrouter()&&customEnabled&&!BNaviRouteTuning.isDefault(state.activeRouteTuning,state.activeRoutingVehicle))throw Error('保存済みの詳細ルート調整は、現在の経路サーバーに対応していません。');setMessage('BRouter計算中。道路データを照合しています…');
 if(usePublicBrouter()){
   if(!phase4&&window.BNaviRegionalPreview?.enabled()){
    const result=await BNaviRegionalPreview.preview({points,vehicle:state.activeRoutingVehicle,journey:'guide',mode:state.activeRoutingMode,custom:state.activeRouteTuning},{isCurrent:()=>version===routePlanVersion,onProgress:msg=>setMessage(msg)});
    if(version!==routePlanVersion)return;
    if(result){showRegionalGuidePreview(result);return;}
   }
   if(Number($('vehicle').value)<=1&&(typeof BNaviShimanamiWebRouter==='undefined'||typeof BNaviShimanamiWebRouter.journeyRegion!=='function'))throw Error('しまなみ判定モジュールが読み込まれていません。アプリを再読み込みしてね。');
   if(state.activeRoutingVehicle===0&&state.activeRoutingMode===1&&!nonDefaultOptions&&!customEnabled&&BNaviPublicBrouter.kanmon125Potential(points)){
    await calculateKanmonPush(points,version);
   }
   else if(typeof BNaviShimanamiWebRouter!=='undefined'&&BNaviShimanamiWebRouter.needsSpecialJourney(points,$('vehicle').value)){
    if(p.coast)throw Error('しまなみ原付専用の橋渡りでは海岸道路の強制経由をまだ適用できません。海沿いオプションをOFFにしてね。');
    await calculateShimanamiWeb(points,version);
   }
   else if(biwakoBridgeSelected){
     // Bridge verification takes precedence over optional coastal alternatives.
     // The selected tuning is retained, including the coastal preference.
     if(p.coast){
      const baseline=await queryBiwakoRoad(points,$('vehicle').value,state.activeRoutingMode,
       progress=>{if(version===routePlanVersion)setMessage(progress.message);},state.activeRouteTuning,{reviewArrival:true},version);
      if(version!==routePlanVersion)return;
      let assessment=null,note='琵琶湖大橋の一度の横断を優先。海沿い度は未評価です。';
      try{
       if(typeof BNaviCoastCorridor!=='undefined'){
        const coastData=await BNaviCoastCorridor.load(fetch);
        assessment=BNaviCoastCorridor.scoreTrack(baseline.track.points,coastData);
        note='琵琶湖大橋の一度の横断を優先し、沿岸の概略形状と照合しました。';
       }
      }catch{}
      if(version!==routePlanVersion)return;
      await calculatePublicRoute(points,version,{points,anchors:points.slice(1,-1),source:'Bridge-first coastal assessment',prechecked:true,assessment,note,manual:points.length>2},baseline);
     }else await calculatePublicRoute(points,version);
   }
   else if(p.coast){
     if(typeof BNaviCoastCorridor==='undefined')throw Error('沿岸景観コリドー評価モジュールがありません。アプリを更新してね。');
     // Compute legal road network FIRST, regardless of coastline availability.
     // Never call public Overpass from interactive coastal route planning.
     setMessage('🌊 まず通常の道路ルートを計算中…');
     const baseline=await BNaviPublicBrouter.query(points,$('vehicle').value,state.activeRoutingMode,fetch,
      progress=>{if(version===routePlanVersion)setMessage(progress.message);},state.activeRouteTuning,{reviewArrival:true});
     if(version!==routePlanVersion)return;
     let selected=baseline,selectedPoints=points,coastData=null,assessment=null;
     let note='沿岸形状データを確認できないため、海沿い度は未評価です。';
     try{
      coastData=await BNaviCoastCorridor.load(fetch);
      assessment=BNaviCoastCorridor.scoreTrack(baseline.track.points,coastData);
      note='通常道路ルートを沿岸の概略形状と照合しました。';
     }catch(error){
      note='沿岸形状データを読み込めません（'+String(error?.message||error).slice(0,90)+'）。通常道路ルートとして表示します。';
     }
     if(version!==routePlanVersion)return;
     // Compare only established, ROAD-centred local anchors (currently R185).
     // More corridor files can be added later without involving Overpass.
     if(coastData&&assessment&&assessment.classification!=='coastal-corridor'&&points.length===2
        &&typeof BNaviCoastRoute!=='undefined'){
      const alternate=BNaviCoastRoute.bundledPlan(points);
      if(alternate&&alternate.anchors.length){
       setMessage('🌊 登録済み沿岸道路を経由する案と比較中…');
       try{
        const candidate=await BNaviPublicBrouter.query(alternate.points,$('vehicle').value,state.activeRoutingMode,fetch,
          progress=>{if(version===routePlanVersion)setMessage(progress.message);},state.activeRouteTuning,{reviewArrival:true});
        if(version!==routePlanVersion)return;
        const goodVias=alternate.anchors.every(via=>BNaviRideLogic.distanceToPolyline(via,candidate.track.points)<=300);
        const coastal=BNaviCoastCorridor.scoreTrack(candidate.track.points,coastData);
        if(goodVias&&BNaviCoastCorridor.preferAlternate(assessment,coastal)){
         selected=candidate;selectedPoints=alternate.points;assessment=coastal;
         note='登録済みの道路上経由候補を比較し、沿岸走行が増える案を選択しました。';
        }
       }catch(error){
        // An optional comparison must never erase a valid baseline route.
        note='海側の比較経路は取得できなかったため、計算済み通常道路ルートを保持しました。';
       }
      }
     }
     if(version!==routePlanVersion)return;
     const coastPlan={points:selectedPoints,anchors:selectedPoints.slice(1,-1),
      source:'Offline approximate coastal corridor',prechecked:true,
      assessment,note,manual:points.length>2};
     await calculatePublicRoute(selectedPoints,version,coastPlan,selected);
   }
   else await calculatePublicRoute(points,version);
   return;
 }
  // Each waypoint is mandatory and stays in the requested order. A Shimanami
  // crossing is handled one pair at a time, including reverse crossings.
  if(Number($('vehicle').value)<=1 && points.length>2 && points.every(p=>p[0]>34.0&&p[0]<34.45&&p[1]>132.9&&p[1]<133.25)){
   await calculateWaypointJourney(points,version);
  }else{
   try{const {response,text}=await postApi('route',points);if(version!==routePlanVersion)return;const mime=response.headers.get('content-type')||'';
    if(mime.includes('application/json')){const data=JSON.parse(text);if(data.type!=='kanmon_50cc_push_walk')throw new Error('未対応のルート形式です。');const sections=data.segments.filter(s=>Array.isArray(s.points)&&s.points.length>=2).map((s,i)=>({type:s.type==='human_push_walk_reference'?'walk':'road',points:s.points,color:s.type==='human_push_walk_reference'?'#e64a64':'#06799b',width:4,dash:s.type==='human_push_walk_reference'?'8 7':null,label:s.type==='human_push_walk_reference'?'関門人道（エンジン停止・押し歩き）':i===0?'人道入口までの道路':'人道出口からの道路'}));routeView('kanmon50',sections,null,'50cc：人道入口・出口までを道路計算。人道区間は押し歩きのみ。走行GPXに連結しません。');}
    else{const road=gpxPoints(text);routeView('normal',[{type:'road',points:road,color:'#06799b',width:5,label:'BRouter道路経路',gpx:text}],text,response.headers.get('X-BNavi-Route')==='kanmon-r2-verified'?'125cc：関門国道2号のトンネル経由を計算したよ。':`選択した探索条件：${$('mode').selectedOptions[0]?.textContent}（${ROUTE_POLICIES[Number($('mode').value)]}）。異なる条件でも道路網と区間によっては同じ経路になる場合があります。`);}
   }catch(error){if(version!==routePlanVersion)return;const reason=String(error.message||error);if(Number($('vehicle').value)<=1&&state.via.length===0&&reason.includes('しまなみ')){await calculateShimanami(points,version);}else throw error;}
  }
 }catch(e){
  if(version===routePlanVersion){
   const reason=String(e?.message||e);
   const help=e?.code!=='BROUTER_WATCHDOG'&&/no track found|HTTP 400/i.test(reason)
    ?' 指定地点と道路の接続、または通れる道路条件を確認できませんでした。目的地を道路上で選び直すか、追加オプションを変えて再検索してね。':'';
   setMessage('計算できなかったよ：'+reason+help,true);
  }
 }finally{
  if(version===routePlanVersion){
   btn.disabled=false;
   // Keep snapshots from successfully calculated ordinary road routes only.
   // Reroutes, imported GPX, bridge/walk previews and manual detours are not candidates.
   if(state.routeType==='normal'&&state.currentGpx&&state.routes.length)rememberComparedRoute(version);
  }
 }}
function decodeBase64Utf8(x){const bytes=Uint8Array.from(atob(x),c=>c.charCodeAt(0));return new TextDecoder().decode(bytes);}
// Keep cycling bridge references separate from routed GPX. Clipping removes
// duplicated reference approaches; small gaps to the routed leg are drawn as
// clearly identified NON-NAVIGABLE map guide connectors only.
function bridgeGapPreview(refPoints,fromLeg,toLeg){
 if(!Array.isArray(refPoints)||refPoints.length<2||!fromLeg?.length||!toLeg?.length)return {points:refPoints||[],connectors:[]};
 const from=fromLeg.at(-1),to=toLeg[0];
 const nearest=target=>{let index=0,best=Infinity;for(let j=0;j<refPoints.length;j++){
  const d=km(target,refPoints[j]);if(d<best){best=d;index=j;}
 }return {index,distance:best};};
 const a=nearest(from),b=nearest(to);
 if(a.distance>.35||b.distance>.35||a.index===b.index)return {points:refPoints,connectors:[]};
 const lo=Math.min(a.index,b.index),hi=Math.max(a.index,b.index);
 const clipped=refPoints.slice(lo,hi+1);
 // Only show very short endpoint alignment discrepancies, never assert that the
 // straight line represents a real or legal road. Do NOT add this to GPX/GPS.
 const connectors=[];
 const add=(road,ref,distance,side)=>{
  const meters=Math.round(distance*1000);
  if(meters>12&&meters<=100)connectors.push({points:[road,ref],meters,side});
 };
 add(from,refPoints[a.index],a.distance,'entry');
 add(to,refPoints[b.index],b.distance,'exit');
 return {points:clipped.length>=2?clipped:refPoints,connectors};
}
// All six bridges: retain Android approach shape for both directions.
// For bridges 2-6, use the original cycling reference ONLY for the missing
// bridge-deck span. No invented direct road connectors and no GPX changes.
function androidBridgePreview(ref,fromLeg,toLeg){
 if(!Number.isInteger(ref?.bridgeIndex)||typeof BNaviAndroidApproaches==='undefined'||typeof BNaviShimanamiGeometry==='undefined')return null;
 try{
  const check=BNaviAndroidApproaches.audit(BNaviShimanamiGeometry,[{bridgeIndex:ref.bridgeIndex,forward:ref.forward}]);
  if(check.issues.length)return null;
  const entrance=check.overlays.find(p=>p.role==='entrance_to_deck');
  const exit=check.overlays.find(p=>p.role==='deck_to_exit');
  if(!entrance||!exit)return null;
  const deck=check.overlays.find(p=>p.type==='moped_deck_reference');
  let middle=deck?.points;
  if(!middle){
   const track=ref.points;
   if(!Array.isArray(track)||track.length<3)return null;
   // Some Android reference GPX files revisit an earlier bridge point.
   // Pick the nearest *ordered* pair, not two independent nearest indices.
   const entry=entrance.points.at(-1),out=exit.points[0];
   let best=null;
   for(let i=0;i<track.length-1;i++){
    const d1=km(entry,track[i])*1000;
    if(d1>35)continue;
    for(let j=i+1;j<track.length;j++){
     const d2=km(out,track[j])*1000;
     if(d2>35)continue;
     const score=d1+d2;
     if(!best||score<best.score)best={i,j,score};
    }
   }
   if(!best)return null;
   middle=track.slice(best.i,best.j+1);
  }
  const merged=[];
  for(const piece of [entrance.points,middle,exit.points]){
   if(!piece?.length)return null;
   if(merged.length&&km(merged.at(-1),piece[0])*1000>35)return null;
   merged.push(...(merged.length?piece.slice(1):piece));
  }
  const visible=bridgeGapPreview(merged,fromLeg,toLeg);
  if(km(fromLeg.at(-1),visible.points[0])*1000>25||km(toLeg[0],visible.points.at(-1))*1000>25)return null;
  return {...visible,source:deck?'android_moped_shared_reference':'android_approaches_cycling_deck_reference'};
 }catch(e){console.warn('Android橋参考形状の検証失敗',ref?.bridgeIndex,e);return null;}
}
// Compatibility with existing regression checks.
function androidInnoshimaPreview(ref,fromLeg,toLeg){
 return ref?.bridgeIndex===1?androidBridgePreview(ref,fromLeg,toLeg):null;
}
async function buildShimanamiPair(points,prefix=''){
 const {text}=await postApi('shimanami/island-legs',points);
 const data=JSON.parse(text);if(!data.islandLegsReady)throw new Error('島内道路をすべて計算できませんでした。');
 const sections=[],gpxs=data.islandLegs.map(leg=>decodeBase64Utf8(leg.gpxBase64));let previews=null;
 try{const resp=await postApi('shimanami/preview',points);previews=JSON.parse(resp.text);}catch(e){console.warn('しまなみ橋参考線の読み込み失敗:',e);}
 const bridgeRefs=(previews?.segments||[]).filter(s=>s.type==='cycling_bridge_reference'&&s.points?.length>=2);
 const islandPaths=gpxs.map(gpxPoints),guidance=[];
 for(let i=0;i<data.islandLegs.length;i++){
  const leg=data.islandLegs[i],xml=gpxs[i];sections.push({type:'road',points:islandPaths[i],color:'#06799b',width:5,label:`${prefix}${leg.island}の島内道路`,gpx:xml});
  guidance.push({name:leg.island,points:islandPaths[i],turnCues:gpxTurnCues(xml),bridgeAfter:i<data.bridgeHandoffs.length});
  if(i<data.bridgeHandoffs.length){const bridge=data.bridgeHandoffs[i],ref=bridgeRefs[i];if(ref){const android=androidBridgePreview(ref,islandPaths[i],islandPaths[i+1]);const visible=android||bridgeGapPreview(ref.points,islandPaths[i],islandPaths[i+1]);sections.push({type:'bridge',points:visible.points,color:android?'#b57a20':'#9460b8',dash:android?'7 4':'9 7',width:android?5:4,label:`${prefix}${bridge.bridge}（参考線・走行GPX対象外）`});for(const c of visible.connectors)sections.push({type:'bridge',points:c.points,color:'#e59a26',dash:'3 7',width:3,label:`${prefix}${bridge.bridge}：${c.meters}m 未確認接続補助線`});}}
 }
 return {sections,guidance,bridges:data.bridgeHandoffs.length};
}
async function calculateShimanami(points,version){setMessage('しまなみ島内道路と橋参考線を計算中…');const result=await buildShimanamiPair(points);if(version!==routePlanVersion)return;routeView('shimanami',result.sections,null,`しまなみ：島内${result.guidance.length}区間・橋${result.bridges}本。橋は参考表示のみ。GPXは島内道路ごとに保存できます。`);state.islandLegs=result.guidance;state.shimanamiPlanPoints=points.map(x=>x.slice());loadIslandGuidance(0);queueOfflineSave();}
async function calculateWaypointJourney(points,version){
 const sections=[],guidance=[];let bridgeCount=0;
 for(let i=0;i<points.length-1;i++){
  if(version!==routePlanVersion)return;
  setMessage(`経由地を順番に計算中：${i+1}/${points.length-1}区間…`);
  const pair=[points[i],points[i+1]];
  try{
   const {response,text}=await postApi('route',pair);
   if(version!==routePlanVersion)return;
   if((response.headers.get('content-type')||'').includes('json'))throw new Error('この区間は通常の走行GPXを生成できません');
   const road=gpxPoints(text);sections.push({type:'road',points:road,color:'#06799b',width:5,label:`${i+1}区間目：道路`,gpx:text});guidance.push({name:`${i+1}区間目`,points:road,turnCues:gpxTurnCues(text),bridgeAfter:false});
  }catch(error){
   if(!String(error.message||error).includes('しまなみ'))throw new Error(`${i+1}区間目：${error.message||error}`);
   const result=await buildShimanamiPair(pair,`${i+1}区間目・`);if(version!==routePlanVersion)return;sections.push(...result.sections);guidance.push(...result.guidance);bridgeCount+=result.bridges;
  }
 }
 if(version!==routePlanVersion)return;
 if(!sections.length)throw new Error('経由地ルートを作成できませんでした');
 routeView('shimanami',sections,null,`経由地${points.length-2}件を指定順に計算。道路${guidance.length}区間、橋${bridgeCount}回。島内GPXは区間別保存。橋参考線はGPX・音声案内へ含めません。`);
 state.islandLegs=guidance;state.shimanamiPlanPoints=points.map(x=>x.slice());loadIslandGuidance(0);if(typeof queueOfflineSave==='function')queueOfflineSave();
}

// GitHub Pages: plan the island roads with the older public BRouter protocol.
// Bridge shapes are Android-validated display references only. Never export
// or pass a cycling reference to the GPS turn-by-turn navigator.
async function calculateShimanamiWeb(points,version){
 if(typeof BNaviShimanamiWebRouter==='undefined'||typeof BNaviBridgeReferences==='undefined')throw Error('しまなみ橋参考資料が読み込まれていません。通信を確認してください。');
 const includesOnomichiMainland=points.some(p=>BNaviShimanamiWebRouter.journeyRegion?.(p)===-1||BNaviShimanamiWebRouter.isOnomichiMainland(p));
 setMessage(includesOnomichiMainland?
  'しまなみ：尾道大橋（国道317号）の一般道と島内道路・橋の接続を検証中…':
  'しまなみ：島内道路と橋の接続を検証中…');
 const result=await BNaviShimanamiWebRouter.compose(points,$('vehicle').value,state.activeRoutingMode,{
  geometry:BNaviShimanamiGeometry,refs:BNaviBridgeReferences,
  query:(pair,v,m)=>BNaviPublicBrouter.query(pair,v,m,fetch,null,state.activeRouteTuning),
  bridgePreview:androidBridgePreview,
  onProgress:step=>{if(version===routePlanVersion)setMessage(`しまなみ：道路 ${step.index}/${step.total} 区間を計算中。橋 ${step.bridgeTotal} 本の接続も検証します。`)}
 });
 if(version!==routePlanVersion)return;
 routeView('shimanami',result.sections,BNaviShimanamiWebRouter.planningGpx(result,points),`しまなみ：道路${result.roadSegments}区間・橋${result.bridges}本。${includesOnomichiMainland?'尾道駅付近と向島の接続は尾道大橋（一般道）を使用。渡船は含みません。':''}経由地${points.length-2}件は指定順。橋は原付通路の参考線で走行GPXと音声案内には入れません。道路区間別の計画GPXを保存できます。現地標識に従ってね。${result.warnings?.length?' 注意：'+result.warnings.join('／'):''}`);
 state.shimanamiWebBuilt=true;state.shimanamiPlanPoints=points.map(p=>p.slice());
 state.islandLegs=result.guidance;loadIslandGuidance(0);queueOfflineSave();
 $('shimanami-desk-tools').hidden=false;
}
function verifyShimanamiDesk(){
 const box=$('shimanami-desk-report');
 if(state.routeType!=='shimanami'||!state.shimanamiWebBuilt||!state.shimanamiPlanPoints?.length){box.textContent='公開BRouter方式でしまなみルートを計算してね。';return;}
 const report=BNaviShimanamiWebRouter.deskCheck({sections:state.routes,guidance:state.islandLegs,bridges:state.routes.filter(s=>s.type==='bridge'&&s.bridgeIndex).length},state.shimanamiPlanPoints);
 const title=report.ok?`参考線の接続確認OK：道路 ${report.islandRoads} 区間／橋 ${report.bridges} 本／登録地点 ${report.checkpoints} 件`:'机上検証エラー：'+report.errors.join('・');
 box.textContent=title+'\n'+report.steps.join('\n');
}
function setExample(which){clearResult();state.via=[];if(which==='hiroshima'){$('vehicle').value='1';updateModes();$('mode').value='1';updatePolicy();$('start').value='34.397340,132.459390';$('goal').value='34.406310,132.476000';}
 if(which==='shimanami'){$('vehicle').value='1';updateModes();$('mode').value='1';updatePolicy();$('start').value='34.389000,133.200000';$('goal').value='34.064000,132.995000';}
 if(which==='kanmon'){$('vehicle').value='0';updateModes();$('mode').value='1';updatePolicy();$('start').value='33.975115,130.947556';$('goal').value='33.951385,130.968889';}
 renderVia();refreshMap();fitMarkers();persist();setPick('start');setMessage('ルート例の地点を設定したよ。「ルート検索」で経路を計算できるよ。');}
async function refreshServer(){if(usePublicBrouter()){$('server-status').textContent='● 公開BRouter';$('server-status').classList.remove('bad');return;}try{const r=await fetch(apiUrl('status'),{cache:'no-store'});if(!r.ok)throw Error(`HTTP ${r.status}`);const d=await r.json();$('server-status').textContent=d.routeReady?'● 経路計算可能':'● 道路データがありません';$('server-status').classList.toggle('bad',!d.routeReady);}catch(e){$('server-status').textContent='● サーバーに接続できません';$('server-status').classList.add('bad');setMessage(hostedOnPages()?'オンライン経路サーバーは未接続です。GPXの読み込みとオフライン案内は使えます。':'BRouterサーバーへ接続できません。',true);}}
// Settings are persisted per device; no GPS or destination data are stored here.
const VOICE=window.BNaviVoiceSettings;
let voiceOptions=VOICE.load(localStorage);
function updateVoiceSettingsUI(){
 $('voice-on').checked=voiceOptions.enabled;
 for(const key of ['rate','volume','pitch'])$('voice-'+key).value=String(voiceOptions[key]);
 $('voice-rate-value').textContent=voiceOptions.rate.toFixed(2)+'倍';
 $('voice-volume-value').textContent=Math.round(voiceOptions.volume*100)+'%';
 $('voice-pitch-value').textContent=voiceOptions.pitch===1?'標準':voiceOptions.pitch.toFixed(2)+'倍';
 $('voice-select').value=voiceOptions.voice;
 if($('voice-select').selectedIndex<0)$('voice-select').value='auto';
}
function setVoiceOptions(p){voiceOptions=VOICE.save(localStorage,{...voiceOptions,...p});updateVoiceSettingsUI();$('voice-setting-message').textContent='設定を保存しました。';}
function refreshVoices(){
 const el=$('voice-select'),previous=voiceOptions.voice;
 el.replaceChildren(new Option('自動で選ぶ','auto'));
 const choices=window.speechSynthesis?.getVoices?.()||[];
 for(const v of choices.filter(v=>/^ja(?:-|_)/i.test(v.lang||''))){el.add(new Option(v.name||v.voiceURI,v.voiceURI));}
 el.value=previous;if(el.selectedIndex<0)el.value='auto';
}
function openSettings(){refreshVoices();updateVoiceSettingsUI();$('settings-dialog').showModal();}
$('settings-btn').addEventListener('click',openSettings);
$('nav-voice-settings').addEventListener('click',openSettings);
$('settings-close').addEventListener('click',()=>$('settings-dialog').close());
$('settings-dialog').addEventListener('click',e=>{if(e.target===$('settings-dialog'))$('settings-dialog').close();});
for(const key of ['rate','volume','pitch'])$('voice-'+key).addEventListener('input',e=>setVoiceOptions({[key]:Number(e.target.value)}));
$('voice-on').addEventListener('change',e=>setVoiceOptions({enabled:e.target.checked}));
$('voice-select').addEventListener('change',e=>setVoiceOptions({voice:e.target.value}));
$('voice-preview').addEventListener('click',()=>{const ok=speak('音声の速さを確認します。およそ百メートル先、右方向です。',true);$('voice-setting-message').textContent=ok?'テスト音声を再生中です。':'音声を再生できませんでした。';});
$('voice-reset').addEventListener('click',()=>{voiceOptions=VOICE.save(localStorage,VOICE.DEFAULTS);refreshVoices();updateVoiceSettingsUI();$('voice-setting-message').textContent='標準の設定に戻しました。';});
window.speechSynthesis?.addEventListener?.('voiceschanged',()=>{if($('settings-dialog').open)refreshVoices();});
refreshVoices();updateVoiceSettingsUI();
function speak(text,forced=false){
 // Radar shows position/distance silently. The user voice setting is preserved;
 // leaving radar restores ordinary guidance, without restarting GPS.
 if(!forced&&window.BNaviRideMode?.isRadarVisible?.())return false;
 if(!forced&&!voiceOptions.enabled)return false;
 if(!('speechSynthesis' in window)||!window.SpeechSynthesisUtterance){$('nav-status').textContent='音声を再生できません。';return false;}
 try{const synth=window.speechSynthesis;synth.cancel();const u=new SpeechSynthesisUtterance(text);
  VOICE.apply(u,voiceOptions,synth.getVoices?.()||[]);
  u.onerror=e=>{$('nav-status').textContent='音声の再生に失敗：'+(e.error||'音声が使えません')+'。';};
  synth.speak(u);return true;
 }catch(e){$('nav-status').textContent='音声を開始できません：'+e.message;return false;}
}
function speakWeather(text){if(!state.navActive||state.navPaused||state.finishing||state.rerouting||state.digDemo||state.demoTimer||state.awaitingBridge||window.BNaviRideMode?.isRadarVisible?.()||!voiceOptions.enabled)return false;try{const synth=window.speechSynthesis;if(!synth||!window.SpeechSynthesisUtterance||synth.speaking||synth.pending)return false;const u=new SpeechSynthesisUtterance(text);VOICE.apply(u,voiceOptions,synth.getVoices?.()||[]);synth.speak(u);return true}catch{return false}}
function weatherProgress(index,nearest,turnMeters){if(!state.navActive||state.digDemo||state.demoTimer)return;window.BNaviWeatherAlert?.tick({points:state.gpsPoints,cum:state.cumKm,index,accuracy:state.gpsAccuracy,nearestMeters:nearest*1000,turnMeters,blocked:state.navPaused||state.finishing||state.rerouting||state.awaitingBridge||!!window.BNaviRideMode?.isRadarVisible?.()||!voiceOptions.enabled});}
function canVoiceNavigate(){if(window.BNaviJourneyMode?.isDig())return Boolean(window.BNaviJourneyMode.hasAdopted?.());return (['normal','imported'].includes(state.routeType)&&state.gpsPoints.length>1)||(state.routeType==='shimanami'&&state.routes.some(s=>s.type==='road'))||(state.routeType==='kanmon50'&&state.islandLegs.length===2&&state.activeRoutingVehicle===0&&Number($('vehicle').value)===0);}
// Show a deliberately small navigation-only panel, rather than the route editor.
// GPS progress remains in the original #nav-status for normal editing and tests.
function manualDetourUnavailable(){
 if(state.rainLive)return '一時雨雲回避中は手動迂回できません';
 if(window.BNaviJourneyMode?.isDig())return window.BNaviJourneyMode.detourReason?.()||null;
 if(!state.navActive)return '音声案内中のみ利用できます';
 if(state.navPaused||state.finishing||state.rerouting)return '現在の案内処理が終わってから試してね';
 if(!['normal','shimanami'].includes(state.routeType))return '読込GPXや未確認の経路では迂回できません';
 if(state.shimanamiBigMode&&state.activeRoutingMode===3)return '高速優先の走行中は道路種別を確認できないため迂回できません';
 if(state.routeType==='shimanami'){
  if(state.awaitingBridge)return '橋区間は迂回できません。次の島内道路で利用してね';
  const road=state.islandLegs[state.islandIndex];
  if(!road?.points?.length||!Number.isInteger(road.sectionIndex)||state.routes[road.sectionIndex]?.type!=='road')
   return '橋に接続する一般道の区間が確認できません';
 }
 if(state.biwakoBridgeActive&&BNaviBiwakoBridge.isAhead(state.location,state.gpsPoints))
  return '琵琶湖大橋を通る案内中は橋までの手動迂回を一時停止しています';
 if(!usePublicBrouter())return '公開BRouterへの接続が必要です';
 if(!state.location||!Number.isFinite(state.gpsAccuracy)||state.gpsAccuracy>35)return 'GPS精度35m以内で現在地を取得してね';
 if(!state.gpsPoints||state.gpsPoints.length<2||!state.activeTargets.slice(state.targetIndex).length)
  return '経路または目的地を確認できません';
 return null;
}
function syncManualDetourButton(){
 const btn=$('nav-detour');if(!btn)return;
 const reason=manualDetourUnavailable();
 btn.disabled=Boolean(reason);
 btn.title=reason||'安全な場所で操作。約230m先の道路を避けて再探索します';
 btn.textContent=state.rerouting?'↪ 迂回を探索中…':'↪ 迂回を探す';
}
function syncNavigationHud(){
 const hud=$('navigation-hud');if(!hud)return;
 hud.hidden=!state.navActive;
 syncManualDetourButton();
 window.BNaviJourneyMode?.syncReverse?.();
 if(!state.navActive)return;
 const raw=($('nav-status').textContent||'').replace(/\s+/g,' ').trim();
 const step=raw.match(/次：([^約／（。]+)\s*約\s*([0-9.]+\s*(?:km|m))/);
 const stepLoose=raw.match(/次：([^／（。]+)/);
 const remain=raw.match(/(?:島内)?残り約\s*([0-9.]+\s*(?:km|m))/);
 const offRoute=raw.match(/経路まで約\s*([0-9.]+\s*(?:km|m))/);
 const island=raw.match(/しまなみ島内\s*([0-9]+\/[0-9]+)/);
 const bridge=/橋の入口|橋区間|橋の区間|橋渡り|橋の参考線/.test(raw);
 const failure=/GPSエラー|音声の再生に失敗|音声を開始できません/.test(raw);
 let main='音声案内中';
 if(failure)main='位置情報・音声を確認';
 else if(bridge)main='橋区間：現地標識を確認';
 else if(step)main=`${step[2].trim()}先 ${step[1].trim()}`;
 else if(stepLoose)main=stepLoose[1].trim();
 else if(/目的地に到着/.test(raw))main='目的地に到着';
 else if(!state.location)main='GPS取得中…';
 const parts=[];
 if(remain)parts.push('残り '+remain[1].trim());
 if(offRoute)parts.push('経路まで '+offRoute[1].trim());
 if(island)parts.push('島内 '+island[1]);
 if(window.BNaviJourneyMode?.isDig()&&state.activeTargets.length)parts.push('残り順序：'+state.activeTargets.slice(state.targetIndex).map(digTargetLabel).join(' → '));
 if(!parts.length)parts.push(!state.location?'現在地を取得中':state.turnCues.length?'GPS追従中':'右左折情報なし');
 $('navigation-hud-main').textContent=main;
 $('navigation-hud-sub').textContent=parts.join(' ／ ');
}
new MutationObserver(syncNavigationHud).observe($('nav-status'),{childList:true,characterData:true,subtree:true});
// The destination order is the user's via list followed by G. Do not edit S/G on arrival.
function beginTargetSequence(){
 const digStops=window.BNaviJourneyMode?.isDig()?window.BNaviJourneyMode.getAdoptedStops?.():null;
 const targets=[];
 if(!digStops&&state.routeType!=='imported')for(const v of state.via){try{targets.push(parsePoint(v))}catch{}}
 let goal=null;
 if(digStops)targets.push(...digStops.slice(1).map(p=>p.slice()));
 else if(state.routeType==='imported'&&state.gpsPoints.length)goal=state.gpsPoints.at(-1);
 else try{goal=inputPoint('goal')}catch{}
 if(!digStops&&['normal','imported'].includes(state.routeType)&&state.gpsPoints.length){
   const routeEnd=state.gpsPoints.at(-1);if(!goal||BNaviRideLogic.meters(goal,routeEnd)>150)goal=routeEnd;
 }
 if(goal)targets.push(goal);
 state.activeTargets=targets;state.targetIndex=0;state.navPaused=false;state.finishing=false;state.hasDeparted=false;
 state.digProgressIndex=0;state.digTargetIndices=window.BNaviJourneyMode?.isDig()&&state.routeType!=='shimanami'?BNaviDigRide.targetIndices(state.gpsPoints,digStops||window.BNaviJourneyMode.getPoints()):null;
 state.arrivalPolicy=new BNaviRideLogic.ArrivalPolicy();state.offRoutePolicy=new BNaviRideLogic.OffRoutePolicy();state.motionGate=new BNaviRideLogic.MotionGate();state.lastRerouteError=-Infinity;
}
function activeTarget(){return state.activeTargets[state.targetIndex]||null;}
function digTargetLabel(p){const stops=window.BNaviJourneyMode?.getAdoptedStops?.();if(!p||!stops?.length)return '';if(BNaviRideLogic.meters(p,stops[0])<1)return '拠点';const i=stops.slice(1,-1).findIndex(q=>BNaviRideLogic.meters(p,q)<1);return i<0?'経由地':'経由地'+(i+1);}
window.BNaviGetActiveDestination=activeTarget;
window.BNaviActiveTargetLabel=()=>window.BNaviJourneyMode?.isDig()?digTargetLabel(activeTarget()):state.targetIndex<state.activeTargets.length-1?'経由地 '+(state.targetIndex+1):'目的地';
window.BNaviInitRadarTargets=beginTargetSequence;
// Two accurate GPS fixes within 20m are required, so brief GPS jumps cannot finish a trip.
function observeDestination(position,accuracy,source='nav'){
 if(state.routeType==='kanmon50'&&(state.awaitingBridge||state.islandIndex!==1))return false;
 if(!state.activeTargets.length||state.navPaused||state.finishing)return false;
 const target=activeTarget();if(!target)return false;
 if(window.BNaviJourneyMode?.isDig()&&state.routeType==='shimanami'){const p=BNaviDigRide.progressIndex(state.gpsPoints,state.cumKm,position,state.digProgressIndex||0);if(accuracy<=35&&p.distanceMeters<=80)state.digProgressIndex=p.index;const remain=((state.cumKm.at(-1)||0)-(state.cumKm[state.digProgressIndex||0]||0))*1000;if(!BNaviDigIslandRide.checkpointReady(state.islandLegs[state.islandIndex],state.targetIndex,state.awaitingBridge,remain))return false;}else if(window.BNaviJourneyMode?.isDig()){const p=BNaviDigRide.progressIndex(state.gpsPoints,state.cumKm,position,state.digProgressIndex||0);if(accuracy<=35&&p.distanceMeters<=80)state.digProgressIndex=p.index;const goalIndex=state.digTargetIndices?.[state.targetIndex];if(!Number.isInteger(goalIndex)||(state.cumKm[goalIndex]||0)-(state.cumKm[state.digProgressIndex||0]||0)>.08)return false;}
 // A loop can begin and end at the same coordinate; never announce arrival on departure.
 if(state.targetIndex===state.activeTargets.length-1&&['normal','imported'].includes(state.routeType)&&state.gpsPoints.length>1){
   const start=state.gpsPoints[0],end=state.gpsPoints.at(-1);
   if(BNaviRideLogic.meters(start,end)<40&&(state.cumKm.at(-1)||0)>0.3){
     if(BNaviRideLogic.meters(position,start)>60)state.hasDeparted=true;
     if(!state.hasDeparted)return false;
   }
 }
 if(state.targetIndex===state.activeTargets.length-1&&window.BNaviJourneyMode?.isDig()&&state.routeType==='shimanami'&&state.islandIndex!==state.islandLegs.length-1)return false;
 if(!state.arrivalPolicy)state.arrivalPolicy=new BNaviRideLogic.ArrivalPolicy();
 if(!state.arrivalPolicy.observe(BNaviRideLogic.meters(position,target),accuracy))return false;
 const last=state.targetIndex>=state.activeTargets.length-1;
 window.BNaviWeatherAlert?.suspend();
 if(last){
   state.finishing=true;
   if(!state.digDemo)window.BNaviTrack?.stop(); // Final arrival, not the end of the spoken message.
   $('nav-status').textContent='目的地に到着しました。案内を終了します。';
   const demoArrival=state.digDemo;const demoArrivalToken=state.demoToken;const done=()=>{if(demoArrival){if(state.digDemo&&state.demoToken===demoArrivalToken)stopDigDemo('デモ：目的地に到着しました。');return}if(source==='radar'&&!state.navActive)window.BNaviRideMode?.stop?.();else stopVoiceGuidance(true);};
   // Keep the arrival message audible: stopVoiceGuidance cancels speech.
   announceArrival('目的地に到着しました。案内を終了します。',done);
 }else{
   state.navPaused=true;
   if(!state.digDemo)window.BNaviTrack?.stop(); // Do not log the visit while waiting at a waypoint.
   if(state.navActive){$('nav-status').textContent='経由地に到着しました。次の目的地を案内しますか？';}
   speak('経由地に到着しました。');
   const dialog=$('next-destination-dialog');
   $('next-destination-message').textContent=window.BNaviJourneyMode?.isDig()?digTargetLabel(target)+'に到着。次は'+digTargetLabel(state.activeTargets[state.targetIndex+1])+'です。案内を続けますか？':'次の目的地を案内しますか？';
   if(!dialog.open)dialog.showModal();
 }
 return true;
}
window.BNaviObserveDestination=observeDestination;
function announceArrival(message,onDone){
 // Completion must not wait on muted TTS: final arrival still ends guidance.
 if(window.BNaviRideMode?.isRadarVisible?.()||!voiceOptions.enabled||!window.speechSynthesis||!window.SpeechSynthesisUtterance){onDone();return;}
 try{const synth=window.speechSynthesis;synth.cancel();const u=new SpeechSynthesisUtterance(message);
  VOICE.apply(u,voiceOptions,synth.getVoices?.()||[]);
  let finished=false;const complete=()=>{if(finished)return;finished=true;onDone();};
  u.onend=complete;u.onerror=complete;
  synth.speak(u);
 }catch{onDone()}
}
$('next-destination-continue').addEventListener('click',()=>{
 $('next-destination-dialog').close();
 if(state.targetIndex<state.activeTargets.length-1){
   state.targetIndex++;state.arrivalPolicy.reset();state.offRoutePolicy?.reset();state.navPaused=false;
   if(state.routeType==='shimanami'&&!state.awaitingBridge){const leg=state.islandLegs[state.islandIndex];if(leg&&!leg.bridgeAfter&&leg.checkpointAfter===state.targetIndex&&state.islandIndex<state.islandLegs.length-1){state.islandIndex++;loadIslandGuidance(state.islandIndex);}}
   if(state.navActive){if(!state.digDemo)window.BNaviTrack?.start('nav');$('nav-status').textContent='次の目的地を案内します。';speak('次の目的地を案内します。');}
   else window.BNaviRideMode?.refreshTarget?.();
 }
});
$('next-destination-stop').addEventListener('click',()=>{
 $('next-destination-dialog').close();state.navPaused=false;
 if(state.navActive)stopVoiceGuidance(true);else window.BNaviRideMode?.stop?.();
});
$('next-destination-dialog').addEventListener('cancel',e=>e.preventDefault());
// Never reroute the displayed bridge reference. Reroute only the active
// BRouter-computed island road to its original road-leg endpoint.
async function rerouteShimanamiFromGps(){
 if(state.rerouting||!state.navActive||state.navPaused||state.finishing||state.awaitingBridge||!usePublicBrouter())return;
 const leg=state.islandLegs[state.islandIndex],current=state.location;
 if(!leg?.points?.length||!current)return;
 // Re-routing a mixed mainland/bridge approach must retain the original
 // verified gateway. Until that is supported, do not replace its road line.
 if(leg.wide||leg.mainlandCrossing){state.lastRerouteError=performance.now();$('nav-status').textContent='広域接続区間の自動再探索は停止中。安全な場所でルートを再検索してね。';return;}
 if(!BNaviShimanamiWebRouter.inArea(current))return;
 const finish=leg.points.at(-1);
 if(BNaviShimanamiWebRouter.island(current)!==BNaviShimanamiWebRouter.island(finish)){
  state.lastRerouteError=performance.now();$('nav-status').textContent='橋を渡る間は再探索しません。次の島でGPS案内を再開します。';return;
 }
 state.rerouting=true;
 const sectionIndex=leg.sectionIndex;
 $('nav-status').textContent='現在の島内道路を再探索中…';speak('島内道路を再探索します。');
 try{
  const result=await BNaviPublicBrouter.query([current.slice(),finish.slice()],state.activeRoutingVehicle??$('vehicle').value,state.activeRoutingMode??1,fetch,null,state.activeRouteTuning,
   state.manualDetour&&state.manualDetourLegIndex===state.islandIndex?{nogos:[state.manualDetour]}:null);
  BNaviShimanamiWebRouter.validateRoad({from:current,to:finish,island:BNaviShimanamiWebRouter.island(finish)},result.track);
  if(leg.bridgeAfter&&BNaviShimanamiWebRouter.meters(result.track.points.at(-1),finish)>25)throw Error('橋入口に正確につながらないため新経路を採用できません');
  if(!state.navActive||state.navPaused||state.islandLegs[state.islandIndex]!==leg)return;
  if(!Number.isInteger(sectionIndex)||state.routes[sectionIndex]?.type!=='road')throw Error('保存済み区間の位置が不正です');
  state.routes[sectionIndex]={...state.routes[sectionIndex],points:result.track.points,gpx:result.gpx,label:leg.name+'：再探索済み'};
  leg.points=result.track.points;leg.turnCues=result.track.cues||[];loadIslandGuidance(state.islandIndex);
  state.offRoutePolicy?.reset();refreshMap();queueOfflineSave();
  $('nav-status').textContent='島内道路を更新しました。次の橋の入口または目的地まで案内します。';speak('新しい島内ルートで案内を続けます。');
 }catch(e){state.lastRerouteError=performance.now();$('nav-status').textContent='島内ルートの再探索に失敗：'+String(e.message||e).slice(0,120);}
 finally{state.rerouting=false;state.offRoutePolicy?.markAttempt(performance.now());}
}
async function rerouteFromGps(){
 if(window.BNaviJourneyMode?.isDig())return;
 if(state.rerouting||!state.navActive||state.navPaused||!state.location||!['normal','imported'].includes(state.routeType))return;
 if(state.shimanamiBigMode&&state.manualDetour){
  state.lastRerouteError=performance.now();
  $('nav-status').textContent='迂回区間を走行中。元のルートに合流するまでは自動再探索を停止します。';
  return;
 }
 const dest=state.activeTargets.slice(state.targetIndex);
 if(!dest.length)return;
 const basePoints=[state.location.slice(),...dest];
 const bridgePending=state.biwakoBridgeActive&&typeof BNaviBiwakoBridge!=='undefined'&&
   BNaviBiwakoBridge.isAhead(state.location,state.gpsPoints);
 const points=basePoints;
 const bridgeVersion=routePlanVersion;
 if(needsDedicatedApi(points)&&usePublicBrouter()){
   $('nav-status').textContent='原付専用区間の再探索には専用経路サーバーが必要です。';return;
 }
 state.rerouting=true;
 const prevZoom=map.zoom,prevPos=state.location.slice();
 $('nav-status').textContent='ルートを再探索中…';
 speak('ルートを再探索します。');
 try{
  if(usePublicBrouter()){
   const cross=state.shimanamiBigMode&&Number(state.activeRoutingVehicle)===2&&
     typeof BNaviShimanamiBigRouter!=='undefined'&&BNaviShimanamiBigRouter.potential(points,2);
   const big=cross?await queryBigShimanami(points,state.activeRoutingMode??1,state.activeRouteTuning,routePlanVersion):null;
   const rerouteVehicle=state.activeRoutingVehicle??$('vehicle').value;
   const rerouteMode=state.shimanamiBigMode&&state.activeRoutingMode===3?1:state.activeRoutingMode??1;
   const rerouteOptions=state.manualDetour&&!state.shimanamiBigMode?{nogos:[state.manualDetour]}:null;
   const r=big?{track:big.track,gpx:big.gpx}:bridgePending
    ?await queryBiwakoRoad(points,rerouteVehicle,rerouteMode,null,state.activeRouteTuning,rerouteOptions,bridgeVersion)
    :await BNaviPublicBrouter.query(points,rerouteVehicle,rerouteMode,fetch,null,state.activeRouteTuning,rerouteOptions);
   if(bridgePending)BNaviBiwakoBridge.verify(r.track.points);
   if(points.length>2){
    const missed=points.slice(1,-1).map((p,i)=>({n:i+1,d:BNaviRideLogic.distanceToPolyline(p,r.track.points)})).filter(v=>v.d>300);
    if(missed.length)throw Error('リルートで経由地を通れません。残りの中継地点を維持します。');
   }
   if(!state.navActive||bridgeVersion!==routePlanVersion)return;
   const keepBig=state.shimanamiBigMode,keepDetour=state.manualDetour,keepBridge=bridgePending;
   routeView('normal',[{type:'road',points:r.track.points,color:'#06799b',width:5,label:'リルート済み道路経路',gpx:r.gpx}],r.gpx,'GPS現在地から再探索しました。',{keepView:true});
   state.shimanamiBigMode=keepBig;state.manualDetour=keepDetour;state.biwakoBridgeActive=keepBridge;
   if(keepBig)$('route-label').textContent='しまなみ島渡り';
  }else{
   const {response,text}=await postApi('route',points);
   if((response.headers.get('content-type')||'').includes('json'))throw Error('押し歩き・特殊経路は自動リルートできません。');
   const pts=gpxPoints(text);
   if(!state.navActive)return;
   routeView('normal',[{type:'road',points:pts,color:'#06799b',width:5,label:'リルート済み道路経路',gpx:text}],text,'GPS現在地から再探索しました。',{keepView:true});
  }
  map.center(...prevPos,prevZoom);refreshMap();state.offRoutePolicy?.reset();
  $('nav-status').textContent='ルートを更新しました。案内を続けます。';
  speak('新しいルートで案内を続けます。');
 }catch(e){state.lastRerouteError=performance.now();$('nav-status').textContent='再探索できません：'+String(e.message||e).slice(0,100)+'。安全な場所で確認してください。';}
 finally{state.rerouting=false;state.offRoutePolicy?.markAttempt(performance.now());}
}
async function requestShimanamiRoadLegDetour(origin,targets,version){
 if(typeof BNaviRoadLegDetour==='undefined'||typeof BNaviBridgeReferences==='undefined'){
  $('nav-status').textContent='しまなみ一般道の迂回モジュールがありません。PWAを再読み込みしてね';return;
 }
 const isIslandLeg=state.routeType==='shimanami',islandIndex=state.islandIndex;
 const leg=isIslandLeg?state.islandLegs[islandIndex]:null;
 const original=isIslandLeg?leg?.points:state.gpsPoints;
 const originalCues=isIslandLeg?leg?.turnCues:state.turnCues;
 let prepared;
 try{
  prepared=BNaviRoadLegDetour.prepare(origin,original,targets,{
   refs:BNaviBridgeReferences,bridgeAfter:Boolean(leg?.bridgeAfter)
  });
 }catch(error){
  $('nav-status').textContent='この場所では迂回できません：'+String(error?.message||error);return;
 }
 // Use the ordinary motorcycle BRF only for the local detour. Never alter the
 // original highway/bridge reference segments or reuse cycling bridge GPX.
 const vehicle=state.activeRoutingVehicle??Number($('vehicle').value);
 const mode=state.activeRoutingMode===3?1:state.activeRoutingMode??1;
 const tuning=state.activeRouteTuning?BNaviRouteTuning.normalize({
  ...state.activeRouteTuning,allowMotorway:false,allowToll:false
 },vehicle):null;
 state.rerouting=true;syncManualDetourButton();
 $('nav-status').textContent='前方の一般道だけ迂回して、約1.5km先の元ルートに合流する道を探索中…';
 speak('前方の一般道を避ける道を検索します。');
 try{
  if(!isIslandLeg){
   // The originally composed 126cc+ crossing profile can include E76 even on
   // a long mainland approach. Before patching, prove this local stretch is
   // also reachable by the ordinary motorcycle BRF with motorways forbidden.
   $('nav-status').textContent='今の道が一般道路として接続できるか確認中…';
   const probe=await BNaviPublicBrouter.query([origin,prepared.rejoin],vehicle,mode,fetch,null,tuning);
   if(version!==routePlanVersion||!state.navActive||state.navPaused)return;
   BNaviRoadLegDetour.validateGeneralRoad(prepared,probe.track);
  }
  $('nav-status').textContent='一般道の迂回ルートを探索中…';
  const response=await BNaviPublicBrouter.query([origin,prepared.rejoin],vehicle,mode,fetch,null,tuning,
   {nogos:[prepared.avoid]});
  if(version!==routePlanVersion||!state.navActive||state.navPaused||
     (isIslandLeg&&(state.islandLegs[islandIndex]!==leg||state.islandIndex!==islandIndex||state.awaitingBridge)))return;
  const merged=BNaviRoadLegDetour.merge(prepared,response.track,originalCues||[]);
  const gpx=BNaviPublicBrouter.gpxFromTrack(merged,'Shimanami road-only local detour');
  if(isIslandLeg){
   const sectionIndex=leg.sectionIndex;
   if(!Number.isInteger(sectionIndex)||state.routes[sectionIndex]?.type!=='road')
    throw Error('島内の道路区間が変更されました');
   state.routes[sectionIndex]={...state.routes[sectionIndex],points:merged.points,gpx,
     label:leg.name+'：一般道の手動迂回'};
   leg.points=merged.points;leg.turnCues=merged.cues;
   loadIslandGuidance(islandIndex);
  }else{
   const keepShimanami=state.shimanamiBigMode;
   const untouchedFollowingSections=state.routes.slice(1);
   routeView('normal',[{type:'road',points:merged.points,color:'#06799b',width:5,
    label:'しまなみへの一般道のみ迂回（後半の高速・橋は維持）',gpx},...untouchedFollowingSections],gpx,
    '一般道だけを迂回。橋と高速の元の接続は変更していません。',{keepView:true});
   state.shimanamiBigMode=keepShimanami;
   $('route-label').textContent='しまなみ島渡り';
  }
  state.manualDetour={...prepared.avoid,rejoin:prepared.rejoin};
  state.manualDetourLegIndex=isIslandLeg?islandIndex:null;
  state.offRoutePolicy?.reset();
  refreshMap();queueOfflineSave();
  $('nav-status').textContent='一般道を迂回して元ルートへ合流する道を設定したよ。橋・高速への接続は元のままだよ。';
  speak('一般道の迂回ルートへ案内します。元のルートへ合流します。');
 }catch(error){
  if(version===routePlanVersion&&state.navActive)
   $('nav-status').textContent='迂回を計算できません：'+String(error?.message||error).slice(0,145)+'。元の案内を維持しました。';
 }finally{
  state.rerouting=false;state.offRoutePolicy?.markAttempt(performance.now());syncManualDetourButton();
 }
}
async function requestManualDetour(){
 if(window.BNaviJourneyMode?.isDig())return window.BNaviJourneyMode.detour?.();
 const reason=manualDetourUnavailable();
 if(reason){$('nav-status').textContent=reason;return;}
 const version=routePlanVersion,origin=state.location.slice(),targets=state.activeTargets.slice(state.targetIndex).map(p=>p.slice());
 let avoid;
 try{avoid=BNaviManualDetour.plan(origin,state.gpsPoints,targets)}
 catch(e){$('nav-status').textContent='迂回できません：'+String(e?.message||e);return;}
 // A Shimanami trip must preserve all later bridge and motorway connections.
 if(state.routeType==='shimanami'||state.shimanamiBigMode)
  return requestShimanamiRoadLegDetour(origin,targets,version);
 const points=[origin,...targets];
 if(needsDedicatedApi(points)){$('nav-status').textContent='原付専用道路を含むため公開BRouterでの迂回は停止しました';return;}
 state.rerouting=true;syncManualDetourButton();
 $('nav-status').textContent='約'+avoid.aheadMeters+'m先を避けて、迂回ルートを検索中…';
 speak('前方の道路を避けて、迂回ルートを検索します。');
 try{
  const response=await BNaviPublicBrouter.query(points,state.activeRoutingVehicle??Number($('vehicle').value),
   state.activeRoutingMode??routingMode(),fetch,null,state.activeRouteTuning,{nogos:[avoid]});
  if(version!==routePlanVersion||!state.navActive||state.navPaused)return;
  BNaviManualDetour.verify(response.track.points,avoid);
  for(const [i,target] of targets.entries()){
   if(BNaviRideLogic.distanceToPolyline(target,response.track.points)>300)
    throw Error('経由地'+(i+1)+'を通らないルートは採用できません');
  }
  const view=state.location.slice(),zoom=map.zoom;
  routeView('normal',[{type:'road',points:response.track.points,color:'#06799b',width:5,
   label:'手動迂回道路ルート',gpx:response.gpx}],response.gpx,
   '前方の道路を避けたルートを計算したよ。',{keepView:true});
  state.manualDetour=avoid;
  map.center(...view,zoom);refreshMap();state.offRoutePolicy?.reset();
  $('nav-status').textContent='迂回ルートを表示したよ。音声案内を続けます。';
  speak('新しい迂回ルートで案内を続けます。');
 }catch(e){
  if(version===routePlanVersion&&state.navActive)
   $('nav-status').textContent='迂回を計算できません：'+String(e?.message||e).slice(0,125)+'。元のルートで案内を続けます。';
 }finally{
  state.rerouting=false;state.offRoutePolicy?.markAttempt(performance.now());syncManualDetourButton();
 }
}
$('nav-detour').addEventListener('click',()=>requestManualDetour().catch(e=>{
 $('nav-status').textContent='迂回処理に失敗しました：'+String(e?.message||e);state.rerouting=false;syncManualDetourButton();
}));
function clearPassedLocalDetour(position,accuracy){
 if(!state.manualDetour?.rejoin||!Number.isFinite(accuracy)||accuracy>35)return;
 if(BNaviManualDetour.meters(position,state.manualDetour.rejoin)<=65){
  state.manualDetour=null;state.manualDetourLegIndex=null;
 }
}
function observeOffRoute(position,accuracy){
 if(window.BNaviJourneyMode?.isDig())return;
 if(state.rainLive&&(state.shimanamiBigMode||state.routeType==='shimanami'))return;
 if(!state.navActive||state.navPaused||state.finishing||state.rerouting)return;
 // Only moving bikes can reroute: indoor GPS jumps cannot trigger new routes.
 if(!state.motionGate?.isMoving(performance.now())){state.offRoutePolicy?.reset();return;}
 if(!Number.isFinite(accuracy)||accuracy>35||performance.now()-state.lastRerouteError<45000)return;
 if(state.routeType==='shimanami'){
  // While crossing the bridge, distance from the island road is expected.
  if(state.awaitingBridge||!usePublicBrouter())return;
  const leg=state.islandLegs[state.islandIndex];if(!leg?.points?.length)return;
  const d=BNaviRideLogic.distanceToPolyline(position,leg.points);
  if(state.offRoutePolicy?.observe(d,accuracy,performance.now()))rerouteShimanamiFromGps();
  return;
 }
 if(!['normal','imported'].includes(state.routeType)||!state.gpsPoints.length)return;
 const d=BNaviRideLogic.distanceToPolyline(position,state.gpsPoints);
 if(state.offRoutePolicy?.observe(d,accuracy,performance.now()))rerouteFromGps();
}
function syncNavigationButtons(){const allowed=canVoiceNavigate();for(const id of ['nav-start','nav-start-quick'])$(id).disabled=!allowed||state.navActive;
 for(const id of ['nav-stop','nav-stop-quick'])$(id).disabled=!state.navActive;
 $('nav-start-quick').hidden=state.navActive;$('nav-stop-quick').hidden=!state.navActive;$('navigation-quickbar').hidden=!(allowed||state.navActive);
 document.body.classList.toggle('navigation-active',state.navActive);
 $('nav-radar-toggle').hidden=!state.navActive||state.digDemo;
 syncDigDemoControls();
 syncNavigationHud();
 window.BNaviRainGuideSession?.refresh?.();
}
function startVoiceGuidance(){
 if(window.BNaviRegionalRideSession?.active?.())return;
 if(state.digDemo)return;
 if(window.BNaviExplore?.isBrowsing())return;
 if(state.routeType==='shimanami'&&Number(window.BNaviJourneyMode?.isDig()?state.activeRoutingVehicle:$('vehicle').value)===2){
  $('nav-status').textContent='126cc以上では原付用の橋参考線を走行案内に利用できません。車種に合うルートを検索してね。';return;
 }
 if(!canVoiceNavigate()){$('nav-status').textContent='先に通常道路のルートを計算するか、案内用GPXを読み込んでね。';return;}
 if(!window.isSecureContext||!navigator.geolocation){$('nav-status').textContent='音声案内にGPSが必要です。HTTPSと位置情報の許可を確認してね。';return;}
 // Browser/iOS speech begins directly inside the button click, before any geolocation permission prompt.
 if(freeRideInProgress())window.BNaviRideMode?.stop?.(true);
 if(window.BNaviJourneyMode?.isDig())window.BNaviJourneyMode.restoreSession?.();if(window.BNaviJourneyMode?.isDig()&&state.routeType==='shimanami'){state.islandIndex=0;state.awaitingBridge=false;loadIslandGuidance(0);}beginTargetSequence();state.navActive=true;window.BNaviWeatherSession?.beginRide();window.BNaviTrack?.start('nav');state.saidCues=new Set();state.followGps=true;
 window.BNaviCloseRouteSheet?.();
 syncNavigationButtons();
 const hasHints=(state.routeType==='shimanami'||state.routeType==='kanmon50')?state.islandLegs.some(x=>x.turnCues?.length):state.turnCues.length>0;
 $('nav-status').textContent=hasHints?'音声案内中。GPS取得後、次の右左折を読み上げるよ。':'音声案内開始。GPXに右左折指示がないため、音声テストと現在位置表示のみ利用できます。';
 speak(hasHints?'音声案内を開始します。':'案内を開始します。右左折の音声情報がない経路です。');
 // A single main GPS watch also drives the map arrow / heading and free-running audio cues.
 startGps();
}
function stopVoiceGuidance(stopTracking=true){
 window.BNaviWeatherSession?.endRide();
 if(state.digDemo){stopDigDemo();return;}
 if($('next-destination-dialog').open)$('next-destination-dialog').close();
 if(state.navActive)window.BNaviTrack?.stop();state.navActive=false;state.navPaused=false;state.finishing=false;rainLiveRestoreOriginal();window.BNaviRideMode?.closeNavRadar?.();window.speechSynthesis?.cancel?.();if(stopTracking)stopGps();syncNavigationButtons();
 if(stopTracking)$('nav-status').textContent='案内終了。';
}
function voiceTest(){const ok=speak('音声テストです。およそ100メートル先、右方向です。',true);
 if(ok)$('nav-status').textContent='テスト音声を再生しています。速さや音量は「設定」で変更できます。';}

function cueText(desc){const name={'start':'出発です','destination':'目的地です','left':'左折です','right':'右折です','slight left':'やや左方向です','slight right':'やや右方向です','sharp left':'大きく左折です','sharp right':'大きく右折です','straight':'直進です','keep left':'左方向です','keep right':'右方向です','u-turn':'Uターンです'};return name[desc]||'この先、曲がり角です';}

/* Phase 14: virtual fixes drive the same ordered progress, arrival and bridge
 * handoff as real navigation. No geolocation watcher or track recorder calls. */
function demoEnabled(){return $('demo-enable')?.checked===true&&window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches===true&&!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent||'')&&!(navigator.maxTouchPoints>1&&/Mac/i.test(navigator.platform||''));}
function syncDigDemoControls(){
 const panel=$('dig-demo-controls');if(!panel)return;
 const dig=!!window.BNaviJourneyMode?.isDig?.(),enabled=demoEnabled();
 panel.hidden=!enabled||!state.digDemo;
 $('demo-on').hidden=!enabled;$('demo-off').hidden=!enabled;
 const quick=$('dig-demo-quick');if(quick){quick.hidden=!enabled||!dig||state.navActive||!window.BNaviJourneyMode?.hasAdopted?.();quick.disabled=!!window.BNaviJourneyMode?.isBusy?.()||freeRideInProgress();}
 if(!enabled)$('demo-on').disabled=true;else if(!dig)$('demo-on').disabled=state.navActive||!!state.demoTimer||!['normal','imported'].includes(state.routeType)||state.gpsPoints.length<2;else $('demo-on').disabled=!window.BNaviJourneyMode.hasAdopted?.()||state.navActive||freeRideInProgress()||window.BNaviJourneyMode.isBusy?.();
 $('demo-off').disabled=!state.demoTimer&&!state.digDemo;
 $('dig-demo-pause').textContent=state.demoPaused?'▶ 再生':'Ⅱ 一時停止';
 $('dig-demo-step').disabled=!state.demoPaused||state.navPaused||state.finishing||state.rerouting||!!window.BNaviJourneyMode?.isBusy?.();
 if($('dig-demo-jump'))$('dig-demo-jump').disabled=$('dig-demo-step').disabled;
}
function startDigDemo(){
 if(!demoEnabled())return;
 if(window.BNaviRegionalRideSession?.active?.())return;
 if(state.navActive||freeRideInProgress()||window.BNaviExplore?.isBrowsing()||!window.BNaviJourneyMode?.hasAdopted?.()||window.BNaviJourneyMode?.isBusy?.())return;
 stopGps();stopDemo();window.BNaviJourneyMode.restoreSession?.();
 if(state.routeType==='shimanami'){state.islandIndex=0;state.awaitingBridge=false;loadIslandGuidance(0);}
 if(state.gpsPoints.length<2)return;
 beginTargetSequence();state.digDemo=true;state.demoToken=(state.demoToken||0)+1;state.demoPaused=true;state.demoTrack=null;state.demoDistance=0;state.navActive=true;state.followGps=true;state.gpsAccuracy=5;
 state.demoTimer=setInterval(()=>{if(!state.demoPaused)digDemoTick(Number($('dig-demo-speed').value)||20)},250);
 digDemoTick(0);syncNavigationButtons();
 $('nav-status').textContent='ディグデモ：一時停止中。再生または一歩進むを押してください。実走記録には保存しません。';
}
function stopDigDemo(message='ディグデモを終了しました。'){
 if(!state.digDemo)return;
 if(state.demoTimer!=null)clearInterval(state.demoTimer);
 state.demoTimer=null;state.digDemo=false;state.demoPaused=false;state.demoTrack=null;state.demoDistance=0;
 state.navActive=false;state.navPaused=false;state.finishing=false;state.location=null;state.gpsAccuracy=Infinity;state.lastGpsFixAt=0;
 if($('next-destination-dialog').open)$('next-destination-dialog').close();
 window.speechSynthesis?.cancel?.();window.BNaviJourneyMode?.restoreSession?.();if(state.routeType==='shimanami'){state.islandIndex=0;state.awaitingBridge=false;loadIslandGuidance(0);}
 map.setGpsHeading(null);refreshMap();$('gps-status').textContent='デモ停止';$('nav-status').textContent=message;syncNavigationButtons();
}
function digDemoTick(distance){
 if(!state.digDemo||!state.navActive||state.navPaused||state.finishing)return;
 if(state.rerouting||window.BNaviJourneyMode?.isBusy?.()){state.demoPaused=true;syncDigDemoControls();return;}
 // Bridge reference is not road guidance. Feed the next island entry only
 // after a distinct simulated bridge handoff step.
 if(state.awaitingBridge){
  const next=state.islandLegs[state.islandIndex+1];if(!next)return;
  state.location=next.points[0].slice();state.gpsAccuracy=5;updateGpsProgress(true);state.demoTrack=null;refreshMap();return;
 }
 const points=state.gpsPoints,cum=state.cumKm;if(points.length<2||cum.length!==points.length)return;
 if(state.demoTrack!==points){state.demoTrack=points;state.demoDistance=0;}
 const end=cum.at(-1)||0;
 // Stop at each checkpoint, including closely spaced ones, to supply the two
 // accurate fixes required by the real arrival policy.
 let cap=end;
 if(state.routeType!=='shimanami'){const i=state.digTargetIndices?.[state.targetIndex];if(Number.isInteger(i))cap=Math.min(end,cum[i]);}
 const target=state.activeTargets[state.targetIndex];
 state.demoDistance=BNaviDigDemo.advance(state.demoDistance,distance/1000,cap);
 const fix=BNaviDigDemo.vertexAt(points,cum,state.demoDistance);
 const pos=fix?.point;
 if(!pos)return;
 state.location=pos;state.gpsAccuracy=5;state.lastGpsFixAt=Date.now();
 if(state.demoDistance>.06||state.islandIndex>0)state.hasDeparted=true;
 $('gps-status').textContent='仮想GPS ±5m（デモ）';
 if(state.followGps)map.center(...pos,Math.max(map.zoom,14));refreshMap();
 const arrived=observeDestination(pos,5,'demo');
 if(!arrived&&!state.navPaused&&!state.finishing)updateGpsProgress(true);
 if(state.digDemo&&state.demoTrack===state.gpsPoints&&state.demoDistance>=cap-1e-8&&target&&BNaviRideLogic.meters(pos,target)>20&&((state.routeType!=='shimanami')||state.islandLegs[state.islandIndex]?.checkpointAfter===state.targetIndex+1)){
  state.demoPaused=true;$('nav-status').textContent='デモ停止：道路終点と経由地が20m以上離れています。地点を道路上に指定してください。';
 }
 syncDigDemoControls();
}
function bindDigDemo(){
 const toggle=$('demo-enable');if(toggle){toggle.checked=false;toggle.addEventListener('change',()=>{if(!demoEnabled())stopDemo();syncDigDemoControls()});window.matchMedia?.('(hover: hover) and (pointer: fine)')?.addEventListener?.('change',()=>{if(!demoEnabled()){toggle.checked=false;stopDemo()}syncDigDemoControls()});}
 window.addEventListener('pageshow',()=>{if(toggle&&!state.demoTimer){toggle.checked=false;syncDigDemoControls()}});
 $('dig-demo-quick')?.addEventListener('click',startDigDemo);
 $('dig-demo-jump')?.addEventListener('click',()=>{if(state.digDemo&&state.demoPaused)digDemoTick(500)});
 $('dig-demo-pause')?.addEventListener('click',()=>{if(!state.digDemo)return;state.demoPaused=!state.demoPaused;syncDigDemoControls()});
 $('dig-demo-step')?.addEventListener('click',()=>{if(state.digDemo&&state.demoPaused)digDemoTick(20)});
}

function startDemo(){if(!demoEnabled())return;if(window.BNaviRegionalRideSession?.active?.())return;if(window.BNaviJourneyMode?.isDig()){startDigDemo();return;}if(!['normal','imported'].includes(state.routeType)||!state.gpsPoints.length)return;stopVoiceGuidance(false);stopGps();stopDemo();state.demoIndex=0;state.saidCues=new Set();state.gpsAccuracy=0;$('demo-on').disabled=true;$('demo-off').disabled=false;state.demoTimer=setInterval(()=>{state.demoIndex=Math.min(state.gpsPoints.length-1,state.demoIndex+Math.max(1,Math.floor(state.gpsPoints.length/260)));state.location=state.gpsPoints[state.demoIndex];const prev=state.gpsPoints[Math.max(0,state.demoIndex-1)],cur=state.location;if(km(prev,cur)>.002){const r=Math.PI/180,d=(cur[1]-prev[1])*r,la=prev[0]*r,lb=cur[0]*r;const h=(Math.atan2(Math.sin(d)*Math.cos(lb),Math.cos(la)*Math.sin(lb)-Math.sin(la)*Math.cos(lb)*Math.cos(d))/r+360)%360;map.setGpsHeading(h);if(state.orientation==='head')map.setBearing(-h);}map.center(...state.location,Math.max(map.zoom,14));refreshMap();updateGpsProgress(true);if(state.demoIndex>=state.gpsPoints.length-1){stopDemo();$('nav-status').textContent='案内デモ：目的地に到着。';speak('目的地に到着しました');}},175);updateGpsProgress(true);}
// Android ShimanamiIslandHandoff: pause <=65m from current leg end AND <=160m remaining;
// resume <=90m from next island leg start. Bridge reference line is never a navigable GPX.
function loadIslandGuidance(i){
 // The avoidance area belongs to this road leg, never to any bridge or next island.
 if(state.manualDetourLegIndex!==null&&state.manualDetourLegIndex!==i){
  state.manualDetour=null;state.manualDetourLegIndex=null;
 }
 const leg=state.islandLegs[i];if(!leg)return;
 state.digProgressIndex=0;const navTrack=window.BNaviJourneyMode?.isDig()?BNaviDigRide.densify({points:leg.points,cues:leg.turnCues}):{points:leg.points,cues:leg.turnCues};state.gpsPoints=navTrack.points;state.turnCues=navTrack.cues;state.saidCues=new Set();state.cumKm=[];
 for(let j=0;j<state.gpsPoints.length;j++)state.cumKm[j]=(state.cumKm[j-1]||0)+(j?km(state.gpsPoints[j-1],state.gpsPoints[j]):0);
}
function updateShimanamiGuidance(){
 const push=state.routeType==='kanmon50';
 if(state.navPaused||state.finishing||!state.location||!state.islandLegs.length)return;
 // Ignore low-precision fixes for gate changes. This is not a proof of legal bridge access.
 const goodFix=state.gpsAccuracy<=35;
 const i=state.islandIndex,leg=state.islandLegs[i];
 if(state.awaitingBridge){
  const next=state.islandLegs[i+1];if(!next)return;
  const d=km(state.location,next.points[0])*1000;
  if(goodFix&&d<=90){
   state.islandIndex=i+1;state.awaitingBridge=false;loadIslandGuidance(i+1);
   if(state.navActive)speak(push?'人道出口付近の地上です。道路標識と安全を確認して、一般道の案内を再開します':'次の島に入りました。一般道の音声案内を再開します');
  }else{$('nav-status').textContent=push?'関門人道：エンジン停止・押し歩き。地上の出口付近でGPSを取得するまで道路案内停止中。':`しまなみ：橋区間の道路音声は停止中。${next.name}の開始地点まで約${Math.round(d)}m。現地原付道標識を優先してね。`;return;}
 }
 const active=state.islandLegs[state.islandIndex],pts=state.gpsPoints,cum=state.cumKm;
 let nearest=Infinity,index=0;
 if(window.BNaviJourneyMode?.isDig()){const p=BNaviDigRide.progressIndex(pts,cum,state.location,state.digProgressIndex||0);if(goodFix&&p.distanceMeters<=80)state.digProgressIndex=p.index;index=state.digProgressIndex||0;nearest=p.distanceMeters/1000;}else for(let j=0;j<pts.length;j++){const d=km(state.location,pts[j]);if(d<nearest){nearest=d;index=j;}}
 const remaining=Math.max(0,(cum.at(-1)||0)-(cum[index]||0))*1000;
 const endpointDistance=km(state.location,pts.at(-1))*1000;
 if(goodFix&&!active.checkpointAfter&&state.islandIndex<state.islandLegs.length-1&&!active.bridgeAfter&&endpointDistance<=90&&remaining<=160&&nearest<=.08){state.islandIndex++;loadIslandGuidance(state.islandIndex);if(state.navActive)speak('経由地を通過しました。次の区間を案内します');return;}
 if(state.navActive&&goodFix&&active.bridgeAfter&&state.islandIndex<state.islandLegs.length-1&&endpointDistance<=65&&remaining<=160&&nearest<=.08){
  state.awaitingBridge=true;window.BNaviWeatherAlert?.suspend();if(state.navActive)window.speechSynthesis?.cancel();
  if(state.navActive)speak(push?'関門人道入口付近です。エンジンを止めて押し歩きしてください。地上の出口まで道路案内を停止します':'橋の入口付近です。ここからは現地の原付道標識を確認してください。橋の区間は音声案内を一時停止します');
  $('nav-status').textContent=push?'関門人道入口付近：エンジン停止・押し歩き。出口側地上で道路案内再開。':'しまなみ：橋の入口付近。島内音声停止中。次の島に入ったらGPSで自動再開します。';return;
 }
 const next=state.turnCues.find(c=>c.offset>=index&&c.desc!=='destination');let info='',weatherTurnDistance=Infinity;
 if(next){const at=Math.min(pts.length-1,Math.max(0,next.offset));const until=Math.max(0,Math.round(1000*((cum[at]||0)-(cum[index]||0))),Math.round(BNaviRideLogic.meters(state.location,pts[at])));weatherTurnDistance=until;info=`／次：${cueText(next.desc)} 約${until}m`;
 if(state.navActive&&goodFix&&nearest<.08){
 if(until<=20&&until>=0&&nearest<.035&&state.gpsAccuracy<=25&&!state.saidCues.has('now-'+next.offset)){state.saidCues.add('now-'+next.offset);state.saidCues.add(next.offset);speak(cueText(next.desc));}
 else if(until<=130&&!state.saidCues.has(next.offset)){state.saidCues.add(next.offset);speak(`およそ${Math.max(10,Math.round(until/10)*10)}メートル先、${cueText(next.desc)}`);}
 }}
 weatherProgress(index,nearest,weatherTurnDistance);
 $('nav-status').textContent=`${push?'関門・一般道':'しまなみ島内'} ${state.islandIndex+1}/${state.islandLegs.length}：${active.name}／島内残り約${Math.round(remaining)}m／道路から約${Math.round(nearest*1000)}m${info}${!goodFix?'（GPS精度不足のため自動切替保留）':''}`;
}
function stopDemo(){if(state.digDemo){stopDigDemo();return;}if(state.demoTimer!=null)clearInterval(state.demoTimer);state.demoTimer=null;$('demo-off').disabled=true;$('demo-on').disabled=!['normal','imported'].includes(state.routeType);}
function showGpsMessage(message,ms=0){const el=$('map-gps-message');el.textContent=message;el.hidden=false;if(window.bnaviGpsMessageTimeout)clearTimeout(window.bnaviGpsMessageTimeout);if(ms)window.bnaviGpsMessageTimeout=setTimeout(()=>el.hidden=true,ms);}
// Double tap the current-location control to register the GPS point.
// Single tap retains the existing GPS-follow behavior.
let lastLocationTapAt=0,locationSelectionPending=false;
function selectCurrentGpsPoint(){
 if(window.BNaviExplore?.isBrowsing())return;
 if(locationSelectionPending)return;
 if(!window.isSecureContext||!navigator.geolocation){
  showGpsMessage('現在地の地点登録には、HTTPSと位置情報の許可が必要だよ。',4000);return;
 }
 const open=(lat,lon,accuracy)=>{
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<20||lat>46||lon<122||lon>154){
   showGpsMessage('現在地の座標を確認できなかったよ。',4000);return;
  }
  if(Number.isFinite(accuracy)&&accuracy>100)showGpsMessage('GPS精度が約±'+Math.round(accuracy)+'mだよ。地点を確認して登録してね。',5500);
  window.BNaviSelectMapPoint?.({lat,lon});
 };
 if(Array.isArray(state.location)&&Date.now()-(state.lastGpsFixAt||0)<5000&&state.gpsAccuracy<=60){
  open(state.location[0],state.location[1],state.gpsAccuracy);return;
 }
 locationSelectionPending=true;
 showGpsMessage('登録する現在地を取得中…',3000);
 navigator.geolocation.getCurrentPosition(
  pos=>{locationSelectionPending=false;open(pos.coords.latitude,pos.coords.longitude,pos.coords.accuracy);},
  err=>{locationSelectionPending=false;showGpsMessage(err.code===1?'位置情報が許可されていないよ。端末の設定を確認してね。':'現在地を取得できなかったよ。もう一度試してね。',4500);},
  {enableHighAccuracy:true,maximumAge:0,timeout:12000}
 );
}
function handleLocationTap(){
 const now=performance.now();
 if(now-lastLocationTapAt<=650){
  lastLocationTapAt=0;selectCurrentGpsPoint();return;
 }
 lastLocationTapAt=now;startGps();
}
window.BNaviHandleLocationTap=handleLocationTap;
let gpsWatchGeneration=0;
function startGps(){
 if(state.digDemo)return;
 stopDemo();
 if(freeRideInProgress())return; // Free ride owns its watcher.
 if(state.watchId!=null){state.followGps=true;if(state.location){map.center(...state.location,Math.max(map.zoom,16));refreshMap();showGpsMessage('現在地に移動しました',2500);}return;}
 if(!window.isSecureContext){showGpsMessage('現在地を取得できません。スマホではHTTPSが必要です（PCのlocalhostは例外）。');$('gps-status').textContent='HTTPS接続が必要';return;}
 if(!navigator.geolocation){showGpsMessage('このブラウザでは位置情報を利用できません。');$('gps-status').textContent='GPS非対応';return;}
 state.followGps=true;state.gpsNotified=false;state.heading={heading:null,at:-Infinity};map.setGpsHeading(null);showGpsMessage('現在地を取得中…位置情報の許可を確認してね。');
 const generation=++gpsWatchGeneration;
 const ok=pos=>{if(generation!==gpsWatchGeneration)return;if(state.digDemo)return;if(state.navActive&&!state.navPaused&&!state.finishing)window.BNaviTrack?.add(pos);state.location=[pos.coords.latitude,pos.coords.longitude];state.gpsAccuracy=pos.coords.accuracy;state.lastGpsSpeed=pos.coords.speed;state.lastGpsFixAt=Date.now();updateHeadingFromPosition(pos);state.motionGate?.observe(state.location,state.gpsAccuracy,pos.coords.speed,performance.now());$('gps-status').textContent=`位置取得 ±${Math.round(pos.coords.accuracy)}m${Number.isFinite(state.heading.heading)?'・進行方位あり':'・方位待ち'}`;if(state.followGps)map.center(...state.location,Math.max(map.zoom,16));refreshMap();if(window.BNaviRegionalRideSession?.active?.()){window.BNaviRegionalRideSession.observe(pos);return}window.BNaviRideMode?.updateNavigationRadar?.(state.location,state.heading.heading);const arrived=(state.navActive&&!state.navPaused)?observeDestination(state.location,state.gpsAccuracy,'nav'):false;if(!arrived&&!state.navPaused&&!state.finishing)updateGpsProgress();if(!arrived){clearPassedLocalDetour(state.location,state.gpsAccuracy);observeOffRoute(state.location,state.gpsAccuracy);}window.BNaviRainGuideSession?.refresh?.();if(!state.gpsNotified){showGpsMessage(`現在地を表示中（精度 ±${Math.round(pos.coords.accuracy)}m）`,3300);state.gpsNotified=true;}};
 const err=x=>{if(generation!==gpsWatchGeneration)return;const msg=x.code===1?'位置情報が拒否されています。ブラウザのサイト設定で許可してね。':x.code===2?'位置を取得できません。GPS・通信・端末の位置情報設定を確認してね。':'取得が時間切れです。屋外などで再試行してね。';$('gps-status').textContent='GPS失敗';showGpsMessage(msg);if(state.navActive){stopVoiceGuidance(false);$('nav-status').textContent='GPSエラー：'+msg;}stopGps();};
 $('gps-on').disabled=true;$('gps-off').disabled=false;state.watchId=navigator.geolocation.watchPosition(ok,err,{enableHighAccuracy:true,maximumAge:2000,timeout:15000});
}
function stopGps(){window.BNaviRegionalRideSession?.stop?.();if(state.digDemo){stopDigDemo();return}if(state.navActive)stopVoiceGuidance(false);++gpsWatchGeneration;if(state.watchId!=null)navigator.geolocation.clearWatch(state.watchId);state.watchId=null;state.location=null;state.lastGpsFixAt=0;map.setGpsHeading(null);refreshMap();$('gps-on').disabled=false;$('gps-off').disabled=true;$('gps-status').textContent='追従停止';}
function updateGpsProgress(demo=false){if(!state.location||state.navPaused||state.finishing)return;if(window.BNaviJourneyMode?.isDig()&&!window.BNaviJourneyMode.hasAdopted?.())return;if(state.routeType==='shimanami'||state.routeType==='kanmon50'&&state.islandLegs.length===2){updateShimanamiGuidance();return;}if(!['normal','imported'].includes(state.routeType)||state.gpsPoints.length<2){$('nav-status').textContent='現在地を表示中。橋の参考線・人道はGPS走行案内に利用しません。';return;}let nearest=Infinity,index=0;const pts=state.gpsPoints;if(window.BNaviJourneyMode?.isDig()){const p=BNaviDigRide.progressIndex(pts,state.cumKm,state.location,state.digProgressIndex||0);if(state.gpsAccuracy<=35&&p.distanceMeters<=80)state.digProgressIndex=p.index;index=state.digProgressIndex||0;nearest=p.distanceMeters/1000;}else for(let i=0;i<pts.length;i++){const d=km(state.location,pts[i]);if(d<nearest){nearest=d;index=i;}}const cum=state.cumKm,remaining=(cum.at(-1)||0)-(cum[index]||0);const next=state.turnCues.find(c=>c.offset>=index&&c.desc!=='destination');let instruction='',weatherTurnDistance=Infinity;if(next){const nextIndex=Math.min(pts.length-1,Math.max(0,next.offset));const until=Math.max(0,Math.round(1000*((cum[nextIndex]||0)-(cum[index]||0))),Math.round(BNaviRideLogic.meters(state.location,pts[nextIndex])));weatherTurnDistance=until;instruction=`／次：${cueText(next.desc)} 約${until}m`;if((state.navActive||demo)&&state.gpsAccuracy<=35&&nearest<.08){
 if(until<=20&&until>=0&&nearest<.035&&state.gpsAccuracy<=25&&!state.saidCues.has('now-'+next.offset)){state.saidCues.add('now-'+next.offset);state.saidCues.add(next.offset);speak(cueText(next.desc));}
 else if(until<=130&&!state.saidCues.has(next.offset)){state.saidCues.add(next.offset);speak(`およそ${Math.max(10,Math.round(until/10)*10)}メートル先、${cueText(next.desc)}`);}
 }}if(!demo)weatherProgress(index,nearest,weatherTurnDistance);$('nav-status').textContent=`${demo?'案内デモ':'GPS'}：経路まで約${Math.round(nearest*1000)}m／残り約${remaining.toFixed(1)}km${instruction}${nearest>.08?'（経路から離れています）':''}。GPX指示に基づく概算案内。`;}
$('vehicle').addEventListener('change',()=>{invalidateDisplayedRoute('排気量');updateModes();updateTuningUI();updatePresetUI('');$('preset-name').value='';persist();});$('mode').addEventListener('change',()=>{invalidateDisplayedRoute('走り方');chooseCustom(false);updateCustomRouteUI();updatePolicy();persist();});
$('start').addEventListener('input',()=>{updatePointSummaries();refreshMap();persist();});$('goal').addEventListener('input',()=>{updatePointSummaries();refreshMap();persist();});
$('clear-vias').addEventListener('click',()=>{state.via=[];renderVia();refreshMap();persist();});
$('calculate').addEventListener('click',calculate);// Registered before mobile-ui.js: suppress any stale legacy onclick still cached by an older PWA.
$('swap-endpoints').addEventListener('click',(event)=>{
 event.stopImmediatePropagation();
 swapEndpointsAndClearVias().catch(e=>setMessage('地点の交換に失敗しました：'+String(e?.message||e),true));
});bindFullRouteClear();$('clear-route').addEventListener('click',()=>{routePlanVersion++;clearResult();$('calculate').disabled=false;setMessage('結果だけ消したよ。出発地・目的地・経由地は残してあります。');});$('save-gpx').addEventListener('click',()=>{if(state.currentGpx)downloadGpx(state.currentGpx,'B_Navi_route.gpx');});
for(const id of ['hiroshima','shimanami','kanmon'])$(`sample-${id}`).addEventListener('click',()=>setExample(id));
$('zoom-in').addEventListener('click',()=>map.setZoom(map.zoom+1));$('zoom-out').addEventListener('click',()=>map.setZoom(map.zoom-1));$('center-hiroshima').addEventListener('click',()=>map.center(34.4,132.46,11));$('map-location').addEventListener('click',handleLocationTap);$('nav-radar-toggle').addEventListener('click',()=>window.BNaviRideMode?.openNavRadar?.());$('compass-reset').addEventListener('click',()=>setOrientationMode('north'));$('help-btn').addEventListener('click',()=>$('help-dialog').showModal());$('gps-on').addEventListener('click',startGps);$('gps-off').addEventListener('click',stopGps);$('demo-on').addEventListener('click',startDemo);$('demo-off').addEventListener('click',stopDemo);for(const id of ['nav-start','nav-start-quick'])$(id).addEventListener('click',startVoiceGuidance);for(const id of ['nav-stop','nav-stop-quick'])$(id).addEventListener('click',()=>stopVoiceGuidance(true));for(const id of ['voice-test','voice-test-quick'])$(id).addEventListener('click',voiceTest);
let restoringOffline=false;
let offlineSaveTimer=null;
function offlinePayload(){return {type:state.routeType,activeRouteTuning:state.activeRouteTuning,activeRoutingVehicle:state.activeRoutingVehicle,activeRoutingMode:state.activeRoutingMode,customRouting:state.customRouting,shimanamiBigMode:state.shimanamiBigMode,sections:state.routes.map(x=>({type:x.type,points:x.points,color:x.color,width:x.width,dash:x.dash,label:x.label,gpx:x.gpx,bridgeIndex:x.bridgeIndex,referenceOnly:x.referenceOnly,stageCheckpoint:x.stageCheckpoint})),mainGpx:state.currentGpx,shimanamiPlanPoints:state.shimanamiPlanPoints,shimanamiWebBuilt:state.shimanamiWebBuilt,islandLegs:state.islandLegs.map(x=>({name:x.name,points:x.points,turnCues:x.turnCues,bridgeAfter:x.bridgeAfter,sectionIndex:x.sectionIndex,checkpointAfter:x.checkpointAfter,wide:!!x.wide,mainlandCrossing:x.mainlandCrossing||null}))}}
function queueOfflineSave(){if(state.rainLive)return;if(restoringOffline||window.BNaviJourneyMode?.isDig())return;if(offlineSaveTimer)clearTimeout(offlineSaveTimer);offlineSaveTimer=setTimeout(()=>saveOfflineRoute(),200)}
async function saveOfflineRoute(){if(state.routeType==='regional-preview'){$('offline-status').textContent='この区間別計画は走行用に保存できません。';return}if(state.rainLive){$('offline-status').textContent='一時雨雲回避は保存しません。案内終了後に元の経路を保存してください。';return}if(window.BNaviJourneyMode?.isDig())return;try{if(!state.routeType||!state.routes.length)throw Error('ルートまたはGPXを先に読み込んでね');await BNaviOfflineRouteStore.save(offlinePayload());$('offline-status').textContent='この端末に経路を保存したよ。通信がなくても読み込めます。'}catch(e){$('offline-status').textContent='端末保存できませんでした：'+e.message}}
function storedRouteMismatch(data,vehicle,mode,currentPrefs){
 if(!data||data.activeRoutingVehicle===undefined||data.activeRoutingVehicle===null||
   ![0,1,2].includes(Number(data.activeRoutingVehicle)))
  return '前回の保存ルートは車種が確認できないため自動表示しなかったよ。ルート検索で再計算してね。';
 const saved=Number(data.activeRoutingVehicle),names=['50cc','51〜125cc','126cc以上'];
 if(saved!==vehicle)
  return '前回の保存ルートは'+names[saved]+'用。現在の'+names[vehicle]+'とは違うため表示せずに残してあるよ。ルート検索で再計算してね。';
 if(data.type==='shimanami'&&saved===2)
  return '原付用の橋参考線を126cc以上の経路として表示できません。しまなみ島渡りモードで再計算してね。';
 if(Number.isInteger(data.activeRoutingMode)&&data.activeRoutingMode!==mode)
  return '前回の保存ルートは別の走り方で計算したもの。現在の設定では表示せず、ルート検索で再計算してね。';
 if(currentPrefs){
  const base=x=>({view:x?.view||'normal',ride:x?.ride||'normal',cruiseWidth:x?.cruiseWidth||'standard',backroad:x?.backroad===true,coast:x?.coast===true,signalUltra:x?.signalUltra===true});
  const selected=base(currentPrefs),old=base(data.activeRouteTuning?.preferences);
  if(selected.view!==old.view||selected.ride!==old.ride||selected.cruiseWidth!==old.cruiseWidth||selected.backroad!==old.backroad||selected.coast!==old.coast||selected.signalUltra!==old.signalUltra)
   return '前回の保存ルートは異なる好みのオプションで計算したもの。現在の設定でルート検索してね。';
 }
 return null;
}
async function restoreOfflineRoute(){if(window.BNaviJourneyMode?.isDig())return;const version=routePlanVersion;try{const data=await BNaviOfflineRouteStore.load();if(version!==routePlanVersion||window.BNaviJourneyMode?.isDig())return;if(!data){$('offline-status').textContent='まだ保存済みの経路はありません。';return}if(!Array.isArray(data.sections)||!data.sections.length)throw Error('保存データが壊れています');
 const mismatch=storedRouteMismatch(data,Number($('vehicle').value),routingMode(),currentPreferences());
 if(mismatch){$('offline-status').textContent=mismatch;setMessage(mismatch,true);return;}
 restoringOffline=true;
 await displayStoredRoute(data,'前回の'+(['50cc','51〜125cc','126cc以上'][Number(data.activeRoutingVehicle)]||'')+'用ルートを復元したよ（新規計算ではありません）。通信なしで案内できます。');
 $('offline-status').textContent='端末内に保存した経路を読み込んだよ。音声をONにしてGPS追従を開始してね。'
 }catch(e){$('offline-status').textContent='経路の読み込みに失敗しました：'+e.message}finally{restoringOffline=false}}
// Named *calculated* route collection: this includes route geometry and the tuning used
// to calculate it. Unlike named tuning presets, opening one requires no new BRouter call.
let myRouteSummaries=[];
function myRouteStatus(msg,error=false){const el=$('my-route-status');el.textContent=msg;el.classList.toggle('error',!!error);}
function selectedMyRoute(){return myRouteSummaries.find(x=>x.id===$('my-route-select').value);}
async function refreshMyRouteList(selectId){
 myRouteSummaries=(await BNaviMyRouteLibrary.list()).filter(x=>!['dig','dig-regional'].includes(x.type));
 const select=$('my-route-select'),prev=selectId===undefined?select.value:selectId;
 select.replaceChildren();
 const empty=document.createElement('option');empty.value='';empty.textContent=myRouteSummaries.length?'マイルートを選んでね':'保存ルートはまだありません';select.append(empty);
 const vehicleNames=['50cc','51〜125cc','126cc以上'];
 for(const item of myRouteSummaries){const opt=document.createElement('option');opt.value=item.id;opt.textContent='['+vehicleNames[item.vehicle]+'] '+item.name;select.append(opt);}
 select.value=myRouteSummaries.some(x=>x.id===prev)?prev:'';
 $('my-route-count').textContent=myRouteSummaries.length+'件';
 $('my-route-load').disabled=!select.value;$('my-route-delete').disabled=!select.value;
}
function bindMyRouteUI(){
 $('my-route-select').addEventListener('change',()=>{
  const item=selectedMyRoute();$('my-route-load').disabled=!item;$('my-route-delete').disabled=!item;
  if(item)myRouteStatus('「'+item.name+'」を選択中。地図への読み込みはまだ行っていません。');
 });
 $('my-route-save').addEventListener('click',async()=>{
  try{
   if(state.routeType==='regional-preview')throw Error('この区間別計画は走行用マイルートに保存できません。');
   if(!state.routeType||!state.routes.length)throw Error('まずルート検索またはGPX読み込みをしてね。');
   const name=BNaviMyRouteLibrary.cleanName($('my-route-name').value);
   if(!name)throw Error('ルート名を入力してね。');
   const vehicle=state.activeRoutingVehicle??Number($('vehicle').value);
   const prior=myRouteSummaries.find(x=>x.vehicle===vehicle&&x.name.toLocaleLowerCase('ja-JP')===name.toLocaleLowerCase('ja-JP'));
   if(prior&&!window.confirm('「'+name+'」の経路線とパラメータを上書きする？'))return;
   const saved=await BNaviMyRouteLibrary.save({name,vehicle,tuning:BNaviRouteTuning.normalize(state.activeRouteTuning??null,vehicle),start:$('start').value,goal:$('goal').value,via:state.via,route:offlinePayload()},prior?.id);
   await refreshMyRouteList(saved.id);myRouteStatus('「'+saved.name+'」を'+(saved.replaced?'上書き':'保存')+'したよ。道路線と計算条件をまとめて保管しています。');
  }catch(err){myRouteStatus('保存できませんでした：'+err.message,true)}
 });
 $('my-route-load').addEventListener('click',async()=>{
  try{
   if(state.navActive||window.BNaviRideMode?.isActive?.())throw Error('走行案内を終了してからマイルートを読み込んでね。');
   const item=selectedMyRoute();if(!item)return;
   const stored=await BNaviMyRouteLibrary.get(item.id);if(['dig','dig-regional'].includes(stored?.route?.type))throw Error('ディグモードで開いてね。');if(!stored)throw Error('保存済みルートがありません。');
   if(!stored.route?.sections?.length)throw Error('保存データが壊れています。');
   if(state.routeType&&state.routes.length&&!window.confirm('現在表示中の経路を「'+stored.name+'」に切り替える？'))return;
   const vehicle=stored.vehicle;
   $('vehicle').value=String(vehicle);
   const previouslySaved=BNaviRouteTuning.normalize(stored.route?.activeRouteTuning??stored.tuning,vehicle);
   routePreferences=BNaviRouteTuning.normalizePreferences(previouslySaved.preferences??OLD_STYLE_MIGRATION[previouslySaved.style]);
   customEnabled=false;
   updateModes(stored.route?.activeRoutingMode??1);
   tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(stored.tuning,vehicle);
   storeTuning();updateTuningUI();updateCustomRouteUI();updatePolicy();updatePresetUI('');
   $('start').value=stored.start||'';$('goal').value=stored.goal||'';state.via=[...(stored.via||[])];
   renderVia();updatePointSummaries();persist();
   restoringOffline=true;
   try{await displayStoredRoute(stored.route,'「'+stored.name+'」を開いたよ。オンライン再計算なしで地図に表示しました。');}
   finally{restoringOffline=false;}
   $('my-route-name').value=stored.name;
   myRouteStatus('「'+stored.name+'」を開いたよ。'+(state.activeRoutingMode===3?'保存した道路線・経由地を復元しました。新しい計算は追加オプションなしで行います。':'計算時のパラメータと道路線・経由地を復元しました。'));
  }catch(err){myRouteStatus('読み込めませんでした：'+err.message,true)}
 });
 $('my-route-delete').addEventListener('click',async()=>{
  const item=selectedMyRoute();if(!item)return;
  if(!window.confirm('保存済みの「'+item.name+'」を削除する？（現在表示している経路は残ります）'))return;
  try{await BNaviMyRouteLibrary.drop(item.id);await refreshMyRouteList('');myRouteStatus('「'+item.name+'」を削除したよ。');}
  catch(err){myRouteStatus('削除できませんでした：'+err.message,true)}
 });
 refreshMyRouteList().catch(err=>myRouteStatus('保存済みルートを読めません：'+err.message,true));
}
async function displayStoredRoute(data,message){
 if(!Array.isArray(data.sections)||!data.sections.length)throw Error('保存した経路データがありません。');
 if(data.type==='shimanami'&&Number(data.activeRoutingVehicle??$('vehicle').value)===2)
  throw Error('126cc以上では原付用の橋参考線を経路として読み込めません。');
 state.activeRoutingVehicle=data.activeRoutingVehicle??Number($('vehicle').value);
 state.activeRoutingMode=Number.isInteger(data.activeRoutingMode)?data.activeRoutingMode:1;
 // Read old saved routes as general unless their stored tuning was nondefault.
 state.customRouting=state.activeRoutingMode!==3&&Boolean(data.customRouting??!BNaviRouteTuning.isDefault(data.activeRouteTuning,state.activeRoutingVehicle));
 state.activeRouteTuning=state.customRouting?BNaviRouteTuning.normalize(data.activeRouteTuning??null,state.activeRoutingVehicle):null;
 routeView(data.type,data.sections,data.mainGpx||null,message);
 state.shimanamiBigMode=data.shimanamiBigMode===true;
 if(state.shimanamiBigMode)$('route-label').textContent='しまなみ島渡り';
 if((data.type==='shimanami'||data.type==='kanmon50'&&Number(data.activeRoutingVehicle)===0&&data.islandLegs?.length===2)&&Array.isArray(data.islandLegs)&&data.islandLegs.length){
  state.islandLegs=data.islandLegs;
  state.shimanamiPlanPoints=Array.isArray(data.shimanamiPlanPoints)?data.shimanamiPlanPoints:[];
  state.shimanamiWebBuilt=Boolean(data.shimanamiWebBuilt);
  state.islandIndex=0;loadIslandGuidance(0);syncNavigationButtons();
 }
}
$('shimanami-desk-verify').addEventListener('click',verifyShimanamiDesk);
$('offline-save').addEventListener('click',saveOfflineRoute);
$('offline-load').addEventListener('click',restoreOfflineRoute);
const BNAVI_RUNNING_VERSION='v56-dev15.8.27';
// Phase 1: independent UI state; never substitute ordinary routes for DIG routes.
let journeyMode='guide';
const DIG_DRAFT_KEY='bnavi.dig-draft.v1';
const DIG_STYLE_NOTES={smart:'走りやすい道路・流れの良さを優先',adventure:'狭い地方道や裏道を積極的に探索',luxury:'森林・水辺などの景観推定を優先'};
function readDigStyle(){try{const d=JSON.parse(localStorage.getItem('bnavi.dig-style.v1')||'null');return {vehicle:['0','1','2'].includes(d?.vehicle)?d.vehicle:'1',style:Object.hasOwn(DIG_STYLE_NOTES,d?.style)?d.style:'smart'}}catch{return {vehicle:'1',style:'smart'}}}
let guideDraft=null;
function readDigDraft(){try{const d=JSON.parse(localStorage.getItem(DIG_DRAFT_KEY)||'null');return {start:typeof d?.start==='string'?d.start:'',via:Array.isArray(d?.via)?d.via.filter(x=>typeof x==='string').slice(0,50):[]}}catch{return {start:'',via:[]}}}
function digPoints(){const base=$('start').value.trim();if(!base)throw Error('拠点を登録してね。');if(!state.via.length)throw Error('経由地を1つ以上登録してね。');if(state.via.length>50)throw Error('経由地は50件までだよ。');const p=parsePoint(base),via=state.via.map(parsePoint);if(via.some(q=>q[0]===p[0]&&q[1]===p[1]))throw Error('拠点とは異なる経由地を登録してね。');return [p,...via,p.slice()]}
function bindJourneyMode(){let button=$('journey-mode-toggle');if(!button){const settings=$('settings-btn');if(!settings||!$('dig-vehicle-fields'))return;button=document.createElement('button');button.id='journey-mode-toggle';button.type='button';button.className='journey-mode-trigger';settings.before(button)}button.classList?.remove('plain');
const saveStyle=()=>{const vehicle=$('dig-vehicle').value,style=$('dig-style').value;$('dig-style-note').textContent=DIG_STYLE_NOTES[style]||'';try{localStorage.setItem('bnavi.dig-style.v1',JSON.stringify({vehicle,style}))}catch{}};const initialStyle=readDigStyle();$('dig-vehicle').value=initialStyle.vehicle;$('dig-style').value=initialStyle.style;for(const id of ['dig-vehicle','dig-style'])$(id).addEventListener('change',saveStyle);saveStyle();
let digResult=null,digSelected=0,digBusy=false,digToken=0,digSignature='',adopted=null,adoptedSig='';
const routeKeys=['rainBigSections','routeType','routes','currentGpx','gpsPoints','turnCues','cumKm','activeRoutingVehicle','activeRoutingMode','activeRouteTuning','customRouting','shimanamiBigMode','shimanamiPlanPoints','shimanamiWebBuilt','islandLegs','islandIndex','awaitingBridge','biwakoBridgeActive','manualDetour','manualDetourLegIndex','activeTargets','targetIndex','lastInputHash'];
let guideRoute=null;const snapshot=()=>Object.fromEntries(routeKeys.map(k=>[k,state[k]]));const blankRoute=()=>{Object.assign(state,{routeType:null,routes:[],currentGpx:null,gpsPoints:[],turnCues:[],cumKm:[],activeTargets:[],targetIndex:0,islandLegs:[],islandIndex:0,awaitingBridge:false,shimanamiBigMode:false,biwakoBridgeActive:false,manualDetour:null,manualDetourLegIndex:null});};
const optionIds=['dig-view','dig-ride','dig-width','dig-terrain-choice'];
const terrainChoice=p=>['auto','mountain','coast','river'].includes(p?.terrain)?p.terrain:p?.mountain===true?'mountain':p?.river===true?'river':p?.coast===true?'coast':'auto';
const prefs=()=>{const terrain=terrainChoice({terrain:$('dig-terrain-choice').value});return {...BNaviRouteTuning.normalizePreferences({view:$('dig-view').value,ride:$('dig-ride').value,cruiseWidth:$('dig-width').value,backroad:false,coast:terrain==='coast',signalUltra:false}),terrain,mountain:terrain==='mountain',river:terrain==='river'}};
let savedPrefs;try{savedPrefs=JSON.parse(localStorage.getItem('bnavi.dig-options.v1')||'null')}catch{}const initialPrefs=BNaviRouteTuning.normalizePreferences(savedPrefs);for(const [id,k] of [['dig-view','view'],['dig-ride','ride'],['dig-width','cruiseWidth']])$(id).value=initialPrefs[k];$('dig-terrain-choice').value='auto';$('dig-width-label').hidden=initialPrefs.ride!=='cruise';
const signature=()=>JSON.stringify([$('start').value,state.via,$('dig-vehicle').value,$('dig-style').value,prefs()]);
const comparison=BNaviDigCompare.create();
let reversing=false,sessionChanged=false;
const detourReason=()=>{if(!state.navActive||!adopted||adoptedSig!==signature())return '確定したディグ案内中のみ';if(reversing||digBusy||state.rerouting||state.navPaused||state.finishing)return '処理中';if(sessionChanged&&adopted.version===2)return '一時変更後の島渡り迂回は未対応';if(adopted.version===3){if(sessionChanged)return '大型島渡りの一時迂回は案内1回につき1回です';try{BNaviDigBig.detourRange(adopted,state.digProgressIndex||0,state.location,BNaviShimanamiWebRouter,state.gpsPoints,state.cumKm)}catch(e){return String(e.message||e)}}if(state.awaitingBridge)return '橋区間では迂回できません';const leg=state.islandLegs[state.islandIndex];if(adopted.version===2&&(leg?.wide||leg?.mainlandCrossing||!leg))return '広域・橋接続道路では迂回できません';if(!state.location||!Number.isFinite(state.gpsAccuracy)||state.gpsAccuracy>35)return 'GPS精度35m以内で操作してください';return null};
const sessionTrack=(track)=>{const t=BNaviDigRide.densify(track);state.gpsPoints=t.points;state.turnCues=t.cues;state.cumKm=[0];for(let i=1;i<t.points.length;i++)state.cumKm[i]=state.cumKm[i-1]+km(t.points[i-1],t.points[i]);state.digProgressIndex=0;state.saidCues=new Set();state.arrivalPolicy?.reset();return t};
const detour=async()=>{const reason=detourReason();if(reason){$('nav-status').textContent=reason;return}if(!window.confirm('安全な場所に停車していますか？ 前方約230mの回避エリアを避け、元の道路へ復帰します。'))return;const original=adopted,origin=state.location.slice(),idx=state.targetIndex,legIndex=state.islandIndex,old=state.gpsPoints,track={points:old,cues:state.turnCues},progress=state.digProgressIndex||0,range=original.version===3?BNaviDigBig.detourRange(original,progress,origin,BNaviShimanamiWebRouter,old,state.cumKm):null,limit=original.version===2?old.length-1:range?Math.min(range.limit,state.digTargetIndices?.[idx]??-1):state.digTargetIndices?.[idx];state.rerouting=true;syncNavigationHud();try{const result=await BNaviDigReverse.localDetour({track,progress,limit,origin,targets:state.activeTargets.slice(idx),manual:BNaviManualDetour,query:(p,avoid)=>BNaviPublicBrouter.query(p,original.vehicle,1,fetch,null,{preferences:original.preferences},{digStyle:original.style,nogos:[avoid]})});if(!state.navActive||adopted!==original||state.targetIndex!==idx||state.islandIndex!==legIndex||state.gpsPoints!==old||state.awaitingBridge||state.navPaused||state.finishing||!state.location||!Number.isFinite(state.gpsAccuracy)||state.gpsAccuracy>35||BNaviDigLoop.meters(origin,state.location)>35)throw Error('走行状態が変わりました');if(original.version===1)access(result.track.points,original.vehicle,true);else if(original.version===3)BNaviDigBig.verifyDetour(result.connector,range,BNaviShimanamiWebRouter);else if(result.track.points.some(p=>!BNaviShimanamiWebRouter.inArea(p)||BNaviShimanamiWebRouter.journeyRegion(p)!==BNaviShimanamiWebRouter.journeyRegion(origin)))throw Error('島内以外への迂回はできません');const t=BNaviDigRide.densify(result.track);const indices=original.version!==2?BNaviDigRide.targetIndices(t.points,[origin,...state.activeTargets.slice(idx)]):null;sessionTrack(result.track);if(original.version===2){const leg=state.islandLegs[legIndex];state.islandLegs=state.islandLegs.map((x,i)=>i===legIndex?{...x,points:t.points,turnCues:t.cues}:x);state.routes=state.routes.map((x,i)=>i===leg.sectionIndex?{...x,points:t.points}:x)}else{state.digTargetIndices=[...Array(idx).fill(0),...indices];state.routes=original.version===3?[...original.sections.map(s=>({...s,type:'road'})),{type:'road',points:result.connector.points,color:'#d37a25',width:6,label:'一時迂回（島内一般道）'}]:[{type:'road',points:old,color:'#a0a0a0',width:3,label:'元の周遊経路'},{type:'road',points:t.points,color:'#7957b5',width:5,label:'一時迂回・残り経路'}]}sessionChanged=true;state.manualDetour=result.avoid;refreshMap();$('nav-status').textContent='迂回を採用しました。元の経路へ復帰します。';}catch(e){$('nav-status').textContent='迂回できません：'+String(e.message||e)}finally{state.rerouting=false;syncNavigationHud()}};

const islandReverseContext=(record)=>{const router=BNaviShimanamiWebRouter,stages=record.version===2?router.plan(record.stops,record.vehicle,BNaviShimanamiGeometry,BNaviBridgeReferences):BNaviDigBig.plan(record.stops,router,BNaviShimanamiBigRouter,record.gates);const progress=state.digProgressIndex||0;let sectionIndex;if(record.version===2)sectionIndex=state.islandLegs[state.islandIndex]?.sectionIndex;else{const range=BNaviDigBig.roadRanges(record).findIndex(r=>progress>=r.start&&progress<=r.end);sectionIndex=range;if(range<0||stages[range]?.type!=='road')throw Error('高速・IC区間では逆転できません');}const context={origin:state.location.slice(),targetIndex:state.targetIndex,track:{points:state.gpsPoints,cues:state.turnCues},progress,sectionIndex,router,stages};BNaviDigReverse.islandMidPlan(record,context);return context;};
const reverseIslandSession=async()=>{const original=adopted,ctx=islandReverseContext(original),sig=signature(),old=state.gpsPoints,leg=state.islandIndex,idx=state.targetIndex;const current=()=>state.navActive&&!state.navPaused&&!state.finishing&&!state.awaitingBridge&&adopted===original&&signature()===sig&&state.targetIndex===idx&&state.islandIndex===leg&&state.gpsPoints===old&&!!state.location&&Number.isFinite(state.gpsAccuracy)&&state.gpsAccuracy<=35&&BNaviDigLoop.meters(ctx.origin,state.location)<=35;const query=(p,r,s)=>s.type==='highway'?BNaviPublicBrouter.query(p,2,1,fetch,null,{allowMotorway:true,allowToll:true},{alternativeIndex:0}):BNaviPublicBrouter.query(p,r.vehicle,1,fetch,null,{preferences:r.preferences},{digStyle:r.style});const r=await BNaviDigReverse.islandMidReverse(original,{...ctx,geometry:BNaviShimanamiGeometry,refs:BNaviBridgeReferences,big:BNaviShimanamiBigRouter,large:BNaviDigBig,query,bridgePreview:androidBridgePreview,isCurrent:current,onProgress:p=>{$('nav-status').textContent='逆方向の道路確認 '+p.index+'/'+p.total}});if(r.keepReturn){$('nav-status').textContent='全経由地を訪問済みです。来た道に戻らず、元の復路を維持します。';return}let merged,indices;if(original.version===3){merged=BNaviDigBig.merged(r);indices=BNaviDigRide.targetIndices(BNaviDigRide.densify(merged).points,r.points)}else{if(!r.guidance?.length)throw Error('島内音声区間がありません');for(const g of r.guidance)BNaviDigRide.densify({points:g.points,cues:g.turnCues});}if(!current())throw Error('走行状態が変わりました');state.activeTargets=r.targets.map(p=>p.slice());state.targetIndex=0;state.hasDeparted=true;state.manualDetour=null;state.manualDetourLegIndex=null;state.awaitingBridge=false;state.islandIndex=0;state.routes=r.sections.map(s=>original.version===3?{...s,type:'road'}:s);if(original.version===2){state.islandLegs=r.guidance;state.shimanamiPlanPoints=r.points;state.digTargetIndices=null;loadIslandGuidance(0);state.arrivalPolicy?.reset()}else{sessionTrack(merged);state.digTargetIndices=indices}sessionChanged=true;state.offRoutePolicy?.reset();refreshMap();$('nav-status').textContent='島渡りの逆方向経路を採用しました。未訪問経由地を逆順に案内します。';};
const reverseReason=()=>{if(!DIG_REVERSE_ENABLED)return '往復逆転は現在停止中';if(journeyMode!=='dig'||!state.navActive)return 'ディグ音声案内中のみ';if(reversing||digBusy||state.rerouting||state.navPaused||state.finishing)return '処理中';if(!adopted||adoptedSig!==signature())return '確定ルートがありません';if(![1,2,3].includes(adopted.version))return '未対応の保存形式';if(state.awaitingBridge)return '橋区間では操作できません';if(!state.location||!Number.isFinite(state.gpsAccuracy)||state.gpsAccuracy>35)return 'GPS精度35m以内で操作してください';if(sessionChanged)return '一時変更中の再逆転は未対応';if(state.digDemo&&!state.hasDeparted&&state.targetIndex===0&&BNaviDigLoop.meters(state.location,adopted.stops[0])<=50)return 'デモは出発後の途中逆転を検証します';if((state.hasDeparted||state.targetIndex!==0||BNaviDigLoop.meters(state.location,adopted.stops[0])>50)&&adopted.version!==1){try{islandReverseContext(adopted)}catch(e){return String(e.message||e)}}return null};
const DIG_REVERSE_ENABLED=false;
const syncReverse=()=>{const b=$('nav-dig-reverse');if(!DIG_REVERSE_ENABLED){b.hidden=true;b.disabled=true;const note=$('dig-reverse-reason');if(note){note.hidden=true;note.textContent=''}return;}b.hidden=journeyMode!=='dig';const reason=reverseReason();b.disabled=!!reason;b.title=reason||'停車中に逆方向の合法経路を再計算';const note=$('dig-reverse-reason');if(note){note.hidden=journeyMode!=='dig'||!state.navActive||!reason;note.textContent=reason?'逆転不可：'+reason:'';}b.textContent=reversing?'逆方向を確認中…':'⇄ 往復逆転'};
$('nav-dig-reverse').addEventListener('click',async()=>{const reason=reverseReason();if(reason)return;const mid=state.hasDeparted||state.targetIndex!==0||BNaviDigLoop.meters(state.location,adopted.stops[0])>50;if(mid&&adopted.version!==1){if(!window.confirm('安全な場所に停車していますか？ 島渡りの未訪問区間を逆順に組み直します。訪問済みの道への引き返しは強制しません。'))return;reversing=true;digBusy=true;state.rerouting=true;syncNavigationHud();try{await reverseIslandSession()}catch(e){$('nav-status').textContent='逆転できません：'+String(e.message||e)}finally{reversing=false;digBusy=false;state.rerouting=false;syncNavigationButtons()}return}if(mid){if(!window.confirm('安全な場所に停車していますか？ 未訪問の経由地間を元の道路に沿って逆順に組み直します。全経由地訪問済みなら元の復路を維持します。'))return;const original=adopted,origin=state.location.slice(),idx=state.targetIndex,old=state.gpsPoints,progress=state.digProgressIndex||0,sig=signature();reversing=true;digBusy=true;state.rerouting=true;syncNavigationHud();try{const r=await BNaviDigReverse.midReverse({track:{points:old,cues:state.turnCues},progress,origin,stops:original.stops,targetIndex:idx,baselineMeters:original.baselineMeters,query:p=>BNaviPublicBrouter.query(p,original.vehicle,1,fetch,null,{preferences:original.preferences},{digStyle:original.style}),access:p=>access(p,original.vehicle,true),isCurrent:()=>state.navActive&&!state.navPaused&&!state.finishing&&adopted===original&&signature()===sig&&state.targetIndex===idx&&state.gpsPoints===old&&!!state.location&&Number.isFinite(state.gpsAccuracy)&&state.gpsAccuracy<=35&&BNaviDigLoop.meters(origin,state.location)<=35});if(!state.navActive||state.navPaused||state.finishing||adopted!==original||signature()!==sig||state.targetIndex!==idx||state.gpsPoints!==old||!state.location||!Number.isFinite(state.gpsAccuracy)||state.gpsAccuracy>35||BNaviDigLoop.meters(origin,state.location)>35)throw Error('走行状態が変わりました');if(r.keepReturn){$('nav-status').textContent='全経由地を訪問済みです。来た道に戻らず、元の復路を維持します。';return}const t=BNaviDigRide.densify(r.track),indices=BNaviDigRide.targetIndices(t.points,[origin,...r.targets]);sessionTrack(r.track);state.activeTargets=r.targets;state.targetIndex=0;state.digTargetIndices=indices;state.hasDeparted=true;state.routes=[{type:'road',points:old,color:'#a0a0a0',width:3,label:'元の周遊経路'},{type:'road',points:t.points,color:'#7957b5',width:5,label:'逆方向の残り経路'}];sessionChanged=true;state.manualDetour=null;state.offRoutePolicy?.reset();refreshMap();$('nav-status').textContent='逆方向の経路を採用しました。未訪問経由地を逆順に案内します。';}catch(e){$('nav-status').textContent='逆転できません：'+String(e.message||e)}finally{reversing=false;digBusy=false;state.rerouting=false;syncNavigationButtons()}return}if(!window.confirm('安全な場所に停車していますか？ 拠点から逆方向の経路を再計算します。'))return;const original=adopted,sig=signature();reversing=true;digBusy=true;syncReverse();$('nav-status').textContent='逆方向の経路を確認中…';try{const queryReverse=(p,record,stage)=>stage?.type==='highway'?BNaviPublicBrouter.query(p,2,1,fetch,null,{allowMotorway:true,allowToll:true},{alternativeIndex:0}):BNaviPublicBrouter.query(p,record.vehicle,1,fetch,null,{preferences:record.preferences},{digStyle:record.style});const current=()=>adopted===original&&signature()===sig&&state.navActive&&!state.hasDeparted&&state.targetIndex===0&&!state.awaitingBridge&&!!state.location&&Number.isFinite(state.gpsAccuracy)&&state.gpsAccuracy<=35&&BNaviDigLoop.meters(state.location,original.stops[0])<=50;const r=original.version===1?await BNaviDigReverse.rebuild(original,queryReverse,access):await BNaviDigReverse.rebuildIsland(original,{router:BNaviShimanamiWebRouter,geometry:BNaviShimanamiGeometry,refs:BNaviBridgeReferences,big:BNaviShimanamiBigRouter,large:BNaviDigBig,island:BNaviDigIslandRide,query:queryReverse,bridgePreview:androidBridgePreview,isCurrent:current,onProgress:p=>{$('nav-status').textContent='逆方向の道路確認 '+p.index+'/'+p.total}});if(adopted!==original||signature()!==sig||!state.navActive||state.hasDeparted||state.targetIndex!==0||!state.location||state.gpsAccuracy>35||BNaviDigLoop.meters(state.location,original.stops[0])>50)throw Error('現在の走行状態が変わったため逆転しません');validateRecord(r);if(r.version!==2)BNaviDigRide.targetIndices(BNaviDigRide.densify(r.version===3?BNaviDigBig.merged(r):r.track).points,r.stops);stopVoiceGuidance();comparison.reset();state.via=r.stops.slice(1,-1).map(fmt);renderVia();saveDraft();adopt(r);$('nav-status').textContent='逆方向の経路を確定しました。停車中に音声案内を再開してください。';}catch(e){$('nav-status').textContent='逆転できません：'+String(e.message||e)}finally{reversing=false;digBusy=false;syncNavigationButtons()}});

const comparisonKey=()=>{try{return BNaviDigCompare.key(digPoints(),$('dig-vehicle').value,prefs())}catch{return null}};
const compareIdle=()=>journeyMode==='dig'&&!digBusy&&!state.navActive&&!freeRideInProgress()&&!window.BNaviRegionalRideSession?.active?.();
const renderCompare=()=>{const k=comparisonKey();comparison.sync(k);const rows=comparison.rows(k),list=$('dig-compare-list');list.replaceChildren();$('dig-compare-show').checked=comparison.isEnabled();$('dig-compare-show').disabled=!rows.length;$('dig-compare-fit').disabled=!rows.length;$('dig-compare-clear').disabled=!rows.length;
 for(const r of rows){const div=document.createElement('div');div.className='dig-compare-row';const label=document.createElement('label'),cb=document.createElement('input'),swatch=document.createElement('span');cb.type='checkbox';cb.checked=r.visible;swatch.className='dig-compare-swatch';swatch.style.background=r.color;label.append(cb,swatch,document.createTextNode(r.label));div.append(label);cb.onchange=()=>{if(!compareIdle()||comparisonKey()!==k){renderCompare();return}comparison.visible(r.id,cb.checked);refreshMap()};const p=document.createElement('div');const c=r.candidate;const delta=(c.meters/r.result.baseline.meters-1)*100;p.textContent='候補 '+(r.index+1)+' ／ '+(c.meters/1000).toFixed(1)+' km ／ 基準比 '+(delta>=0?'+':'')+delta.toFixed(1)+'% ／ 重複 '+(c.overlap.ratio*100).toFixed(1)+'%'+(c.terrain?' ／ 優先地形推定 '+(c.terrain.fraction*100).toFixed(0)+'%':c.coast?' ／ 沿岸推定 '+c.coast.coastalKm.toFixed(1)+' km':' ／ 地形未評価');div.append(p);const pick=document.createElement('button');pick.type='button';pick.className='secondary';pick.textContent='この候補を選択';pick.onclick=()=>{if(!compareIdle()||comparisonKey()!==k)return;clearDigResult();$('dig-style').value=r.style;$('dig-terrain-choice').value=r.terrain;saveStyle();try{localStorage.setItem('bnavi.dig-options.v1',JSON.stringify(prefs()))}catch{}digResult=r.result;digSelected=r.index;digSignature=signature();renderCachedCandidates();comparison.setEnabled(false);renderCompare();refreshMap();syncNavigationButtons();};div.append(pick);list.append(div);}
};
const renderCachedCandidates=()=>{if(digResult?.regionalPreview){renderRegionalCandidates();return}const list=$('dig-candidate-list');list.replaceChildren();const sig=digSignature;digResult.candidates.forEach((item,i)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='候補 '+(i+1)+'：'+(item.meters/1000).toFixed(1)+' km ／ 道の重複 '+(item.overlap.ratio*100).toFixed(1)+'%';b.onclick=()=>{if(!compareIdle()||signature()!==sig)return;adopted=null;adoptedSig='';blankRoute();for(const id of ['dig-export','dig-save','dig-named-save'])$(id).disabled=true;$('dig-adopt-status').textContent='';digSelected=i;comparison.select(comparisonKey(),$('dig-style').value,i,prefs().terrain);renderCompare();refreshMap();syncNavigationButtons();};list.append(b)});$('dig-candidate-status').textContent='比較から復元：候補 '+digResult.candidates.length+'件。選択後に確定できます。';$('dig-adopt').disabled=false;};
$('dig-compare-show').addEventListener('change',()=>{if(!compareIdle()){renderCompare();return}comparison.setEnabled($('dig-compare-show').checked);refreshMap()});
$('dig-compare-fit').addEventListener('click',()=>{if(!compareIdle())return;comparison.setEnabled(true);renderCompare();const p=comparison.paths(comparisonKey()).flatMap(s=>s.points);refreshMap();if(p.length)map.fit(sampled(p,4000))});
$('dig-compare-clear').addEventListener('click',()=>{if(!compareIdle())return;comparison.reset();renderCompare();refreshMap()});

const clearDigResult=()=>{window.BNaviRegionalRideSession?.stop?.();if(state.navActive)return;adopted=null;adoptedSig='';if(journeyMode==='dig')blankRoute();$('dig-adopt').disabled=true;$('dig-export').disabled=true;$('dig-save').disabled=true;$('dig-named-save').disabled=true;$('dig-adopt-status').textContent='';digToken++;digResult=null;digSelected=0;$('dig-candidate-list').replaceChildren();$('dig-candidate-status').textContent='';};
const previewPaths=()=>digResult?.ferryPreview&&digSignature===signature()?(digResult.candidates[digSelected]?.sections||[]).filter(s=>s.points.length>=2):adopted&&adoptedSig===signature()?state.routes:digResult?.regionalPreview&&digSignature===signature()?BNaviRegionalDig.paths(digResult,digSelected):comparison.isEnabled()?comparison.paths(comparisonKey()):digResult?.islandPreview&&digSignature===signature()?(digResult.candidates[digSelected]?.sections||[]).map(s=>s.type==='highway'?{...s,type:'road'}:s):digResult?.candidates.length&&digSignature===signature()?[{type:'road',points:digResult.candidates[digSelected].track.points,color:'#7957b5',width:5}]:[];
const saveDraft=()=>{try{localStorage.setItem(DIG_DRAFT_KEY,JSON.stringify({start:$('start').value,via:state.via.slice()}))}catch{}};
const updateInputStatus=()=>{if(journeyMode!=='dig')return;renderCompare();if((digResult&&digSignature!==signature())||(adopted&&adoptedSig!==signature())){clearDigResult();syncNavigationButtons();}const node=$('dig-input-status');try{digPoints();node.textContent='周遊条件OK：拠点 → 経由地 '+state.via.length+'件 → 拠点';node.dataset.valid='true'}catch(e){node.textContent=e.message;node.dataset.valid='false'}};
const render=()=>{const dig=journeyMode==='dig';document.body.classList.toggle('dig-mode',dig);button.textContent=dig?'案内モード':'ディグモード';button.setAttribute('aria-pressed',String(dig));button.setAttribute('aria-label',dig?'案内モードへ切り替える':'ディグモードへ切り替える');$('journey-mode-description').textContent=dig?'ディグ・ツーリング':'オンライン探索・オフライン案内';$('dig-development-note').hidden=!dig;$('dig-input-status').hidden=!dig;$('dig-candidate-panel').hidden=!dig;$('dig-vehicle-fields').hidden=!dig;$('dig-style-note').hidden=!dig;$('dig-preferences').hidden=!dig;$('start-coordinate-label').textContent=dig?'拠点の座標を確認・編集':'出発地の座標を確認・編集';$('via-title').textContent=dig?'経由地（1地点以上必須）':'経由地';const startAction=document.querySelector('[data-apply="start"]');startAction.textContent=dig?'● 拠点にする':'● 出発地にする';document.querySelector('[data-apply="goal"]').hidden=dig;for(const id of ['guide-result-panel','clear-route'])$(id).inert=dig;updatePointSummaries();};
// Read-only snapshot of adopted DIG record; candidate installation must use adopt().
const rainDigContext=()=>{
 if(journeyMode!=='dig'||state.navActive||state.navPaused||state.finishing||state.rerouting||state.demoTimer||state.digDemo||freeRideInProgress()||digBusy||reversing||sessionChanged||window.BNaviExplore?.isBrowsing())throw Error('ディグ雨雲回避は出発前の確定経路で操作してください。');
 if(!usePublicBrouter())throw Error('公開BRouterへの接続が必要です。');
 if(!adopted||adoptedSig!==signature())throw Error('先にディグの周遊ルートを確定してください。');
 const record=adopted;
 if(![1,2,3].includes(record.version)||state.gpsPoints.length<2)throw Error('確定したディグ案内経路を確認できません。');
 if(record.version===1&&(state.routeType!=='normal'||!state.currentGpx||state.routes.length!==1))throw Error('確定した通常ディグ案内経路を確認できません。');
 const ctx={kind:'dig',record,signature:adoptedSig,routeRef:state.routes,trackRef:state.gpsPoints,stops:record.stops.map(p=>p.slice()),baseline:{sections:record.version===1?[{type:'road',points:record.track.points,gpx:state.currentGpx}]:record.sections,mainGpx:state.currentGpx},profile:{vehicle:record.vehicle,mode:1,tuning:null},averageKmh:Math.min(100,Math.max(10,Number($('weather-route-speed')?.value)||35)),validateRecord};
 if(record.version===2)ctx.stages=BNaviShimanamiWebRouter.plan(ctx.stops,record.vehicle,BNaviShimanamiGeometry,BNaviBridgeReferences);
 if(record.version===3)ctx.stages=BNaviDigBig.plan(ctx.stops,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,record.gates||[]);
 return ctx;
};
const rainDigCurrent=ctx=>{try{const c=rainDigContext();return ctx?.kind==='dig'&&ctx.record===c.record&&ctx.signature===c.signature&&ctx.routeRef===c.routeRef&&ctx.trackRef===c.trackRef&&ctx.baseline.mainGpx===c.baseline.mainGpx}catch{return false}};
const rainDigApply=(ctx,route)=>{
 if(!rainDigCurrent(ctx)||!route?.record?.rainAvoid)throw Error('ディグ経路が変更されました。再検索してください。');
 const r=validateRecord(route.record);
 if(r.version!==ctx.record.version||r.vehicle!==ctx.record.vehicle||r.style!==ctx.record.style||r.baselineMeters!==ctx.record.baselineMeters||JSON.stringify(r.stops)!==JSON.stringify(ctx.stops))throw Error('周遊条件が一致しません。');
 adopt(r);return rainDigContext();
};
const rainDigRestore=ctx=>{if(journeyMode!=='dig'||!ctx?.record||state.navActive||digBusy||freeRideInProgress()||ctx.signature!==signature())throw Error('元の周遊条件が変更されました。');adopt(ctx.record)};
function applyMichiDigItinerary(itinerary){
 if(journeyMode!=='dig'||digBusy||reversing||state.navActive||state.navPaused||state.finishing||state.rerouting||state.demoTimer||state.digDemo||freeRideInProgress()||restoringOffline||window.BNaviRegionalRideSession?.active?.()||window.BNaviExplore?.isBrowsing())throw Error('走行・計算を終了してディグモードで読み込んでください。');
 const {base,via}=window.BNaviGpxItinerary.toDig(itinerary);
 const start=fmt(base.coords),stops=via.map(p=>fmt(p.coords));
 clearDigResult();comparison.reset();sessionChanged=false;
 if($('dig-candidate-status-detail'))$('dig-candidate-status-detail').hidden=true;
 $('start').value=start;$('goal').value=start;state.via=stops;
 for(const p of [base,...via])if(p.name)rememberPlaceLabel(fmt(p.coords),p.name);
 renderVia();updatePointSummaries();saveDraft();refreshMap();fitMarkers();syncNavigationButtons();setPick('start');
 return via.length;
}
window.BNaviJourneyMode={applyMichiDigItinerary,rainLiveRecord:()=>adopted,rainLiveDigInfo:()=>{if(!adopted||adoptedSig!==signature()||sessionChanged||digBusy||reversing)throw Error('ディグ確定経路または一時変更状態を確認できません。');return {record:adopted,access}},rainDigContext,rainDigCurrent,rainDigApply,rainDigRestore,getMode:()=>journeyMode,isDig:()=>journeyMode==='dig',saveDraft,updateInputStatus,getPoints:digPoints,getAdoptedStops:()=>adopted?.stops?.map(p=>p.slice()),previewPaths,hasAdopted:()=>Boolean(adopted&&adoptedSig===signature()),isBusy:()=>digBusy,getPreferences:prefs,syncReverse,detourReason,detour,restoreSession:()=>{if(sessionChanged&&adopted)adopt(adopted)},getProfile:()=>({vehicle:Number($('dig-vehicle').value),style:$('dig-style').value})};
button.addEventListener('click',()=>{if(window.BNaviExplore?.isBrowsing())window.BNaviExplore.setBrowsing?.(false);if(digBusy||state.navActive||freeRideInProgress()||state.demoTimer||$('calculate').disabled||restoringOffline||window.BNaviExplore?.isBrowsing()){setMessage('走行・計算・踏破マップ閲覧を終了してから切り替えてね。',true);return;}
if(journeyMode==='guide'){persist();if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null;}guideRoute=snapshot();blankRoute();guideDraft={start:$('start').value,goal:$('goal').value,via:state.via.slice()};const d=readDigDraft();journeyMode='dig';$('start').value=d.start;$('goal').value=d.start;state.via=d.via;}
else{saveDraft();comparison.reset();renderCompare();adopted=null;adoptedSig='';digResult=null;$('dig-candidate-list').replaceChildren();$('dig-candidate-status').textContent='';if($('dig-candidate-status-detail'))$('dig-candidate-status-detail').hidden=true;$('dig-adopt-status').textContent='';$('dig-adopt').disabled=true;$('dig-export').disabled=true;$('dig-save').disabled=true;$('dig-named-save').disabled=true;Object.assign(state,guideRoute);guideRoute=null;journeyMode='guide';$('start').value=guideDraft.start;$('goal').value=guideDraft.goal;state.via=guideDraft.via.slice();guideDraft=null;}
render();renderVia();refreshMap();fitMarkers();syncNavigationButtons();setPick('start');});
const REGIONAL_DIG_RECORD_KEY='bnavi.regional-dig.planning.v4',REGIONAL_ADOPT_KEY='bnavi.regional-dig.adopted.v5';
 function startRegionalRide(record,deps,result,sig){
  if(!compareIdle()||signature()!==sig||digResult!==result||state.demoTimer||state.digDemo||window.BNaviExplore?.isBrowsing()||!window.isSecureContext||!navigator.geolocation)throw Error('GPS・HTTPS・走行状態を確認してください');
  if(!window.confirm('広域ディグの区間別案内を開始しますか？ 安全な場所で区間切替を確認してください。トンネル内の測位喪失時は案内を保留します。'))return;
  let timer=null,session,ended=false;const ownsGps=state.watchId==null;
  const panel=$('dig-regional-ride-panel'),action=$('dig-regional-ride-next'),stop=$('dig-regional-ride-stop');
  const current=()=>journeyMode==='dig'&&signature()===sig&&digResult===result&&!state.navActive&&!freeRideInProgress()&&!state.demoTimer&&!window.BNaviExplore?.isBrowsing()&&!document.hidden;
  const cleanup=()=>{if(ended)return;ended=true;if(timer!==null)clearInterval(timer);window.removeEventListener('pagehide',halt);document.removeEventListener('visibilitychange',visibility);$('journey-mode-toggle').disabled=false;calc.disabled=false;action.disabled=true;stop.disabled=true;};
  const halt=()=>{if(ended)return;session?.stop();cleanup();};
  const visibility=()=>{if(document.hidden){halt();if(ownsGps)stopGps()}};
  const display=s=>{panel.hidden=false;$('dig-regional-ride-status').textContent='区間 '+(s.index+1)+'/'+s.total+'：'+s.notice+(s.cue?'／次 '+cueText(s.cue.desc)+' 約'+Math.round(s.cue.meters)+'m':'');action.textContent=s.status==='walking'?'押し歩き終了確認':s.status==='awaiting-transition'?'次区間へ':'区間開始確認';action.disabled=!s.active||s.status==='road'||!s.fixReady;if(!s.active){cleanup();if(ownsGps&&state.watchId!=null)stopGps()}};
  session=BNaviRegionalDigAdoption.createSession(record,deps,{isCurrent:current,onState:display,cancelSpeech:()=>window.speechSynthesis?.cancel?.(),speak:(cue,now)=>speak(now?cueText(cue.desc):'およそ'+Math.max(10,Math.round(cue.meters/10)*10)+'メートル先、'+cueText(cue.desc))});
  window.BNaviRegionalRideSession={active:()=>!ended&&session.snapshot().active,observe:pos=>session.observe(pos),stop:halt};
  $('journey-mode-toggle').disabled=true;calc.disabled=true;stop.disabled=false;
  stop.onclick=()=>{halt();stopGps()};action.onclick=()=>{try{if(window.confirm('安全な場所に停止して区間を確認しましたか？'))session.action(true)}catch(e){$('dig-regional-ride-status').textContent=e.message}};
  window.addEventListener('pagehide',halt);document.addEventListener('visibilitychange',visibility);timer=setInterval(()=>{session.tick();if(ended&&ownsGps)stopGps()},1000);
  display(session.snapshot());
  try{startGps()}catch(e){halt();throw e}
 }

const renderRegionalCandidates=()=>{
 const result=digResult;if(!result?.regionalPreview)return;
 const list=$('dig-candidate-list'),sig=digSignature;list.replaceChildren();
 const bound=result.baseline.sourceSnapshot?.regionalPlan?.endpointBindings;
 if(bound?.length){
  const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='往復共通道路接続 '+bound.length+'地点（計画専用）';details.append(summary);
  for(const b of bound){const line=document.createElement('p'),actual=result.baseline.sharedRoadPoints?.find(x=>x.index===b.index)?.road;line.textContent=(b.index?'経由地'+b.index:'拠点')+'：元 '+fmt(b.requested)+' ／ 道路候補 '+fmt(b.road)+'（約'+b.meters+'m）'+(actual?' ／ 往復一致 '+fmt(actual):'');details.append(line)}list.append(details);
 }
 for(const [i,item] of result.candidates.entries()){
  const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=(result.restoredPlan?'保存候補':i===0?'重複少なめ候補':'候補 '+(i+1))+'：'+(item.meters/1000).toFixed(1)+' km／一般道道の重複 '+(item.overlap.ratio*100).toFixed(1)+'%'+(result.distanceBaseline?'／一般基準比 '+((item.meters/result.distanceBaseline.meters-1)*100).toFixed(1)+'%':result.restoredPlan?'':'／初回比 '+((item.meters/result.baseline.meters-1)*100).toFixed(1)+'%')+(item.walkingMeters?'／押し歩き参考 '+item.walkingMeters+'m':'')+(item.generalFallbackMeters?'／一般ルートで補った区間 '+(item.generalFallbackMeters/1000).toFixed(1)+'km（'+item.generalFallbackStages.join('・')+'）':item.longRoadSplit?'／長距離分割（計画専用）':item.endpointRepaired?'／地点付近の道路を補完（計画専用）':'')+(item.sharedRoadPoints?'／往復共通接続（計画専用）':'');
  b.onclick=()=>{if(!compareIdle()||signature()!==sig||digResult!==result)return;digSelected=i;result.showAll=false;result.confirmed=null;renderRegionalCandidates();refreshMap();map.fit(sampled(item.sections.flatMap(s=>s.points),4000))};list.append(b);
 }
 for(const alt of [1,2])if(!result.attempted.includes(alt)){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='帰路の代替候補 '+alt+' を追加計算';b.onclick=()=>addRegionalAlternative(alt,result,sig);list.append(b)}
 if(result.candidates.length>1){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='候補を重ねて比較';b.onclick=()=>{if(!compareIdle()||signature()!==sig||digResult!==result)return;result.showAll=!result.showAll;refreshMap()};list.append(b)}
 const action=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.onclick=fn;list.append(b)};
 const current=()=>compareIdle()&&signature()===sig&&digResult===result;
 if(result.candidates.length)action('選択候補のGPX保存',()=>{if(!current())return;try{downloadGpx(BNaviRegionalPreview.planningGpx(result.candidates[digSelected].sourceSnapshot),'B_Navi_DIG_Kanmon.gpx')}catch(e){$('dig-adopt-status').textContent=e.message}});
 if(!result.distanceBaseline)action('一般ルートの距離を確認',()=>calculateRegionalBaseline(result,sig));
 if(result.candidates.length)action('選択候補を計画として確定',async()=>{if(!current())return;const item=result.candidates[digSelected];try{const deps=await BNaviRegionalPreview.recordData();if(!current()||item!==result.candidates[digSelected])return;const v=BNaviRegionalDigRecord.create(item,deps);if(!window.confirm('区間別計画として確定しますか？ 走行案内は未対応です。'+(result.distanceBaseline?'一般ルートとの距離比較済み。':'一般ルートの距離はまだ未確認です。')))return;result.confirmed=v.record;renderRegionalCandidates();$('dig-adopt-status').textContent='計画確定：道路 '+(v.roadMeters/1000).toFixed(3)+' km／押し歩き参考 '+v.walkingMeters+' m。区間の自動連結・音声案内はしません。'}catch(e){$('dig-adopt-status').textContent=e.message}});
 if(result.confirmed){
  if(result.distanceBaseline)action('区間別案内を開始',async()=>{if(!current())return;const plan=result.confirmed;try{const deps=await BNaviRegionalPreview.recordData();if(!current()||plan!==result.confirmed)return;const v=BNaviRegionalDigAdoption.adopt(plan,result.distanceBaseline.snapshot,deps);result.adoptedRegional=v.record;startRegionalRide(v.record,deps,result,sig)}catch(e){$('dig-adopt-status').textContent=e.message}});
  if(result.distanceBaseline)action('案内用ルートを保存',async()=>{if(!current())return;const plan=result.confirmed;try{const deps=await BNaviRegionalPreview.recordData();if(!current()||plan!==result.confirmed)return;const v=BNaviRegionalDigAdoption.adopt(plan,result.distanceBaseline.snapshot,deps);localStorage.setItem(REGIONAL_ADOPT_KEY,BNaviRegionalDigAdoption.encode(v.record,deps));$('dig-adopt-status').textContent='案内用ルートを保存しました。'}catch(e){$('dig-adopt-status').textContent=e.message}});
  action('確定計画を端末保存',async()=>{if(!current())return;const record=result.confirmed;try{const deps=await BNaviRegionalPreview.recordData();if(!current()||record!==result.confirmed)return;localStorage.setItem(REGIONAL_DIG_RECORD_KEY,BNaviRegionalDigRecord.encode(record,deps));$('dig-adopt-status').textContent='広域ディグ計画を保存しました。'}catch(e){$('dig-adopt-status').textContent='保存失敗：'+e.message}});
  action('道路区間別GPX保存',async()=>{if(!current())return;const record=result.confirmed;try{const deps=await BNaviRegionalPreview.recordData();if(!current()||record!==result.confirmed)return;if(!window.confirm('道路区間別の計画GPXです。押し歩き・接続の隙間は含めません。連続走行案内には使用しないでください。'))return;downloadGpx(BNaviRegionalDigRecord.roadGpx(record,deps),'B_Navi_DIG_regional_planning.gpx')}catch(e){$('dig-adopt-status').textContent=e.message}});
 }
 $('dig-adopt').disabled=true;for(const id of ['dig-export','dig-save'])$(id).disabled=true;$('dig-named-save').disabled=!(result.confirmed&&result.distanceBaseline);
 $('dig-candidate-status').textContent=(result.baseline.crossing==='seto-highway'?'瀬戸大橋':result.baseline.crossing==='akashi-naruto'?'明石・鳴門':result.baseline.crossing==='shimanami-highway'?'しまなみ高速':'関門')+'周遊：候補 '+result.candidates.length+'件。'+(result.distanceBaseline?'一般ルート '+(result.distanceBaseline.meters/1000).toFixed(1)+' km。':'')+(result.candidates.some(x=>x.endpointRepaired||x.sharedRoadPoints||x.longRoadSplit||x.generalFallbackMeters>0)?'計画専用・走行案内はできません。':'候補を選択して計画を確定してください。')+(result.candidates.some(x=>x.generalFallbackMeters>0)?' 灰青色の区間は通常の道路ルートです。':'');
};
async function calculateRegionalBaseline(previous,sig){
 if(!compareIdle()||signature()!==sig||digResult!==previous||previous.distanceBaseline)return;
 if(!window.confirm('同じ車種・横断で一般ルートで周遊距離を確認しますか？ 通信が必要です。'))return;
 const token=digToken,current=()=>token===digToken&&sig===signature()&&journeyMode==='dig'&&digResult===previous;
 digBusy=true;calc.disabled=true;$('journey-mode-toggle').disabled=true;
 try{const deps=await BNaviRegionalPreview.recordData();if(!current())return;const b=await BNaviRegionalDigBaseline.calculate(previous.baseline,deps,{isCurrent:current,onProgress:msg=>{$('dig-candidate-status').textContent=msg}});if(!current())return;digResult=BNaviRegionalDigBaseline.apply(previous,b);digSelected=0;renderRegionalCandidates();refreshMap()}
 catch(e){if(current())$('dig-candidate-status').textContent='一般基準未確定。既存候補保持：'+String(e.message||e)}
 finally{digBusy=false;calc.disabled=false;$('journey-mode-toggle').disabled=false}
}
async function addRegionalAlternative(alt,previous,sig){
 if(!compareIdle()||signature()!==sig||digResult!==previous||previous.attempted.includes(alt))return;
 const token=digToken,points=digPoints(),profile=window.BNaviJourneyMode.getProfile(),options=prefs(),current=()=>token===digToken&&sig===signature()&&journeyMode==='dig'&&digResult===previous;
 digBusy=true;calc.disabled=true;$('journey-mode-toggle').disabled=true;
 try{
  const snapshot=await BNaviRegionalPreview.preview({points,...profile,journey:'dig',custom:{preferences:options},requiredCrossing:previous.baseline.crossing,request:{regionalDigAlternative:alt,regionalDigAlternativeLeg:points.length-1}},{endpointBindings:previous.baseline.sourceSnapshot.regionalPlan.endpointBindings??null,isCurrent:current,onProgress:msg=>{$('dig-candidate-status').textContent=msg}});
  if(!current())return;
  digResult=BNaviRegionalDig.add(previous,BNaviRegionalDig.candidate(snapshot,await BNaviRegionalPreview.recordData()));digSelected=0;renderRegionalCandidates();refreshMap();
 }catch(e){if(current())$('dig-candidate-status').textContent='追加候補は未完了。取得済み候補 '+previous.candidates.length+'件を保持：'+String(e.message||e)}
 finally{digBusy=false;calc.disabled=false;$('journey-mode-toggle').disabled=false}
}
function renderFerryDig(result,sig){
 comparison.reset();digResult={...result,ferryPreview:true};digSignature=sig;digSelected=0;renderCompare();
 const list=$('dig-candidate-list');list.replaceChildren();
 if(result.plan.endpointBindings?.length){
  const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='往復共通道路接続 '+result.plan.endpointBindings.length+'地点（計画専用）';details.append(summary);
  for(const b of result.plan.endpointBindings){const line=document.createElement('p'),actual=result.baseline.sharedRoadPoints?.find(x=>x.index===b.index)?.road;line.textContent=(b.index?'経由地'+b.index:'拠点')+'：元 '+fmt(b.requested)+' ／ 道路候補 '+fmt(b.road)+'（約'+b.meters+'m）'+(actual?' ／ 往復一致 '+fmt(actual):'');details.append(line)}list.append(details);
 }
 for(const [i,item] of result.candidates.entries()){
  const row=document.createElement('div');const choose=document.createElement('button');choose.type='button';choose.className='secondary';choose.textContent='候補 '+(i+1)+'：道路 '+(item.meters/1000).toFixed(1)+' km／道の重複 '+(item.overlap.ratio*100).toFixed(1)+'%';choose.onclick=()=>{if(!compareIdle()||sig!==signature()||digResult?.plan!==result.plan)return;digSelected=i;refreshMap();map.fit(sampled(item.sections.flatMap(s=>s.points),4000))};row.append(choose);
  const btn=document.createElement('button');btn.type='button';btn.textContent='道路計画GPX';btn.onclick=()=>{if(sig===signature())downloadGpx(BNaviFerryJourney.planningGpx(item),'B_Navi_ferry_dig_'+(i+1)+'.gpx')};row.append(btn);list.append(row);
  ferryActions(row,result,item,()=>!digBusy&&sig===signature()&&digResult?.ferryPreview&&digResult.plan===result.plan,msg=>{$('dig-candidate-status').textContent=msg});
  for(const e of item.events.filter(e=>e.kind==='ferry')){const a=document.createElement('a');a.href=e.source;a.target='_blank';a.rel='noopener noreferrer';a.textContent='⛴ '+e.fromName+' → '+e.toName+'（公式案内）';list.append(a,document.createElement('br'));}
 }
 for(const alt of [1,2])if(!(result.attempted??[0]).includes(alt)){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='帰路の代替候補 '+alt+' を追加計算';b.onclick=async()=>{if(!compareIdle()||sig!==signature()||digResult?.plan!==result.plan)return;const token=digToken,previous=digResult;digBusy=true;calc.disabled=true;$('journey-mode-toggle').disabled=true;const current=()=>digToken===token&&sig===signature()&&digResult===previous&&journeyMode==='dig';try{const deps=await ferryDeps();if(!current())return;const next=await BNaviFerryJourney.additional(previous,deps,alt,{isCurrent:current,onProgress:x=>{$('dig-candidate-status').textContent='代替候補 '+x.completed+'/'+x.total+'区間'}});if(current())renderFerryDig(next,sig)}catch(e){if(current())$('dig-candidate-status').textContent='追加候補未完了：'+e.message}finally{digBusy=false;calc.disabled=false;$('journey-mode-toggle').disabled=false}};list.append(b)}
 $('dig-candidate-status').textContent='フェリー周遊計画：一般道基準 '+(result.baseline.meters/1000).toFixed(1)+' km／候補 '+result.candidates.length+'件。船・原付橋参考区間は距離・重複評価外。'+(result.plan.endpointBindings||result.plan.stages.some(s=>['kanmon-walk','kanmon-road'].includes(s.crossingId))?'この計画は走行案内には対応していません。':'区間別案内を選択できます。');
 $('dig-adopt').disabled=true;refreshMap();if(result.candidates.length)map.fit(sampled(result.candidates[0].sections.flatMap(s=>s.points),4000));
}
$('ferry-restore-dig').addEventListener('click',async()=>{if(!compareIdle())return;const sig=signature(),token=digToken;try{const deps=await ferryDeps(),v=BNaviFerryJourney.decode(localStorage.getItem(FERRY_PLAN_KEY),deps),r=v.record,c=r.plan.context,profile=window.BNaviJourneyMode.getProfile();if(!compareIdle()||sig!==signature()||token!==digToken)return;if(c.journey!=='dig'||c.vehicle!==profile.vehicle||c.style!==profile.style||JSON.stringify(r.plan.points)!==JSON.stringify(digPoints())||JSON.stringify(c.options.custom??null)!==JSON.stringify({preferences:prefs()}))throw Error('保存時と同じ地点・車種・ディグ設定にしてから復元してください');clearDigResult();const baseline=BNaviFerryJourney.summarize(r.baselinePlan,r.baselineSnapshot);renderFerryDig({plan:r.plan,baselinePlan:r.baselinePlan,baseline,candidates:[v.item],rejected:[],attempted:[0],navigable:false},signature());}catch(e){$('dig-candidate-status').textContent=e.message}});
// Route first. OSM proximity is an explicit recovery option, never a startup dependency.
let nextDigEndpointAssist=false;
const regionalEndpointTrial=()=>new URLSearchParams(window.location.search).get('regionalEndpointTrial')==='1';
// OSM proximity screening is a candidate only; existing BRouter audits stay mandatory.
async function preflightRegionalDig(plan,opts){
 const module=window.BNaviRegionalEndpointPreflight;
 if(!module)throw Error('道路事前照合の更新が必要です。アプリを更新してください。');
 const r=await module.inspect(plan,opts);
 if(!opts.isCurrent())throw Error('計算条件が変更されました');
 if(r.status==='bindings'){
  if(!r.bindings.length)return [];
  const lines=r.bindings.map(b=>(b.index?'経由地'+b.index:'拠点')+'：'+fmt(b.requested)+' → '+fmt(b.road)+'（約'+b.meters+'m）');
  if(!window.confirm('往路・復路で同じ道路候補を使いますか？ 元の指定地点は変更しません。施設入口・通行条件は未確定で、経路計算後に再監査します。\n'+lines.join('\n')))throw Error('共通道路接続の承認を中止しました');
  if(!opts.isCurrent())throw Error('計算条件が変更されました');
  return r.bindings;
 }
 if(r.status==='review'){
  const e=Error('道路事前照合：'+(r.candidate.index?'経由地'+r.candidate.index:'拠点')+'が一般道路候補から約'+r.candidate.meters+'m離れています。長距離計算はまだ開始していません。');
  e.endpointCandidate=r.candidate;throw e;
 }
 if(r.status==='unavailable')throw Error('道路補助照合が利用できません：'+r.reason+'。指定地点は変更していません。通常計算で再試行できます。');
}
// The candidate is a road proximity or rejected route endpoint, not a verified entrance.
function offerDigEndpoint(error,sig,token){
 const c=error?.endpointCandidate;
 if(!c||signature()!==sig||digToken!==token||journeyMode!=='dig')return;
 const points=digPoints(),original=points[c.index];
 if(!original||JSON.stringify(original)!==JSON.stringify(c.requested))return;
 const list=$('dig-candidate-list'),name=c.index===0?'拠点':'経由地'+c.index;
 const note=document.createElement('p');
 note.textContent=name+'の指定地点 '+fmt(c.requested)+' ／ 道路候補 '+fmt(c.road)+'（約'+c.meters+'m）。'+(c.source==='osm-preflight'?'OSM道路形状の近接候補。':'BRouterの道路候補。')+'施設入口・往復接続は未確認。確認後に再計算します。';
 list.append(note);
 const current=()=>!digBusy&&signature()===sig&&digToken===token&&journeyMode==='dig'&&!state.navActive&&!freeRideInProgress();
 const show=document.createElement('button');show.type='button';show.className='secondary';show.textContent='指定地点と道路候補の範囲を地図で確認';
 show.onclick=()=>{if(current())map.fit([c.requested,c.road])};list.append(show);
 const assist=document.createElement('button');assist.type='button';assist.className='secondary';assist.textContent='道路補助照合（OSM）を試す';
 assist.onclick=()=>{if(current()){nextDigEndpointAssist=true;calc.click()}};list.append(assist);
 const use=document.createElement('button');use.type='button';use.className='secondary';use.textContent='道路候補に変更して再計算の準備';
 use.onclick=()=>{
  if(!current()||!window.confirm(name+'を '+fmt(c.requested)+' から '+fmt(c.road)+' に変更しますか？ 約'+c.meters+'m離れています。施設入口は未確認です。元の地点は上記座標で再指定できます。'))return;
  if(c.index===0)$('start').value=fmt(c.road);else state.via[c.index-1]=fmt(c.road);
  clearDigResult();renderVia();saveDraft();updateInputStatus();refreshMap();
  $('dig-candidate-status').textContent=name+'を道路候補へ変更しました（元の地点 '+fmt(c.requested)+'）。ディグ周遊候補を再計算して往復接続を確認してください。';
 };list.append(use);
}
const calc=$('dig-calculate');calc.addEventListener('click',async()=>{if(digBusy||journeyMode!=='dig'||state.navActive||freeRideInProgress()||window.BNaviRegionalRideSession?.active?.()||window.BNaviExplore?.isBrowsing())return;showRouteStatus('dig-candidate-status','');let points,profile,islandTrip=false;try{points=digPoints();profile=window.BNaviJourneyMode.getProfile();islandTrip=profile.vehicle===2?BNaviShimanamiBigRouter.potential(points,2):BNaviShimanamiWebRouter.needsSpecialJourney(points,profile.vehicle);if(!islandTrip&&!(window.BNaviRegionalPreview?.enabled()&&usePublicBrouter()))BNaviDigAccess.check(points,profile.vehicle,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter)}catch(e){showRouteStatus('dig-candidate-status',e.message,true);return}const endpointAssist=nextDigEndpointAssist;nextDigEndpointAssist=false;clearDigResult();const token=digToken,sig=signature();digBusy=true;calc.disabled=true;$('journey-mode-toggle').disabled=true;refreshMap();try{const options=prefs();if(usePublicBrouter()&&window.BNaviFerryChoice){
 const f=await BNaviFerryChoice.request({points,...profile,journey:'dig'},{isCurrent:()=>token===digToken&&sig===signature()&&journeyMode==='dig'});
 if(token!==digToken||sig!==signature())return;
 if(!f){$('dig-candidate-status').textContent='フェリー選択を閉じたので検索を中止したよ。';return;}
 if(f.kind==='ferry-pending'){
 const result=await ferryJourney({points,...profile,journey:'dig',options:{custom:{preferences:options}}},f,()=>token===digToken&&sig===signature()&&journeyMode==='dig',msg=>{$('dig-candidate-status').textContent=msg},endpointAssist?preflightRegionalDig:null);
 if(token!==digToken||sig!==signature())return;
 renderFerryDig(result,sig);return;
 }
 }if(window.BNaviRegionalPreview?.enabled()&&usePublicBrouter()){
 const currentRegional=()=>token===digToken&&sig===signature()&&journeyMode==='dig';
 const publishRegional=async result=>{const deps=await BNaviRegionalPreview.recordData();if(!currentRegional())return;const item=BNaviRegionalDig.candidate(result,deps);comparison.reset();renderCompare();digResult=BNaviRegionalDig.add(null,item);digSignature=sig;digSelected=0;renderRegionalCandidates();refreshMap();if(digResult.candidates.length)map.fit(sampled(digResult.candidates[0].sections.flatMap(s=>s.points),4000));};
 const result=await BNaviRegionalPreview.preview({points,...profile,journey:'dig',custom:{preferences:options}},{preflight:endpointAssist?preflightRegionalDig:null,forcePreflight:endpointAssist,endpointRepair:regionalEndpointTrial(),isCurrent:currentRegional,onBaseReady:publishRegional,onProgress:msg=>{if(currentRegional())$('dig-candidate-status').textContent=msg}});
 if(!currentRegional())return;
 if(result){await publishRegional(result);return;}
 }if(!islandTrip)BNaviDigAccess.check(points,profile.vehicle,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter);if(islandTrip){let gateList=[];if(profile.vehicle===2){$('dig-candidate-status').textContent='大型：IC一般道接続を照合中…';const response=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:new URLSearchParams({data:BNaviDigBig.icQuery(points)}),signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('ICデータ取得失敗 HTTP '+response.status);gateList=BNaviDigBig.gates((await response.json()).elements,BNaviShimanamiWebRouter);BNaviDigBig.plan(points,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,gateList);}let perimeterElements=[],nearestCoast=null,terrain=null,perimeterNote='';const selectedTerrain=BNaviDigTerrain.normalize(options);const autoMix=options.terrain==='auto';const terrainPrefs=autoMix?{coast:true,mountain:true,river:false}:selectedTerrain;const mixedOptions=choice=>autoMix&&choice!=='auto'?{...options,terrain:choice,...BNaviDigTerrain.mixPreferences(choice)}:options;try{const stages=profile.vehicle===2?BNaviDigBig.plan(points,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,gateList):BNaviShimanamiWebRouter.plan(points,profile.vehicle,BNaviShimanamiGeometry,BNaviBridgeReferences);const q=autoMix&&!BNaviDigTerrain.mixPlan(stages).size?null:Object.values(terrainPrefs).some(Boolean)?BNaviDigShimanami.perimeterQuery(stages,BNaviShimanamiWebRouter,terrainPrefs):null;if(q){$('dig-candidate-status').textContent='島の外周道路を照合中…';perimeterElements=await BNaviDigTerrain.fetchElements(q,fetch);terrain=BNaviDigTerrain.build(perimeterElements);nearestCoast=terrain.coast;perimeterNote='／地形候補を比較'+(Object.keys(terrainPrefs).some(k=>terrainPrefs[k]&&!terrain.available[k])?'（一部地形データなし）':'');}}catch(e){perimeterNote='／'+String(e.message||e).slice(0,160);if(options.coast||autoMix){try{const coast=await BNaviCoastCorridor.load(fetch);terrain={coast:p=>BNaviCoastCorridor.nearestKm(p,coast),river:()=>Infinity,mountain:()=>0,available:{coast:true,river:false,mountain:false}};nearestCoast=terrain.coast;perimeterNote+='／海に近い道を選びました（外周道路の候補なし）'}catch{}}else if(options.mountain||options.river)perimeterNote+='／森林・水辺に近い道を優先';}const result=profile.vehicle===2?await BNaviDigBig.generate({points,style:profile.style,router:BNaviShimanamiWebRouter,big:BNaviShimanamiBigRouter,refs:BNaviBridgeReferences,gateList,terrain,autoMix,preferences:terrainPrefs,elements:perimeterElements,isCurrent:()=>token===digToken&&sig===signature()&&journeyMode==='dig',onProgress:msg=>{$('dig-candidate-status').textContent=msg},query:(p,stage,kind,alt,choice)=>stage.type==='highway'?BNaviPublicBrouter.query(p,2,1,fetch,null,{allowMotorway:true,allowToll:true},{alternativeIndex:0}):BNaviPublicBrouter.query(p,2,1,fetch,null,kind==='baseline'?null:{preferences:mixedOptions(choice)},kind==='baseline'?{alternativeIndex:0}:{digStyle:profile.style,alternativeIndex:alt})}):await BNaviDigShimanami.generate({points,...profile,perimeterElements,nearestCoast,terrain,autoMix,preferences:terrainPrefs,router:BNaviShimanamiWebRouter,geometry:BNaviShimanamiGeometry,refs:BNaviBridgeReferences,bridgePreview:androidBridgePreview,isCurrent:()=>token===digToken&&sig===signature()&&journeyMode==='dig',onProgress:msg=>{$('dig-candidate-status').textContent=msg},query:(p,v,style,kind,alt,stage,choice)=>BNaviPublicBrouter.query(p,v,1,fetch,null,kind==='baseline'?null:{preferences:mixedOptions(choice)},{...(kind==='baseline'?{}:{digStyle:style}),alternativeIndex:kind==='baseline'?0:((stage.checkpoint%2===0)?alt:0)})});if(token!==digToken||sig!==signature())return;result.candidates=BNaviDigReverse.rank(result.candidates);digResult={...result,islandPreview:true,gateList};digSignature=sig;digSelected=0;comparison.put(comparisonKey(),profile.style,digResult,0,options.terrain);renderCompare();const list=$('dig-candidate-list');result.candidates.forEach((item,i)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='島巡り候補 '+(i+1)+'：'+(item.meters/1000).toFixed(1)+' km／島内道の重複 '+(item.overlap.ratio*100).toFixed(1)+'%'+(item.terrain?'／優先地形推定 '+(item.terrain.fraction*100).toFixed(0)+'%':'')+(item.mixAttempt?'／山・海の組合せ '+item.mixAttempt+(item.mix?'（山・海推定評価あり）':'（地形未確認）'):'');b.onclick=()=>{if(sig!==signature()||state.navActive||freeRideInProgress())return;adopted=null;adoptedSig='';blankRoute();$('dig-export').disabled=true;$('dig-save').disabled=true;$('dig-named-save').disabled=true;$('dig-adopt-status').textContent='';syncNavigationButtons();digSelected=i;comparison.select(comparisonKey(),$('dig-style').value,i,prefs().terrain);renderCompare();refreshMap();map.fit(sampled(item.sections.flatMap(s=>s.points),4000))};list.append(b)});$('dig-candidate-status').textContent='しまなみ周遊：一般ルート '+(result.baseline.meters/1000).toFixed(1)+' km／候補 '+result.candidates.length+'件。'+(result.big?'高速は島渡り接続のみ・重複評価外。経由島は一般道。':'橋は参考線・重複評価外。確定後は島内案内・道路GPX保存が可能。')+perimeterNote;$('dig-adopt').disabled=!result.candidates.length;refreshMap();if(result.candidates.length)map.fit(sampled(result.candidates[0].sections.flatMap(s=>s.points),4000));return;}let coastData=null,coastWarning=options.mountain||options.river?'／景色は地図情報から推定':'';if(options.coast){try{coastData=await BNaviCoastCorridor.load(fetch)}catch(e){coastWarning='／海岸線データ取得失敗・海沿い未評価';}}const result=await BNaviDigLoop.generate({points,...profile,coastScore:coastData?track=>BNaviCoastCorridor.scoreTrack(track,coastData):null,coastalPoints:options.coast&&coastData?BNaviDigLoop.coastalVariant(points,(x,y)=>BNaviCoastRoute.bundledCorridor(x,y)):null,isCurrent:()=>token===digToken&&sig===signature()&&journeyMode==='dig',onProgress:msg=>{$('dig-candidate-status').textContent=msg},query:async(p,v,style,kind,alternative)=>{BNaviDigAccess.check(p,v,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter);const r=await BNaviPublicBrouter.query(p,v,1,fetch,null,kind==='baseline'?null:{preferences:options},kind==='baseline'?{alternativeIndex:0,allowLongDig:true}:{digStyle:style,alternativeIndex:alternative,allowLongDig:true});BNaviDigAccess.check(r.track.points,v,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,{track:true});return r}});if(token!==digToken||sig!==signature())return;result.candidates=BNaviDigReverse.rank(result.candidates);digResult=result;digSignature=sig;digSelected=0;comparison.put(comparisonKey(),profile.style,digResult,0,options.terrain);renderCompare();if(!result.candidates.length){$('dig-candidate-status').textContent='基準 '+(result.baseline.meters/1000).toFixed(1)+' km／上限 '+(result.maxMeters/1000).toFixed(1)+' km。距離条件を満たす候補なし（超過 '+result.rejected.length+'件）。経由地やスタイルを変更してね。';refreshMap();return;}const list=$('dig-candidate-list');result.candidates.forEach((item,i)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=(i===0?'推奨候補':'候補 '+(i+1))+'：'+(item.meters/1000).toFixed(1)+' km（'+(item.extraPercent>=0?'+':'')+item.extraPercent.toFixed(1)+'%）'+(item.distanceBand==='extended'?'・遠回り許容':'')+' ／ 道の重複 '+(item.overlap.ratio*100).toFixed(1)+'%'+(item.coast?' ／ 沿岸推定 '+item.coast.coastalKm.toFixed(1)+' km':'');b.onclick=()=>{if(sig!==signature()||state.navActive||freeRideInProgress())return;adopted=null;adoptedSig='';blankRoute();$('dig-export').disabled=true;$('dig-save').disabled=true;$('dig-named-save').disabled=true;$('dig-adopt-status').textContent='';syncNavigationButtons();digSelected=i;comparison.select(comparisonKey(),$('dig-style').value,i,prefs().terrain);renderCompare();refreshMap();map.fit(sampled(item.track.points,4000));};list.append(b)});$('dig-candidate-status').textContent='周遊候補 '+result.candidates.length+'件。候補を選択して確定してください。'+(result.errors?.length?' 一部の候補は取得できませんでした。':'')+(coastWarning?' 景色を十分に評価できない場合があります。':'');$('dig-adopt').disabled=false;refreshMap();map.fit(sampled(result.candidates[0].track.points,4000));}catch(e){showRouteStatus('dig-candidate-status',String(e.message||e),true);offerDigEndpoint(e,sig,token)}finally{digBusy=false;calc.disabled=false;$('journey-mode-toggle').disabled=false;}});
const access=(p,v,track)=>BNaviDigAccess.check(p,v,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,{track});
const validateRecord=record=>record?.version===3?BNaviDigBig.validate(record,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,BNaviBridgeReferences):record?.version===2?BNaviDigIslandRide.validate(record,BNaviShimanamiWebRouter,BNaviShimanamiGeometry,BNaviBridgeReferences):BNaviDigRide.validate(record,access);
const adopt=record=>{const r=validateRecord(record);sessionChanged=false;comparison.setEnabled(false);renderCompare();if(r.version===3){const track=BNaviDigRide.densify(BNaviDigBig.merged(r));BNaviDigRide.targetIndices(track.points,r.stops);adopted=r;adoptedSig=signature();state.routeType='normal';state.routes=r.sections.map(s=>({...s,type:'road',label:s.label}));state.gpsPoints=track.points;state.turnCues=track.cues;state.currentGpx=BNaviPublicBrouter.gpxFromTrack(track,'DIG Shimanami 126cc+');state.cumKm=[0];for(let i=1;i<track.points.length;i++)state.cumKm.push(state.cumKm[i-1]+km(track.points[i-1],track.points[i]));state.activeRoutingVehicle=2;state.activeRoutingMode=1;state.activeRouteTuning=null;state.shimanamiBigMode=true;state.customRouting=false;state.saidCues=new Set();$('dig-adopt-status').textContent='大型島巡り確定：'+(r.meters/1000).toFixed(1)+' km。高速接続を含みます。';for(const id of ['dig-export','dig-save','dig-named-save'])$(id).disabled=false;refreshMap();syncNavigationButtons();return;}if(r.version===2){const plan=r.plan;delete r.plan;adopted=r;adoptedSig=signature();state.routeType='shimanami';state.routes=plan.sections;state.islandLegs=plan.guidance;state.islandIndex=0;state.awaitingBridge=false;state.shimanamiPlanPoints=r.stops;state.shimanamiWebBuilt=true;state.activeRoutingVehicle=r.vehicle;state.activeRoutingMode=1;state.activeRouteTuning=null;state.customRouting=false;state.currentGpx=null;loadIslandGuidance(0);$('dig-adopt-status').textContent='島巡り確定：'+(r.meters/1000).toFixed(1)+' km。橋は現地標識優先、島内案内のみ。';$('dig-export').disabled=false;$('dig-save').disabled=false;$('dig-named-save').disabled=false;refreshMap();syncNavigationButtons();return;}const navTrack=BNaviDigRide.densify(r.track);BNaviDigRide.targetIndices(navTrack.points,r.stops);const gpx=BNaviPublicBrouter.gpxFromTrack(navTrack,r.rainAvoid?'DIG rain avoidance':'DIG '+r.style);adopted=r;adoptedSig=signature();state.routeType='normal';state.gpsPoints=navTrack.points;state.turnCues=navTrack.cues;state.currentGpx=gpx;state.routes=[{type:'road',points:sampled(r.track.points),color:'#7957b5',width:5,label:r.rainAvoid?'DIG 雨雲回避':'DIG '+r.style,gpx}];state.cumKm=[0];for(let i=1;i<navTrack.points.length;i++)state.cumKm.push(state.cumKm[i-1]+km(navTrack.points[i-1],navTrack.points[i]));state.activeRoutingVehicle=r.vehicle;state.activeRoutingMode=1;state.activeRouteTuning=null;state.customRouting=false;state.saidCues=new Set();$('dig-adopt-status').textContent=(r.rainAvoid?'雨雲回避確定：':'確定：')+(r.meters/1000).toFixed(1)+' km。音声案内を開始できます。自動再探索なし。';$('dig-export').disabled=false;$('dig-save').disabled=false;$('dig-named-save').disabled=false;refreshMap();syncNavigationButtons();};
$('dig-adopt').addEventListener('click',()=>{if(digResult?.ferryPreview||digResult?.regionalPreview){$('dig-adopt-status').textContent='この候補は計画専用です。走行案内には対応していません。';return}if(state.navActive||freeRideInProgress()||digBusy||!digResult?.candidates.length||digSignature!==signature())return;try{const item=digResult.candidates[digSelected];const base={...window.BNaviJourneyMode.getProfile(),preferences:prefs(),stops:digPoints(),baselineMeters:digResult.baseline.meters};adopt(digResult.big?{...base,version:3,gates:digResult.gateList,sections:item.sections}:digResult.islandPreview?BNaviDigIslandRide.fromCandidate(item,base):{version:1,...base,track:item.track});}catch(e){$('dig-adopt-status').textContent=e.message}});
$('dig-export').addEventListener('click',()=>{if(window.BNaviJourneyMode.hasAdopted()){try{if(adopted.version===2)downloadGpx(BNaviDigIslandRide.roadGpx(adopted),'B_Navi_DIG_Shimanami_island_roads.gpx');else downloadGpx(state.currentGpx,'B_Navi_DIG.gpx')}catch(e){$('dig-adopt-status').textContent=e.message}}});
$('dig-save').addEventListener('click',()=>{if(!window.BNaviJourneyMode.hasAdopted())return;try{localStorage.setItem('bnavi.dig-route.v1',JSON.stringify(adopted));$('dig-adopt-status').textContent='ディグルートを端末に保存したよ。'}catch(e){$('dig-adopt-status').textContent='保存失敗：'+e.message}});
const loadRecord=record=>{const r=validateRecord(record);comparison.reset();if(r.version===1)BNaviDigRide.targetIndices(BNaviDigRide.densify(r.track).points,r.stops);clearDigResult();$('start').value=fmt(r.stops[0]);$('goal').value=$('start').value;state.via=r.stops.slice(1,-1).map(fmt);$('dig-vehicle').value=String(r.vehicle);$('dig-style').value=r.style;const p={...BNaviRouteTuning.normalizePreferences(r.preferences),mountain:r.preferences?.mountain===true,river:r.preferences?.river===true};for(const [id,k] of [['dig-view','view'],['dig-ride','ride'],['dig-width','cruiseWidth']])$(id).value=p[k];$('dig-terrain-choice').value=terrainChoice(r.preferences);saveStyle();$('dig-width-label').hidden=p.ride!=='cruise';renderVia();saveDraft();adopt(r);map.fit(sampled(r.version>=2?r.sections.flatMap(s=>s.points):r.track.points,4000));};
const idle=()=>journeyMode==='dig'&&!state.navActive&&!freeRideInProgress()&&!digBusy&&!state.demoTimer&&!window.BNaviRegionalRideSession?.active?.();
// Restore only after both route and general baseline have been independently audited.
 const restoreRegional=async(record,guard)=>{
  const deps=await BNaviRegionalPreview.recordData();if(!guard())return false;
  const v=BNaviRegionalDigAdoption.validate(record,deps),p=v.plan,preferences=p.preferences;
  const normalized=BNaviRouteTuning.normalizePreferences(preferences),terrain=terrainChoice(preferences);
  // Only restore preferences supported by the current Dig UI; never silently
  // change a hidden option in an adopted route.
  const expected={...BNaviRouteTuning.normalizePreferences({view:normalized.view,ride:normalized.ride,cruiseWidth:normalized.cruiseWidth,backroad:false,coast:terrain==='coast',signalUltra:false}),terrain,mountain:terrain==='mountain',river:terrain==='river'};
  if(BNaviRegionalStageRunner.planKey(expected)!==BNaviRegionalStageRunner.planKey(preferences))throw Error('保存時の追加設定が現行画面に対応していません');
  if(!window.confirm('保存済みの広域ディグと有料横断を復元しますか？ 案内開始は別操作です。')||!guard())return false;
  const exact=pt=>pt.map(String).join(',');
  clearDigResult();comparison.reset();$('start').value=exact(p.stops[0]);$('goal').value=$('start').value;state.via=p.stops.slice(1,-1).map(exact);
  $('dig-vehicle').value=String(p.vehicle);$('dig-style').value=p.style;for(const [id,k] of [['dig-view','view'],['dig-ride','ride'],['dig-width','cruiseWidth']])$(id).value=normalized[k];$('dig-terrain-choice').value=terrain;
  saveStyle();$('dig-width-label').hidden=normalized.ride!=='cruise';renderVia();updatePointSummaries();saveDraft();try{localStorage.setItem('bnavi.dig-options.v1',JSON.stringify(prefs()))}catch{}
  digResult=BNaviRegionalDigBaseline.apply(BNaviRegionalDig.add(null,p.candidate),v.baseline);digResult.confirmed=v.record.plan;digResult.adoptedRegional=v.record;digResult.attempted=[0,1,2];digResult.restoredPlan=true;digSignature=signature();digSelected=0;
  renderCompare();renderRegionalCandidates();refreshMap();syncNavigationButtons();map.fit(sampled(p.sections.flatMap(s=>s.points),4000));$('dig-adopt-status').textContent='広域ルートを復元しました。拠点から区間別案内を開始できます。';return true;
 };
 const adoptedLoad=$('dig-regional-adopt-load');if(adoptedLoad){adoptedLoad.hidden=!window.BNaviRegionalPreview?.enabled?.();adoptedLoad.addEventListener('click',async()=>{if(!idle()||!window.BNaviRegionalPreview?.enabled?.())return;const token=digToken,sig=signature();try{const raw=localStorage.getItem(REGIONAL_ADOPT_KEY);if(!raw||raw.length>4000000)throw Error('保存資料なし・容量超過');await restoreRegional(JSON.parse(raw),()=>idle()&&token===digToken&&sig===signature())}catch(e){$('dig-adopt-status').textContent='読込失敗：'+e.message}})}
 const regionalLoad=$('dig-regional-load');if(regionalLoad){regionalLoad.hidden=!window.BNaviRegionalPreview?.enabled?.();regionalLoad.addEventListener('click',async()=>{if(!idle()||!window.BNaviRegionalPreview?.enabled?.())return;const token=digToken,sig=signature();try{const deps=await BNaviRegionalPreview.recordData();if(!idle()||token!==digToken||sig!==signature())return;const v=BNaviRegionalDigRecord.decode(localStorage.getItem(REGIONAL_DIG_RECORD_KEY),deps),profile=window.BNaviJourneyMode.getProfile();if(v.vehicle!==profile.vehicle||v.style!==profile.style||BNaviRegionalStageRunner.planKey(v.stops)!==BNaviRegionalStageRunner.planKey(digPoints())||BNaviRegionalStageRunner.planKey(v.preferences)!==BNaviRegionalStageRunner.planKey(prefs()))throw Error('保存時と同じ拠点・経由地・車種・スタイル・設定を指定してください');if(!window.confirm('保存済みの有料横断を含む計画を再表示しますか？ 走行案内は行いません。'))return;clearDigResult();comparison.reset();renderCompare();digResult=BNaviRegionalDig.add(null,v.candidate);digResult.confirmed=v.record;digResult.attempted=[0,1,2];digResult.restoredPlan=true;digSignature=signature();digSelected=0;renderRegionalCandidates();refreshMap();map.fit(sampled(v.sections.flatMap(s=>s.points),4000));$('dig-adopt-status').textContent='保存計画を再監査して復元しました。'}catch(e){$('dig-adopt-status').textContent='広域計画の読込失敗：'+e.message}})}
$('dig-load').addEventListener('click',()=>{if(!idle())return;try{loadRecord(JSON.parse(localStorage.getItem('bnavi.dig-route.v1')||'null'))}catch(e){$('dig-adopt-status').textContent='読込失敗：'+e.message}});
const refreshDigLibrary=async()=>{try{const rows=(await BNaviMyRouteLibrary.list()).filter(x=>['dig','dig-regional'].includes(x.type));const select=$('dig-named-select');const prior=select.value;select.replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='保存ルートを選択';select.append(empty);for(const row of rows){const o=document.createElement('option');o.value=row.id;o.textContent=row.name+'（'+['50cc','125cc','126cc以上'][row.vehicle]+'）';select.append(o)}select.value=rows.some(r=>r.id===prior)?prior:'';return rows}catch(e){$('dig-adopt-status').textContent='一覧取得失敗：'+e.message;return []}};
$('dig-library').addEventListener('toggle',()=>{if($('dig-library').open)refreshDigLibrary()});
$('dig-named-save').addEventListener('click',async()=>{if(!idle())return;if(digResult?.regionalPreview){const group=digResult,plan=group.confirmed,sig=signature();if(!plan||!group.distanceBaseline||digSignature!==sig)return;try{const name=BNaviMyRouteLibrary.cleanName($('dig-name').value);if(!name)throw Error('ルート名を入力してね。');const deps=await BNaviRegionalPreview.recordData(),v=BNaviRegionalDigAdoption.adopt(plan,group.distanceBaseline.snapshot,deps),rows=await refreshDigLibrary();if(!idle()||digResult!==group||group.confirmed!==plan||signature()!==sig)return;const prior=rows.find(x=>x.vehicle===v.plan.vehicle&&x.name.toLowerCase()===name.toLowerCase());if(prior&&!window.confirm('同名のディグルートを上書きする？'))return;const saved=await BNaviMyRouteLibrary.save({name,vehicle:v.plan.vehicle,start:v.plan.stops[0].join(','),goal:v.plan.stops[0].join(','),via:v.plan.stops.slice(1,-1).map(p=>p.join(',')),route:{type:'dig-regional',sections:v.plan.sections.filter(s=>s.type==='road').map(s=>({type:'road',points:s.points})),regionalRecord:v.record}},prior?.id);await refreshDigLibrary();$('dig-named-select').value=saved.id;$('dig-adopt-status').textContent='基準付き広域ディグをマイルート集に保存しました。'}catch(e){$('dig-adopt-status').textContent=e.message}return}if(!window.BNaviJourneyMode.hasAdopted())return;try{const r=adopted,name=BNaviMyRouteLibrary.cleanName($('dig-name').value);if(!name)throw Error('ルート名を入力してね。');const rows=await refreshDigLibrary();if(!idle()||adopted!==r)return;const prior=rows.find(x=>x.vehicle===r.vehicle&&x.name.toLowerCase()===name.toLowerCase());if(prior&&!window.confirm('同名のディグルートを上書きする？'))return;const saved=await BNaviMyRouteLibrary.save({name,vehicle:r.vehicle,start:fmt(r.stops[0]),goal:fmt(r.stops[0]),via:r.stops.slice(1,-1).map(fmt),route:{type:'dig',sections:r.version>=2?r.sections.filter(s=>s.type==='road'||s.type==='highway').map(s=>({type:'road',points:s.points})):[{type:'road',points:r.track.points}],digRecord:r}},prior?.id);await refreshDigLibrary();$('dig-named-select').value=saved.id;$('dig-adopt-status').textContent='ディグ・マイルートを保存しました。'}catch(e){$('dig-adopt-status').textContent=e.message}});
$('dig-named-load').addEventListener('click',async()=>{if(!idle())return;const id=$('dig-named-select').value;if(!id)return;try{const item=await BNaviMyRouteLibrary.get(id);if(!idle()||$('dig-named-select').value!==id)return;if(item?.route?.type==='dig-regional'){if(!window.BNaviRegionalPreview?.enabled?.())throw Error('広域ルートの復元に対応していません');const token=digToken,sig=signature();if(await restoreRegional(item.route.regionalRecord,()=>idle()&&token===digToken&&sig===signature()&&$('dig-named-select').value===id))$('dig-name').value=item.name;return}if(item?.route?.type!=='dig')throw Error('ディグルートではありません');loadRecord(item.route.digRecord);$('dig-name').value=item.name}catch(e){$('dig-adopt-status').textContent=e.message}});
$('dig-named-delete').addEventListener('click',async()=>{if(!idle())return;const id=$('dig-named-select').value;if(!id)return;try{const item=await BNaviMyRouteLibrary.get(id);if(!idle()||!['dig','dig-regional'].includes(item?.route?.type))return;if(!window.confirm('保存済みディグ「'+item.name+'」を削除する？'))return;await BNaviMyRouteLibrary.drop(id);await refreshDigLibrary()}catch(e){$('dig-adopt-status').textContent=e.message}});
for(const id of ['dig-vehicle','dig-style'])$(id).addEventListener('change',()=>{clearDigResult();renderCompare();refreshMap();syncNavigationButtons()});for(const id of optionIds)$(id).addEventListener('change',()=>{$('dig-width-label').hidden=prefs().ride!=='cruise';try{localStorage.setItem('bnavi.dig-options.v1',JSON.stringify(prefs()))}catch{}clearDigResult();renderCompare();refreshMap();syncNavigationButtons()});render();}
// A new script can be served to an older installed PWA document. Never label it
// as a complete updated UI; request a fresh HTML navigation once, without deleting data.
function checkWeatherShell(){
 const ids=['weather-toggle','weather-panel','map-weather-radar-toggle','map-rain-avoid','weather-radar-layer','weather-icons-layer','weather-route-layer'];
 const modules=['BNaviWeather','BNaviWeatherMap','BNaviWeatherUI','BNaviWeatherAvoid','BNaviRainGuide','BNaviRainDig','BNaviRainIsland','BNaviRainLive'];
 const complete=ids.every(id=>!!$(id))&&modules.every(name=>!!window[name]);
 if(complete){try{const url=new URL(location.href);if(url.searchParams.has('shell_recovery')){url.searchParams.delete('shell_recovery');url.searchParams.delete('refresh');history.replaceState(history.state,'',url.href)}}catch{}return true;}
 const indicator=$('bnavi-runtime-build');if(indicator)indicator.textContent=BNAVI_RUNNING_VERSION+' / 画面更新が必要';
 const bar=document.querySelector('.topbar .topright');
 if(bar&&!$('bnavi-shell-recovery')){
  const button=document.createElement('button');button.id='bnavi-shell-recovery';button.type='button';button.textContent='↻ 画面更新';button.title='天気機能の画面を最新版に更新';
  button.style.cssText='display:inline-flex!important;align-items:center;flex:0 0 auto;min-height:38px;padding:4px 8px;background:#167b9a;color:white;border:1px solid #8bd9ee;border-radius:8px;font-size:12px;white-space:nowrap';
  bar.insertBefore(button,$('journey-mode-toggle')||null);
  button.addEventListener('click',()=>recover(true));
 }
 function recover(manual){
  if(navigator.onLine===false){if(indicator)indicator.textContent='オフライン：画面更新には通信が必要';return;}
  if(!/^https?:$/.test(location.protocol))return;
  const url=new URL(location.href);
  if(!manual&&url.searchParams.get('shell_recovery')===BNAVI_RUNNING_VERSION)return;
  url.searchParams.set('shell_recovery',BNAVI_RUNNING_VERSION);url.searchParams.set('refresh',String(Date.now()));
  // The recovery navigation is network-only in the new worker. Old workers also
  // use network-first HTML, with no pre-existing entry for this unique URL.
  location.replace(url.href);
 }
 // A mixed shell is only detected during startup, before route restoration.
 recover(false);
 return false;
}
function bindAppUpdater(){
 const indicator=$('bnavi-runtime-build'),button=$('bnavi-refresh-app');
 if(indicator)indicator.textContent=BNAVI_RUNNING_VERSION;
 // A newly loaded script can be paired with older installed HTML. Create the
 // settings control at runtime, independently of the desktop header button.
 const settings=$('settings-dialog');
 if(settings&&!$('bnavi-settings-refresh-app')){
  const section=document.createElement('section');
  section.id='bnavi-update-settings';section.className='voice-settings';
  section.style.cssText='margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #dce8eb;gap:8px';
  section.innerHTML='<h3>↻ アプリ更新</h3><p id="bnavi-settings-current-version" class="smallprint"></p><button id="bnavi-settings-refresh-app" type="button" class="primary" style="display:block;width:100%;min-height:44px">↻ 最新版へ更新</button><p id="bnavi-settings-update-status" class="smallprint" role="status" aria-live="polite">古いアプリ本体キャッシュだけを整理します。保存ルート・お気に入り・GPX・地図・設定は保持します。</p>';
  const head=settings.querySelector('.dialog-head');
  if(head)head.after(section);else settings.prepend(section);
 }
 const settingsButton=$('bnavi-settings-refresh-app'),settingsVersion=$('bnavi-settings-current-version'),settingsStatus=$('bnavi-settings-update-status');
 if(settingsVersion)settingsVersion.textContent='現在のバージョン：'+BNAVI_RUNNING_VERSION;
 const buttons=[button,settingsButton].filter(Boolean);
 const setUpdateState=(kind)=>{
  for(const item of buttons){
   item.disabled=kind==='running';
   item.textContent=kind==='running'?'更新中…':kind==='available'?'↻ 新版あり・更新':item===settingsButton?'↻ 最新版へ更新':'↻ 更新';
   item.title=kind==='available'?'新しいB_Naviが利用できます。タップして最新版へ更新':'更新プログラムを確認し、最新のB_Naviを再読み込み';
  }
 };
 const updateMessage=(message,error)=>{if(settingsStatus)settingsStatus.textContent=message;setMessage(message,error);};
 // Protect against a stale HTML shell mixed with the current script.
 document.querySelectorAll('#track-open-settings').forEach(node=>{const section=node.closest('section');if(section?.querySelector('h3')?.textContent==='実走GPXの取り出し')section.remove();else node.remove();});
 document.getElementById('track-export-dialog')?.remove();
 if(!buttons.length)return;
 const activeJourney=()=>state.navActive||(typeof freeRideInProgress==='function'&&freeRideInProgress());
 let updating=false;
 const updateApp=async()=>{
  if(updating)return;
  if(activeJourney()&&!window.confirm('現在の走行や案内を中断してB_Naviを更新する？'))return;
  if(navigator.onLine===false){updateMessage('オフラインでは最新版を取得できません。通信できるときに更新してね。',true);return;}
  updating=true;setUpdateState('running');
  if(settingsStatus)settingsStatus.textContent='最新版を確認しています…';
  try{
   // An installing worker may already be caching a newer app shell.
   // Delete only positively identified older versioned application caches.
   // The worker also removes obsolete shells after successful activation.
   // Offline map tiles, GPX inbox, route records and preferences stay intact.
   if('serviceWorker' in navigator){
    const reg=await navigator.serviceWorker.getRegistration();
    if(reg)await reg.update();
   }
   if(typeof caches!=='undefined'){
    const current=BNAVI_RUNNING_VERSION.match(/^v(\d+)-dev(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
    const olderShell=name=>{
     if(!name.startsWith('bnavi-pc-pwa-'))return false;
     const version=name.match(/^bnavi-pc-pwa-(?:\d{8}-)?(\d+)-dev(\d+)\.(\d+)\.(\d+)(?:-|$)/)?.slice(1).map(Number);
     if(!current||!version)return false;
     const difference=version.findIndex((value,index)=>value!==current[index]);
     return difference>=0&&version[difference]<current[difference];
    };
    const keys=await caches.keys();
    await Promise.all(keys.filter(olderShell).map(k=>caches.delete(k)));
   }
   const url=new URL(location.href);
   url.searchParams.set('shell_recovery',BNAVI_RUNNING_VERSION);
   url.searchParams.set('refresh',String(Date.now()));
   location.replace(url.href);
  }catch(error){
   updating=false;setUpdateState('idle');
   updateMessage('B_Naviの更新を確認できませんでした：'+String(error?.message||error),true);
  }
 };
 for(const item of buttons)item.addEventListener('click',updateApp);
 if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
   // Do not interrupt navigation or an ongoing route calculation.
   if(updating)return;
   setUpdateState('available');
   if(settingsStatus)settingsStatus.textContent='新版があります。更新ボタンで最新版へ切り替えられます。';
  });
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
   .then(reg=>reg.update().catch(()=>{})).catch(()=>{});
 }
}

function bindDigHelp(){
 const dialog=$('dig-help-dialog'),open=$('dig-development-note'),close=$('dig-help-close');
 if(!dialog||!open||!close)return;
 open.addEventListener('click',()=>{if(!dialog.open)dialog.showModal()});
 close.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()});
}
bindAppUpdater();bindDigHelp();const bnaviWeatherShellReady=checkWeatherShell();bindJourneyMode();bindRouteComparison();bindDigDemo();
if(bnaviWeatherShellReady)window.BNaviWeatherUI?.bind({announceWeather:speakWeather,getRoute:()=>{if(!canVoiceNavigate()||!state.routes.length||window.BNaviJourneyMode?.isBusy?.())return null;return {id:state.routes,sections:state.routeType==='shimanami'?state.routes:state.gpsPoints.length>=2?[{type:'road',points:state.gpsPoints}]:[]}},getLocation:()=>state.digDemo||state.demoTimer?null:state.location,getCenter:()=>[map.lat,map.lon],getMarkers,isBusy:()=>state.navActive||freeRideInProgress()||!!state.demoTimer||!!window.BNaviExplore?.isBrowsing()});
// Standalone rain search: never called by calculate() or ordinary preferences.
// Island search preserves the original bridge geometry and checkpoint metadata.
function rainIslandRoad(stage,track,version){
 if(version===3){BNaviDigBig.checkTrack(stage,track,BNaviShimanamiBigRouter,BNaviBridgeReferences);BNaviDigBig.verifyDetour(track,stage,BNaviShimanamiWebRouter);}
 else BNaviShimanamiWebRouter.validateRoad(stage,track);
}
function rainIslandGuideContext(){
 const stops=getRequestPoints(),vehicle=Number(state.activeRoutingVehicle),mode=state.activeRoutingMode;
 if(![0,1,2].includes(vehicle)||vehicle!==Number($('vehicle').value)||!usePublicBrouter()||state.manualDetour)throw Error('島渡りの確定条件を確認できません。再計算してください。');
 const large=state.shimanamiBigMode;
 let sections,stages,guidance=null;
 if(large){
  const meta=state.rainBigSections;if(!meta||meta.gpx!==state.currentGpx||meta.routes!==state.routes||JSON.stringify(meta.stops)!==JSON.stringify(stops))throw Error('大型島渡りの区間情報がありません。通常ルートを再計算してください。');
  sections=meta.sections;stages=sections;
 }else{
  if(!state.shimanamiWebBuilt||JSON.stringify(state.shimanamiPlanPoints)!==JSON.stringify(stops))throw Error('公開BRouterで島渡りを再計算してください。');
  guidance=state.islandLegs;stages=BNaviShimanamiWebRouter.plan(stops,vehicle,BNaviShimanamiGeometry,BNaviBridgeReferences);
  sections=state.routes.map((s,i)=>{if(s.type==='bridge')return s;const g=guidance.find(x=>x.sectionIndex===i);if(!g)throw Error('島内案内区間を確認できません');return {...s,points:g.points,cues:g.turnCues,anchorOnly:s.anchorOnly||g.anchorOnly}});
  const verified=BNaviShimanamiWebRouter.verifyPlan({sections,guidance,bridges:sections.filter(s=>s.type==='bridge').length},stops);if(!verified.ok)throw Error(verified.errors.join('／'));
  sections.forEach((s,i)=>{const stage=stages[i];if(!stage||s.type!==stage.type)throw Error('島渡り区間が不一致です');if(s.type==='bridge'){if(s.bridgeIndex!==stage.bridgeIndex||!s.referenceOnly||s.gpx)throw Error('橋参考線が不正です')}else{BNaviShimanamiWebRouter.validateRoad(stage,{points:s.points});const g=guidance.find(x=>x.sectionIndex===i);if(g.checkpointAfter!==(stage.checkpointEnd?stage.checkpoint:null))throw Error('経由順序が不一致です')}});
 }
 return {kind:'islandGuide',large,stages,stops,version:routePlanVersion,routeRef:state.routes,trackRef:state.gpsPoints,baseline:{sections,mainGpx:state.currentGpx,guidance},profile:{vehicle,mode:1,tuning:null},averageKmh:Math.min(100,Math.max(10,Number($('weather-route-speed')?.value)||35)),originalSettings:{vehicle,mode,tuning:state.activeRouteTuning,custom:state.customRouting,label:$('route-label').textContent}};
}
function rainIslandGuideCurrent(ctx){if(window.BNaviExplore?.isBrowsing())return false;try{const c=rainGuideContext();return c.kind==='islandGuide'&&c.large===ctx.large&&c.version===ctx.version&&c.routeRef===ctx.routeRef&&c.trackRef===ctx.trackRef&&c.baseline.mainGpx===ctx.baseline.mainGpx}catch{return false}}
function rainIslandSearch(ctx,options){
 const dig=ctx.kind==='dig',v=dig?ctx.record.version:ctx.large?3:2;
 const buildCandidate=next=>{
  if(dig){const record=ctx.validateRecord({...ctx.record,sections:next.map(s=>s.type==='bridge'?{...s,gpx:null}:s),preferences:{terrain:'auto'},rainAvoid:true});return {record}}
  if(v===3){const track=BNaviDigBig.merged({sections:next});return {mainGpx:BNaviPublicBrouter.gpxFromTrack(track,'Shimanami rain avoidance'),track}}
  const guidance=ctx.baseline.guidance.map(g=>({...g,points:next[g.sectionIndex].points,turnCues:next[g.sectionIndex].cues||[]}));
  return {guidance,mainGpx:null};
 };
 const validateCandidate=r=>{
  if(dig){ctx.validateRecord(r.record);return true;}
  if(v===2)return BNaviShimanamiWebRouter.verifyPlan({sections:r.sections,guidance:r.guidance,bridges:r.sections.filter(s=>s.type==='bridge').length},ctx.stops).ok;
  return r.sections.every((s,i)=>BNaviShimanamiWebRouter.meters(s.points[0],ctx.stops[i])<=80&&BNaviShimanamiWebRouter.meters(s.points.at(-1),ctx.stops[i+1])<=80&&(i===0||BNaviShimanamiWebRouter.meters(r.sections[i-1].points.at(-1),s.points[0])<=BNaviShimanamiBigRouter.JOIN_GAP_METERS));
 };
 return BNaviRainIsland.searchIsland({...ctx,...options,maxDistanceKm:dig?ctx.record.baselineMeters*BNaviDigLoop.DISTANCE_POLICY.max/1000:Infinity,validateRoad:(stage,track)=>{if(v===3&&!dig){if(BNaviShimanamiWebRouter.meters(track.points[0],stage.from)>80||BNaviShimanamiWebRouter.meters(track.points.at(-1),stage.to)>80)throw Error('大型道路の接続不正');BNaviDigBig.verifyDetour(track,stage,BNaviShimanamiWebRouter)}else rainIslandRoad(stage,track,v)},buildCandidate,validateCandidate});
}
function rainIslandDisplay(ctx,route,restore=false){
 ++routePlanVersion;routeComparisonActiveId=null;routeComparisonVersion++;routeComparisonPathCache=null;if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null}
 const settings=restore?ctx.originalSettings:{vehicle:ctx.profile.vehicle,mode:1,tuning:null,custom:false};
 state.activeRoutingVehicle=settings.vehicle;state.activeRoutingMode=settings.mode;state.activeRouteTuning=settings.tuning;state.customRouting=settings.custom;
 if(ctx.large){const track=BNaviDigBig.merged({sections:route.sections}),gpx=route.mainGpx||BNaviPublicBrouter.gpxFromTrack(track,'Shimanami rain avoidance');routeView('normal',[{type:'road',points:track.points,gpx,label:'しまなみ島渡り',color:'#348b66',width:5}],gpx,'しまなみ島渡りの経路を更新しました。',{keepView:true,skipOfflineSave:true});state.shimanamiBigMode=true;state.rainBigSections={sections:route.sections,stops:ctx.stops,gpx,routes:state.routes};}
 else{routeView('shimanami',route.sections,null,'島内道路を更新しました。橋参考線は変更していません。',{keepView:true,skipOfflineSave:true});state.shimanamiWebBuilt=true;state.shimanamiPlanPoints=ctx.stops;state.islandLegs=route.guidance;loadIslandGuidance(0);}
 $('route-label').textContent=restore?ctx.originalSettings.label:'しまなみ雨雲回避';refreshMap();syncNavigationButtons();
}
// Phase 15.6.6: session-only forward rain detour, never rewrite an adopted DIG record.
const rainLiveKeys=['routes','gpsPoints','turnCues','cumKm','currentGpx','activeRoutingMode','activeRouteTuning','customRouting','islandLegs','digProgressIndex','digTargetIndices','saidCues','islandIndex','awaitingBridge'];
function rainLiveReady(){
 return state.navActive&&!state.navPaused&&!state.finishing&&!state.rerouting&&!state.awaitingBridge&&!state.digDemo&&!state.demoTimer&&!freeRideInProgress()&&!window.BNaviExplore?.isBrowsing()&&!window.BNaviJourneyMode?.isBusy?.()&&!window.BNaviRideMode?.isRadarVisible?.()&&usePublicBrouter()&&!!state.location&&Number.isFinite(state.gpsAccuracy)&&state.gpsAccuracy<=35&&Date.now()-(state.lastGpsFixAt||0)<=10000&&!(Number.isFinite(state.lastGpsSpeed)&&state.lastGpsSpeed>0.8)&&!state.motionGate?.isMoving(performance.now());
}
function rainLiveContext(){
 if(!rainLiveReady())throw Error('安全な場所に停車し、GPS精度35m以内の現在地を取得してください。橋区間・案内処理中は操作できません。');
 if(state.rainLive)throw Error('一時雨雲回避中です。元の道路へ合流して案内を続けてください。再検索は次の案内から利用できます。');
 if(!['normal','shimanami'].includes(state.routeType)||state.manualDetour||state.biwakoBridgeActive)throw Error('専用接続・別の迂回中・読込GPXでは雨雲回避できません。');
 const dig=!!window.BNaviJourneyMode?.isDig(),info=dig?window.BNaviJourneyMode.rainLiveDigInfo():null;
 const vehicle=Number(state.activeRoutingVehicle),points=state.gpsPoints,cues=state.turnCues,cum=state.cumKm,origin=state.location.slice(),remainingTargets=state.activeTargets.slice(state.targetIndex).map(p=>p.slice());
 if(![0,1,2].includes(vehicle)||!remainingTargets.length||points.length<2||cum.length!==points.length)throw Error('案内経路・残りの経由地を確認できません。');
 const small=state.routeType==='shimanami',large=state.shimanamiBigMode;let from=0,to=points.length-1,stage=null,leg=null,sectionIndex=null;
 if(small){
  leg=state.islandLegs[state.islandIndex];sectionIndex=leg?.sectionIndex;
  if(!leg||!Number.isInteger(sectionIndex)||state.routes[sectionIndex]?.type!=='road'||leg.wide||leg.mainlandCrossing||leg.anchorOnly)throw Error('橋・広域接続道路の雨雲回避は停止しています。');
  const stops=dig?info.record.stops:state.shimanamiPlanPoints;
  if(!stops?.length)throw Error('島渡り区間情報がありません。');
  stage=BNaviShimanamiWebRouter.plan(stops,vehicle,BNaviShimanamiGeometry,BNaviBridgeReferences)[sectionIndex];
  if(!stage||stage.type!=='road'||BNaviRainIsland.fixed(stage)||!Number.isInteger(stage.island)||stage.island<0||stage.island>5)throw Error('島内一般道路の区間を確認できません。');
 }else if(large){
  if(dig){const record=info.record;if(record.version!==3)throw Error('大型島渡りの区間情報が不正です。');const ranges=BNaviDigBig.roadRanges(record);const i=ranges.findIndex(r=>state.digProgressIndex>=r.start&&state.digProgressIndex<=r.end);const range=ranges[i];stage=record.sections[i];if(!range||!stage||range.type!=='road'||range.wide)throw Error('高速・IC・広域区間では雨雲回避できません。');from=range.start;to=range.end;}
  else{const meta=state.rainBigSections;if(!meta||meta.gpx!==state.currentGpx||meta.routes!==state.routes)throw Error('大型島渡りの区間情報がありません。');let off=0;const hits=[];for(const s of meta.sections){const end=off+s.points.length-1;if(s.type==='road'&&!BNaviRainIsland.fixed(s)&&s.points.length>1){try{BNaviRainLive.locate(points,cum,origin,off,end);hits.push({s,from:off,to:end})}catch{}}off=end+1}if(off!==points.length||hits.length!==1)throw Error('大型島内の現在の一般道を特定できません。');stage=hits[0].s;from=hits[0].from;to=hits[0].to;}
  if(BNaviRainIsland.fixed(stage)||!Number.isInteger(stage.island)||stage.island<0||stage.island>5)throw Error('高速・広域区間の回避はできません。');
 }
 if(stage&&(!BNaviShimanamiWebRouter.inArea(origin)||BNaviShimanamiWebRouter.journeyRegion(origin)!==stage.island))throw Error('現在地が島内一般道と一致しません。');
 const next=small&&leg.checkpointAfter!==state.targetIndex+1?null:remainingTargets[0];
 const p=BNaviRainLive.plan({points,cues,cum,origin,from,to,progress:dig?state.digProgressIndex||0:null,target:next});
 const profile=small||large||dig?{vehicle,mode:1,tuning:null}:BNaviRainGuide.neutralProfile(vehicle,state.activeRoutingMode,state.activeRouteTuning);
 const maxDistanceKm=dig?info.record.baselineMeters*BNaviDigLoop.DISTANCE_POLICY.max/1000-(info.record.meters/1000-p.localKm):Infinity;
 if(maxDistanceKm<=0)throw Error('ディグ距離上限内に回避経路を確保できません。');
 const validateTrack=track=>{if(stage){BNaviDigBig.verifyDetour(track,stage,BNaviShimanamiWebRouter)}else if(dig)info.access(track.points,vehicle,true);else BNaviDigAccess.check(track.points,vehicle,BNaviShimanamiWebRouter,BNaviShimanamiBigRouter,{track:true})};
 const validateRemaining=track=>{if(small){if(BNaviShimanamiWebRouter.meters(track.points.at(-1),points.at(-1))>1)throw Error('橋・経由地への元の接続を維持できません。');if(next&&!BNaviRainGuide.orderedStops(track.points,[origin,next]))throw Error('次の経由地を確認できません。');}else{if(!BNaviRainGuide.orderedStops(track.points,[origin,...remainingTargets]))throw Error('残りの経由地順序を確認できません。');if(dig)BNaviDigRide.targetIndices(BNaviDigRide.densify(track).points,[origin,...remainingTargets]);}};
 return {kind:'live',plan:p,profile,averageKmh:Math.min(100,Math.max(10,Number($('weather-route-speed')?.value)||35)),maxDistanceKm,validateTrack,validateRemaining,dig,record:info?.record,small,large,leg,sectionIndex,origin,routeRef:state.routes,trackRef:points,targetRef:state.activeTargets,targetIndex:state.targetIndex,islandIndex:state.islandIndex,version:routePlanVersion};
}
function rainLiveCurrent(ctx){
 if(!ctx||!rainLiveReady()||ctx.version!==routePlanVersion||ctx.routeRef!==state.routes||ctx.trackRef!==state.gpsPoints||ctx.targetRef!==state.activeTargets||ctx.targetIndex!==state.targetIndex||ctx.islandIndex!==state.islandIndex||ctx.dig!==!!window.BNaviJourneyMode?.isDig()||BNaviRideLogic.meters(ctx.origin,state.location)>35)return false;
 if(ctx.dig&&window.BNaviJourneyMode?.rainLiveRecord?.()!==ctx.record)return false;
 if(ctx.active)return state.rainLive?.active===ctx&&(!ctx.small||!state.awaitingBridge);
 return !state.rainLive&&(!ctx.small||state.islandLegs[state.islandIndex]===ctx.leg);
}
function rainLiveRestoreOriginal(){
 const saved=state.rainLive;if(!saved)return false;
 state.rainLive=null;Object.assign(state,saved.snapshot);$('save-gpx').disabled=!state.currentGpx;if(!state.navActive&&state.routeType==='shimanami'){state.islandIndex=0;state.awaitingBridge=false;loadIslandGuidance(0)}state.arrivalPolicy?.reset();state.offRoutePolicy?.reset();window.BNaviWeatherAlert?.suspend();refreshMap();return true;
}
function rainLiveApply(ctx,route){
 if(!rainLiveCurrent(ctx))throw Error('GPS位置または案内状態が変わりました。再検索してください。');
 ctx.validateTrack(route.connector);ctx.validateRemaining(route.remaining);
 const track=ctx.dig?BNaviDigRide.densify(route.remaining):route.remaining;
 const targets=state.activeTargets.slice(state.targetIndex);
 const indices=ctx.dig&&!ctx.small?BNaviDigRide.targetIndices(track.points,[ctx.origin,...targets]):null;
 const snapshot=Object.fromEntries(rainLiveKeys.map(k=>[k,state[k]]));
 const cum=BNaviRainLive.cumulative(track.points),gpx=ctx.small?null:BNaviPublicBrouter.gpxFromTrack(track,'Rain avoidance (temporary)');
 state.rainLive={snapshot,original:ctx,active:null};
 state.gpsPoints=track.points;state.turnCues=track.cues;state.cumKm=cum;state.digProgressIndex=0;state.saidCues=new Set();
 if(ctx.small){state.islandLegs=state.islandLegs.map((l,i)=>i===ctx.islandIndex?{...l,points:track.points,turnCues:track.cues}:l);state.routes=state.routes.map((s,i)=>i===ctx.sectionIndex?{...s,points:track.points,gpx:null,label:'島内一時雨雲回避'}:s)}
 else{state.currentGpx=gpx;state.routes=[{type:'road',points:ctx.trackRef,color:'#a0a0a0',width:3,label:'元の経路'},{type:'road',points:track.points,color:'#348b66',width:5,label:'一時雨雲回避・残り経路'}];if(indices)state.digTargetIndices=[...Array(ctx.targetIndex).fill(0),...indices]}
 if(!ctx.dig&&!ctx.large&&!ctx.small){state.activeRoutingMode=ctx.profile.mode;state.activeRouteTuning=ctx.profile.tuning;state.customRouting=!!ctx.profile.tuning}
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null}
 $('save-gpx').disabled=true;
 const active={...ctx,active:true,routeRef:state.routes,trackRef:state.gpsPoints};state.rainLive.active=active;
 state.arrivalPolicy?.reset();state.offRoutePolicy?.reset();window.BNaviWeatherAlert?.suspend();$('nav-status').textContent='雨雲回避を採用しました。元の道路に合流して案内を継続します。';refreshMap();syncNavigationHud();return active;
}
function rainLiveRestore(ctx){
 if(!state.rainLive||state.rainLive.original!==ctx||!rainLiveCurrent(state.rainLive.active))throw Error('停車位置または案内区間が変わったため、ここから元の道路へは戻せません。案内中の合流経路を継続してください。');
 rainLiveRestoreOriginal();$('nav-status').textContent='元の経路に戻しました。';syncNavigationHud();
}
function rainGuideContext(){
 if(window.BNaviJourneyMode?.isDig())throw Error('ディグの雨雲回避は15.6.4で対応します。');
 if(state.navActive||state.navPaused||state.finishing||state.rerouting||state.digDemo||state.demoTimer||freeRideInProgress())throw Error('走行途中の雨雲回避は15.6.6で対応します。今回は出発前に検索してください。');
 if($('calculate').disabled||restoringOffline||window.BNaviJourneyMode?.isBusy?.())throw Error('経路処理が終わってから操作してください。');
 if(state.routeType==='shimanami'||state.shimanamiBigMode)return rainIslandGuideContext();
 if(state.routeType==='kanmon50'||state.biwakoBridgeActive||biwakoBridgeSelected)throw Error('橋渡り・専用接続を含む経路はこの工程の対象外です。元の経路を保持します。');
 if(!usePublicBrouter())throw Error('雨雲回避は公開BRouterの通常道路検索に対応しています。');
 if(state.routeType!=='normal'||state.routes.length!==1||state.routes[0].type!=='road'||state.gpsPoints.length<2||!state.currentGpx||state.manualDetour)throw Error('先に通常道路のルートを確定してください。');
 const vehicle=Number(state.activeRoutingVehicle),mode=state.activeRoutingMode;
 if(![0,1,2].includes(vehicle)||vehicle!==Number($('vehicle').value))throw Error('確定経路の排気量を確認できません。');
 const stops=getRequestPoints();if(needsDedicatedApi(stops))throw Error('専用接続が必要な経路はこの工程の対象外です。');
 if(!BNaviRainGuide.orderedStops(state.gpsPoints,stops))throw Error('確定経路と指定地点が一致しません。通常ルートを再計算してください。');
 const baseline={sections:[{...state.routes[0],points:state.gpsPoints,gpx:state.currentGpx}],mainGpx:state.currentGpx};
 return {version:routePlanVersion,routeRef:state.routes,trackRef:state.gpsPoints,stops,baseline,profile:BNaviRainGuide.neutralProfile(vehicle,mode,state.activeRouteTuning),averageKmh:Math.min(100,Math.max(10,Number($('weather-route-speed')?.value)||35)),originalSettings:{vehicle,mode,tuning:state.activeRouteTuning,custom:state.customRouting,comparisonId:routeComparisonActiveId,label:$('route-label').textContent}};
}
function rainGuideCurrent(ctx){
 if(!ctx||ctx.version!==routePlanVersion||ctx.routeRef!==state.routes||ctx.trackRef!==state.gpsPoints||ctx.baseline.mainGpx!==state.currentGpx||state.routeType!=='normal'||state.navActive||state.navPaused||state.finishing||state.rerouting||state.digDemo||state.demoTimer||freeRideInProgress()||window.BNaviExplore?.isBrowsing()||window.BNaviJourneyMode?.isDig()||$('calculate').disabled||restoringOffline||!usePublicBrouter()||Number($('vehicle').value)!==ctx.profile.vehicle)return false;
 try{return JSON.stringify(getRequestPoints())===JSON.stringify(ctx.stops)}catch{return false}
}
function rainGuideDisplay(route,settings,message){
 ++routePlanVersion;
 if(offlineSaveTimer!==null){clearTimeout(offlineSaveTimer);offlineSaveTimer=null}
 state.activeRoutingVehicle=settings.vehicle;state.activeRoutingMode=settings.mode;state.activeRouteTuning=settings.tuning;state.customRouting=settings.custom;
 routeComparisonActiveId=settings.comparisonId??null;routeComparisonVersion++;routeComparisonPathCache=null;
 routeView('normal',route.sections,route.mainGpx,message,{keepView:true,skipOfflineSave:true});
 $('route-label').textContent=settings.label;renderRouteComparison();
}
function bindRainGuide(){
 window.BNaviRainGuideSession=window.BNaviRainGuide?.bind({
  getContext:()=>state.navActive?rainLiveContext():window.BNaviJourneyMode?.isDig()?window.BNaviJourneyMode.rainDigContext():rainGuideContext(),isCurrent:ctx=>ctx?.kind==='live'?rainLiveCurrent(ctx):ctx?.kind==='dig'?window.BNaviJourneyMode?.rainDigCurrent(ctx):ctx?.kind==='islandGuide'?rainIslandGuideCurrent(ctx):rainGuideCurrent(ctx),search:(ctx,options)=>ctx.kind==='live'?BNaviRainLive.searchLive({...ctx,...options}):ctx.kind==='islandGuide'||ctx.kind==='dig'&&ctx.record.version>1?rainIslandSearch(ctx,options):ctx.kind==='dig'?BNaviRainDig.searchDig({...ctx,...options}):BNaviRainGuide.searchGuide({...ctx,...options}),client:BNaviWeather.createClient((...args)=>fetch(...args)),
  routeQuery:(points,profile,options)=>BNaviPublicBrouter.query(points,profile.vehicle,profile.mode,fetch,null,profile.tuning,options),
  apply:(ctx,route)=>{if(ctx.kind==='live')return rainLiveApply(ctx,route);if(ctx.kind==='dig')return window.BNaviJourneyMode.rainDigApply(ctx,route);if(ctx.kind==='islandGuide'){if(!rainIslandGuideCurrent(ctx))throw Error('島渡り経路が変更されました');rainIslandDisplay(ctx,route);return rainGuideContext()}if(!rainGuideCurrent(ctx)||!BNaviRainGuide.orderedStops(route.sections[0].points,ctx.stops))throw Error('経路が変更されました。再検索してください。');rainGuideDisplay(route,{...ctx.profile,custom:!!ctx.profile.tuning,label:'雨雲回避'},'雨雲回避ルートを採用しました。走行条件・経由地を維持し、追加の好みは適用していません。予報は概算です。');return rainGuideContext()},
  restore:ctx=>ctx.kind==='live'?rainLiveRestore(ctx):ctx.kind==='dig'?window.BNaviJourneyMode.rainDigRestore(ctx):ctx.kind==='islandGuide'?rainIslandDisplay(ctx,ctx.baseline,true):rainGuideDisplay(ctx.baseline,ctx.originalSettings,'元の通常ルートに戻しました。'),
  confirmSearch:ctx=>ctx.kind!=='live'||window.confirm('安全な場所に停車していますか？ 現在地から前方の雨雲回避候補を検索します。'),
  confirmApply:ctx=>ctx.kind!=='live'||window.confirm('停車したままですか？ 一時回避経路を採用して案内を継続します。'),
  confirmRestore:ctx=>ctx.kind!=='live'||window.confirm('停車したまま元の経路に戻しますか？'),
  redraw:refreshMap
 });
}
if(bnaviWeatherShellReady)bindRainGuide();
$('ferry-restore-guide').addEventListener('click',restoreFerryGuide);
updateModes();loadTuning();restore();bindTuning();bindCustomRouteUI();bindRoutePreferenceHelp();bindRoutePreferenceToggle();bindBiwakoDecisionDialog();bindShimanamiBigDialog();bindPresetUI();bindMyRouteUI();renderVia();updatePointSummaries();syncNavigationButtons();refreshMap();fitMarkers();refreshServer();setPick('start');restoreOfflineRoute();
