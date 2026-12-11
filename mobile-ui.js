/* Browser-local favorites + mobile controls. Does not alter routing profiles. */
'use strict';
(()=>{
 const $=id=>document.getElementById(id), isMobile=()=>matchMedia('(max-width:800px)').matches;
 let picked=null, searchBusy=false, lastSearch=0;
 const sheet=$('sidebar'), placeDialog=$('place-dialog');
 let currentPlaceTab='search';
 function syncToolbar(){
   const placesOpen=placeDialog.open, routeOpen=!placesOpen&&sheet.classList.contains('sheet-open');
   const buttons={
     'mobile-route':routeOpen,
     'mobile-search':placesOpen&&currentPlaceTab==='search',
     'mobile-faves':placesOpen&&currentPlaceTab==='favorites',
     'mobile-map':!placesOpen&&!routeOpen
   };
   for(const [id,active] of Object.entries(buttons)){
     const button=$(id);button.classList.toggle('tool-active',active);
     if(id!=='mobile-map')button.setAttribute('aria-expanded',String(active));
   }
 }
 function closePlaces(){if(placeDialog.open)placeDialog.close();syncToolbar();}
 window.BNaviCloseRouteSheet=()=>toggleSheet(false);
 // On free-ride completion, expose the existing GPX save/share actions at the
 // bottom of the sheet. A failed/no-fix ride does not create a fake GPX.
 window.BNaviShowRecordedTrackActions=()=>{
   const track=$('track-panel');if(!track||track.dataset.state!=='ready')return;
   toggleSheet(true);
   requestAnimationFrame(()=>{sheet.scrollTop=sheet.scrollHeight;});
 };
 function toggleSheet(open){
   if(open&&window.BNaviExplore?.isBrowsing())return;
   if(open)closePlaces();
   sheet.classList.toggle('sheet-open',open);
   syncToolbar();
   setTimeout(()=>{if(typeof map!=='undefined'&&map.resize)map.resize();},230);
 }
 $('mobile-route').onclick=()=>toggleSheet(!sheet.classList.contains('sheet-open')||placeDialog.open);
 $('mobile-map').onclick=()=>{closePlaces();toggleSheet(false)};
 $('sheet-handle').onclick=()=>toggleSheet(!sheet.classList.contains('sheet-open'));
 $('mobile-search').onclick=()=>showPlaces('search');$('mobile-faves').onclick=()=>showPlaces('favorites');$('open-search').onclick=()=>showPlaces('search');$('open-favorites').onclick=()=>showPlaces('favorites');
 $('go-location').onclick=()=>{startGps();toggleSheet(false)};
 // Endpoint reversal belongs exclusively to the app.js handler.
 // Registering a second onclick here swaps the two fields back.
 $('place-dialog-close').onclick=closePlaces;$('place-action-close').onclick=()=>$('place-action-dialog').close();
 placeDialog.addEventListener('close',syncToolbar);
 function safeShowModal(dialog){if(!dialog)return;try{if(dialog.open)dialog.close();dialog.showModal()}catch{dialog.setAttribute('open','open')}}
 function showPlaces(tab){
   if(window.BNaviExplore?.isBrowsing())return;
   // Mobile search is non-modal so the same bottom tab remains tappable.
   // Keep the dialog DOM alive while hidden: queries and results are preserved.
   if(isMobile()&&placeDialog.open&&currentPlaceTab===tab){closePlaces();return;}
   if(isMobile()){
     toggleSheet(false);
     if(!placeDialog.open){try{placeDialog.show()}catch{placeDialog.setAttribute('open','open')}}
   }else if(!placeDialog.open||!placeDialog.matches(':modal'))safeShowModal(placeDialog);
   switchTab(tab);
   if(tab==='search')setTimeout(()=>{if(placeDialog.open&&currentPlaceTab==='search')$('place-query').focus()},100);
 }
 function switchTab(tab){
   currentPlaceTab=tab;
   const fav=tab==='favorites';$('search-panel').hidden=fav;$('favorites-panel').hidden=!fav;
   $('tab-search').classList.toggle('selected',!fav);$('tab-favorites').classList.toggle('selected',fav);
   if(fav)renderFavorites();
   syncToolbar();
 }
 syncToolbar();
 $('tab-search').onclick=()=>switchTab('search');$('tab-favorites').onclick=()=>switchTab('favorites');
 function favorites(){try{const x=JSON.parse(localStorage.getItem('bnavi.favorites.v1')||'[]');return Array.isArray(x)?x.filter(f=>f&&typeof f.name==='string'&&typeof f.coord==='string').slice(0,300):[]}catch{return []}}
 function saveFavorites(data){try{localStorage.setItem('bnavi.favorites.v1',JSON.stringify(data));return true}catch{alert('端末への保存に失敗したよ。空き容量やブラウザの設定を確認してね。');return false}}
 function selectPlace(name,coord,meta={}){
  if(window.BNaviExplore?.isBrowsing())return;
  // Hand-picked map coordinates are intentional; only provider search hits
  // receive automatic source-quality classification.
  const hasSearchSource=Boolean(meta.source||meta.locationClass||meta.precision||meta.osmKey||meta.positionQuality);
  const quality=meta.positionQuality||(hasSearchSource?positionCore?.assess(meta,name):null);
  const cautionText=meta.caution||meta.searchPositionNote||(quality?quality.label+'・'+quality.note:'');
  const approximate=quality?quality.level!=='facility':
   (meta.precision==='area'||meta.locationClass==='address'||meta.locationClass==='uncertain');
  picked={name,coord,source:meta.source||'',licenses:Array.isArray(meta.licenses)?meta.licenses:[],
   attributions:Array.isArray(meta.attributions)?meta.attributions:[],arrivalPointType:meta.arrivalPointType||'',caution:cautionText,approximate};
  $('selected-place-name').textContent=name;
  const sourceNote=meta.source==='道の途中。'?' ・「道の途中。」登録地点（施設代表位置の場合あり）':'';
  const caution=cautionText?' ・ '+cautionText:(meta.arrivalPointType?' ・ '+meta.arrivalPointType:'');
  $('selected-place-coord').textContent=coord+sourceNote+caution;
  // Google Maps URLs: open Street View near the chosen coordinate, if available.
  // The panorama may be on a nearby road; don't modify the B_Navi route or point.
  const streetView=$('street-view-open');
  const ll=coord.split(',').map(Number);
  if(ll.length===2&&Number.isFinite(ll[0])&&Number.isFinite(ll[1])&&Math.abs(ll[0])<=90&&Math.abs(ll[1])<=180){
    const url=new URL('https://www.google.com/maps/@');
    url.searchParams.set('api','1');url.searchParams.set('map_action','pano');
    url.searchParams.set('viewpoint',ll[0].toFixed(6)+','+ll[1].toFixed(6));
    streetView.href=url.href;streetView.hidden=false;
  }else{streetView.removeAttribute('href');streetView.hidden=true;}
  if($('place-dialog').open)$('place-dialog').close();safeShowModal($('place-action-dialog'));
 }
 // Share a single point-action menu between place search, favorites and map long-press.
 window.BNaviSelectMapPoint=(point)=>{
   if(!point||!Number.isFinite(point.lat)||!Number.isFinite(point.lon))return;
   const coord=point.lat.toFixed(6)+','+point.lon.toFixed(6);
   selectPlace('地図で選択した地点',coord);
 };
 function renderFavorites(){const el=$('favorite-list');el.replaceChildren();const list=favorites();if(!list.length){el.textContent='まだお気に入りはないよ。検索結果や地点を選んで登録してね。';return}list.forEach((f,i)=>{const row=document.createElement('div');row.className='place-result';const b=document.createElement('button');b.className='place-main';b.textContent='☆ '+f.name;const small=document.createElement('small');small.textContent=f.coord;b.append(small);b.onclick=()=>selectPlace(f.name,f.coord,f);const del=document.createElement('button');del.className='remove-favorite';del.textContent='削除';del.setAttribute('aria-label',f.name+'を削除');del.onclick=()=>{if(confirm('「'+f.name+'」をお気に入りから削除する？')){const a=favorites();a.splice(i,1);if(saveFavorites(a))renderFavorites()}};row.append(b,del);el.append(row)})}
 document.querySelectorAll('[data-apply]').forEach(btn=>btn.onclick=()=>applySelected(btn.dataset.apply));
 $('favorite-save').onclick=()=>{if(!picked)return;const name=prompt('お気に入りの名前',picked.name);if(name===null)return;const clean=name.trim().slice(0,90);if(!clean){alert('名前を入力してね');return}const a=favorites();if(a.length>=300){alert('お気に入りは300件までだよ');return}a.push({name:clean,coord:picked.coord,source:picked.source,licenses:picked.licenses,attributions:picked.attributions,arrivalPointType:picked.arrivalPointType,caution:picked.caution});if(saveFavorites(a)){$('place-action-dialog').close();setMessage('☆ '+clean+' をお気に入りに保存したよ')}};
 // One deliberate search action; do not show facilities from unrelated cities.
 const addressCore=window.BNaviAddressSearch;
 const searchCore=window.BNaviPlaceSearchCore;
 const positionCore=window.BNaviPositionQuality;
 const mergeCore=window.BNaviPoiSearchMerge;
 const openPoiCore=window.BNaviOpenPoiSearch;
 const registeredCore=window.BNaviMichinoSpotSearch;
 const officeCore=window.BNaviVerifiedOffices;
 let registeredIndexPromise=null;
 function registeredIndex(){
   if(!registeredIndexPromise){
     registeredIndexPromise=fetch('./data/michinotochu_spots.json',{cache:'force-cache'})
       .then(async r=>{if(!r.ok)throw Error('登録地点データ HTTP '+r.status);
         const data=await r.json();
         if(!Array.isArray(data.spots)||data.spots.length<1000||data.meta?.source!=='道の途中。'||!/^\d+\.\d+\.\d+$/.test(data.meta.dbVersion||''))throw Error('登録地点データの形式が不正です');
         return data;})
       .catch(err=>{registeredIndexPromise=null;throw err});
   }
   return registeredIndexPromise;
 }
 async function searchRegistered(q){
   if(!registeredCore||!q.trim())return [];
   const data=await registeredIndex();
   return registeredCore.rank(data,q,{group:$('registered-category').value,limit:24});
 }
 let officeIndexPromise=null;
 function officeIndex(){
   if(!officeIndexPromise)officeIndexPromise=fetch('./data/verified-offices.json',{cache:'force-cache'})
     .then(async response=>{if(!response.ok)throw Error('事業所リスト HTTP '+response.status);
       const data=await response.json();
       if(data.version!==1||!Array.isArray(data.offices))throw Error('事業所リストの形式が違います');
       return data.offices;})
     .catch(error=>{officeIndexPromise=null;throw error});
   return officeIndexPromise;
 }
 async function searchVerifiedOffices(query){
   if(!officeCore)return [];
   return officeCore.rank(await officeIndex(),query);
 }
 // Compare independent providers. Close positions mean corroboration, NOT a
 // survey-grade site entrance or evidence that the road is accessible.
 const metresBetween=(a,b)=>{
  const rad=Math.PI/180,la=a.lat*rad,lb=b.lat*rad;
  const dLat=(b.lat-a.lat)*rad,dLon=(b.lon-a.lon)*rad;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(Math.sin(dLat/2)**2+Math.cos(la)*Math.cos(lb)*Math.sin(dLon/2)**2)));
 };
 function officeLocationCandidates(office,rows){
  const clusters=[];
  for(const row of rows){
   if(!Number.isFinite(row.lat)||!Number.isFinite(row.lon))continue;
   const existing=clusters.find(c=>metresBetween(c.primary,row)<=200);
   if(existing){
    existing.sources.add(row.source);
    if(row.namedFacility&&!existing.primary.namedFacility)existing.primary=row;
   }else clusters.push({primary:row,sources:new Set([row.source])});
  }
  // Exact facility-name matches first, then cross-provider proximity. A postal
  // or area centroid is never elevated to a confirmed building/entrance.
  clusters.sort((a,b)=>(b.primary.namedFacility?1:0)-(a.primary.namedFacility?1:0)||
   b.sources.size-a.sources.size);
  return clusters.slice(0,3).map(c=>({...c.primary,sourceEvidence:[...c.sources]}));
 }
 // Warn only for uncertain provider positions. Never pretend a centroid is an entrance.
 function showGooglePositionGuidance(parent,{level='yellow',query='',message=''}={}){
   const guide=document.createElement('div');
   guide.className='position-google-guidance '+(level==='red'?'position-google-danger':'position-google-caution');
   const heading=document.createElement('strong');
   heading.textContent=level==='red'?'⚠ 位置を特定できていません':'⚠ 目的地の位置確認をおすすめします';
   const desc=document.createElement('p');
   desc.textContent=message||(level==='red'
    ?'検索元によって場所が食い違うか、施設自体の位置が見つかっていません。誤った地点へ案内するおそれがあります。'
    :'住所や地域の代表地点かもしれません。実際の施設・入口の場所を確認してね。');
   const actions=document.createElement('div');actions.className='position-google-actions';
   const open=document.createElement('a');
   open.className='external-place-search';
   open.textContent='Googleマップで場所を確認 ↗';
   open.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query||$('place-query').value.trim()||'日本');
   open.target='_blank';open.rel='noopener noreferrer';
   const importButton=document.createElement('button');
   importButton.type='button';importButton.className='secondary';
   importButton.textContent='共有リンクをB_Naviに取り込む';
   importButton.addEventListener('click',()=>{
    if($('google-link-panel').hidden){
     $('google-link-panel').hidden=false;
     $('google-link-toggle').setAttribute('aria-expanded','true');
    }
    $('google-link-panel')?.scrollIntoView?.({behavior:'smooth',block:'nearest'});
    $('google-link-text').focus();
   });
   actions.append(open,importButton);guide.append(heading,desc,actions);
   parent.append(guide);
 }
 async function locateOffice(office,button){
  if(button.disabled)return;
  button.disabled=true;
  const original=button.textContent;button.textContent='位置情報を照合中…';
  const parent=button.closest('.verified-office-entry');
  try{
   if(navigator.onLine===false)throw Error('複数の位置情報を照合するには通信が必要だよ');
   const results=await Promise.allSettled([
    (async()=>{
     const r=await fetch(addressCore.makeGSIUrl(office.address),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error('地理院住所検索 HTTP '+r.status);
     return addressCore.rank(addressCore.fromGSI(await r.json()),office.address).slice(0,5);
    })(),
    (async()=>{
     const q='https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=jp&accept-language=ja&limit=8&addressdetails=1&q='+encodeURIComponent(office.address);
     const r=await fetch(q,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error('OSM住所検索 HTTP '+r.status);
     return addressCore.rank(addressCore.fromNominatim(await r.json()),office.address).slice(0,5);
    })(),
    (async()=>{
     // A facility-name match can beat a loose parcel/area address match, but
     // Photon may not index the facility. Do not infer a match from proximity.
     const u=new URL('https://photon.komoot.io/api/');
     u.searchParams.set('q',office.name);u.searchParams.set('limit','8');u.searchParams.set('lang','ja');
     const r=await fetch(u,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error('施設名検索 HTTP '+r.status);
     const matches=searchCore.fromPhoton(await r.json());
     const expected=searchCore.clean(office.name);
     const branch=searchCore.clean(office.branch||'');
     return matches.filter(x=>{
      const n=searchCore.clean(x.name);
      return n.length>=3&&(n===expected||n.includes(expected)||expected.includes(n)&&n.length>=Math.max(4,expected.length*.7))&&
       (!branch||expected.includes(branch));
     }).map(x=>({...x,source:'Photon施設名検索',namedFacility:true})).slice(0,5);
    })(),
    (async()=>{
     const rows=await searchOpenPoi(office.name,'search');
     const expected=searchCore.clean(office.name),branch=searchCore.clean(office.branch||'');
     return rows.filter(x=>{
      const name=searchCore.clean(x.name);
      return name.length>=3&&(name===expected||name.includes(expected)||expected.includes(name)&&name.length>=Math.max(4,expected.length*.7))&&
       (!branch||name.includes(branch));
     }).map(x=>({...x,source:'OpenPOI施設名検索',namedFacility:true})).slice(0,5);
    })()
   ]);
   const addressRows=results.slice(0,2).flatMap(x=>x.status==='fulfilled'?x.value:[]);
   const namedRows=results.slice(2).flatMap(x=>x.status==='fulfilled'?x.value:[]);
   // A same-named office in another prefecture must not be offered merely
   // because the name matches. Anchor named results to the official-address
   // locality when available; otherwise demand the municipality in its address.
   const prefecture=(office.address.match(/^(?:北海道|東京都|大阪府|京都府|.{2,4}県)/)||[])[0]||'';
   const municipalPart=office.address.slice(prefecture.length).split('郡').at(-1);
   const municipality=(municipalPart.match(/^.{1,12}?[市町村区]/)||[])[0]||'';
   const relevantNames=namedRows.filter(row=>{
    const details=String(row.address||'');
    // A bad area centroid must not veto an otherwise named facility
    // in the official municipality; never equate nearby same-name
    // offices in another region with this branch.
    const localityMatches=Boolean(prefecture&&municipality&&
     details.includes(prefecture)&&details.includes(municipality));
    const nearbyOfficialArea=addressRows.some(addr=>metresBetween(row,addr)<=30000);
    // The provider's named-POI locality should take precedence: a distant
    // address centroid must not exclude the correct factory, but cannot
    // authorize a named POI explicitly in a different municipality.
    if(municipality&&details.includes('県')&&!details.includes(municipality))return false;
    return localityMatches||nearbyOfficialArea;
   });
   const candidates=officeLocationCandidates(office,[...addressRows,...relevantNames])
    .map(x=>positionCore?.mark(x,office.name,[...addressRows,...relevantNames])||x);
   const previous=parent?.nextElementSibling;
   if(previous?.classList.contains('verified-office-geocodes'))previous.remove();
   const panel=document.createElement('div');panel.className='verified-office-geocodes';
   if(!candidates.length){
    const msg=document.createElement('p');msg.className='search-no-match';msg.textContent='住所と施設名の位置候補を確認できませんでした。地図上で目的地を指定してね。';panel.append(msg);
    showGooglePositionGuidance(panel,{level:'red',query:office.name+' '+office.address});
   }else{
    const title=document.createElement('p');title.className='search-summary';title.textContent=office.name+'：位置候補 '+candidates.length+'件';panel.append(title);
    if(!candidates.some(row=>row.positionQuality?.level==='facility')){
     const note=document.createElement('p');note.className='smallprint';
     note.textContent='施設そのものの座標は見つかりませんでした。住所の代表点は目的地に使えないよ。場所が分かる場合は地図上の入口を指定してね。';
     panel.append(note);
    }
    const sources=new Set(candidates.map(x=>x.source));
    const disagreement=candidates.some((a,i)=>candidates.slice(i+1).some(b=>metresBetween(a,b)>300));
    const warn=document.createElement('p');warn.className='smallprint';
    warn.textContent=disagreement?'⚠ 検索元の位置が300m以上食い違っています。施設の位置は未確定。地図で実際の入口を確認してね。':
     sources.size>1?'複数の検索元から位置候補が得られたよ。ただし住所の代表位置の場合もあり、入口は未確認だよ。':
     '検索元の照合材料が少ないよ。施設の正確な位置や入口は確認できていないよ。';
    panel.append(warn);
    const hasFacility=candidates.some(row=>row.positionQuality?.level==='facility');
    if(disagreement||!hasFacility)showGooglePositionGuidance(panel,{
     level:disagreement||!hasFacility?'red':'yellow',query:office.name+' '+office.address,
     message:disagreement?'検索候補が300m以上離れているよ。施設の位置をGoogleマップなどで確認してから共有リンクを取り込んでね。':
      '施設そのものの位置が確認できなかったよ。住所の代表点を目的地として使う前に、Googleマップで正しい施設を選んでね。'
    });
    candidates.forEach((row,i)=>{
     const card=document.createElement('div');card.className='place-result';
     const b=document.createElement('button');b.type='button';b.className='place-main';
     b.textContent=(i+1)+'. '+(row.positionQuality?.label||(row.namedFacility?'施設名の位置候補':'住所の代表位置'));
     const note=document.createElement('small');
     note.textContent=(row.sourceEvidence.length>1?'検索元：'+row.sourceEvidence.join('・'):'検索元：'+row.source)+'／'+row.lat.toFixed(5)+', '+row.lon.toFixed(5)+'（到着位置未確定）';
     b.append(note);
     if(row.positionQuality?.level==='facility'){
      b.onclick=()=>selectPlace(office.name,row.lat.toFixed(6)+','+row.lon.toFixed(6),{...row,caution:'施設名・種別が一致した候補。入口・通行可否は未確認'});
     }else{
      b.type='button';b.disabled=true;b.title='住所の代表位置は目的地に設定できないよ';
     }
     const view=document.createElement('button');view.type='button';view.className='secondary';view.textContent='候補付近を地図中央に表示';
     view.onclick=()=>{
      if(typeof map!=='undefined'&&map.center){map.center(row.lat,row.lon,16);map.schedule?.()}
      if(placeDialog.open)placeDialog.close();
      syncToolbar();
      const hint=document.getElementById('map-gps-message');
      if(hint){const msg='検索候補の座標を地図中央に表示中。入口は未確認だよ。';hint.textContent=msg;hint.hidden=false;setTimeout(()=>{if(hint.textContent===msg)hint.hidden=true},5500)}
     };
     card.append(b,view);panel.append(card);
    });
   }
   parent?.after(panel);
   button.textContent='位置候補を再照合';
  }catch(error){
   button.textContent=original;
   const message=document.createElement('p');message.className='smallprint';message.textContent='位置情報を照合できません：'+String(error.message||error);
   parent?.append(message);
  }finally{button.disabled=false;}
 }
 function renderVerifiedOffices(rows,el){
   if(!rows.length)return 0;
   const header=document.createElement('p');header.className='search-summary';
   header.textContent='公式所在地を確認した事業所 '+rows.length+'件';el.append(header);
   showGooglePositionGuidance(el,{level:'yellow',query:$('place-query').value.trim(),message:'公式住所は分かっても、施設のピンや入口位置はまだ確認できていません。Googleマップで施設を選び、共有リンクを取り込めるよ。'});
   for(const office of rows){
     const box=document.createElement('div');box.className='place-result verified-office-entry';
     const name=document.createElement('strong');name.textContent=office.name;
     const address=document.createElement('small');address.textContent=office.address+'（公式住所・位置は未確定）';
     const button=document.createElement('button');button.type='button';button.textContent='住所から位置を探す';
     button.addEventListener('click',()=>locateOffice(office,button));
     const source=document.createElement('a');source.href=office.sourceUrl;source.target='_blank';
     source.rel='noopener noreferrer';source.textContent='公式所在地の出典';
     box.append(name,address,button,source);el.append(box);
   }
   return rows.length;
 }
 function showGroupedResults(localRows,onlineRows,el,{preview=false,related=false,offices=[]}={}){
   const listed=Array.isArray(localRows)?localRows:[];
   const outsiders=registeredCore?.distinctExternal(listed,onlineRows)||onlineRows||[];
   el.replaceChildren();
   const section=(title,rows,kind)=>{
     if(!rows.length)return;
     const header=document.createElement('p');header.className='search-summary';
     header.textContent=title+rows.length+'件';el.append(header);
     for(const row of rows)showSearchResult(row,el,kind);
   };
   section(preview?'「道の途中。」入力候補 ':'「道の途中。」登録スポット ',listed,'michino');
   renderVerifiedOffices(offices,el);
   // Same-named results can be distinct businesses or geocoder positions.
   // Show the discrepancy explicitly instead of silently snapping one to another.
   const tagged=outsiders.map(row=>{
    const expected=searchCore.parts($('place-query').value.trim()).name||row.name;
    const quality=positionCore?.assess(row,expected,outsiders);
    return {...row,positionQuality:quality,
      searchPositionNote:quality?quality.label+'／'+quality.note:'位置・入口は未確認'};
   });
   section(related?'外部の関連候補 ':preview?'外部の入力候補 ':'外部検索 ',tagged,'place');
   if(!preview&&tagged.length){
    const nonFacility=tagged.filter(row=>row.positionQuality?.level!=='facility');
    const conflicts=tagged.some(row=>row.positionQuality?.conflicting);
    if(conflicts||nonFacility.length){
     showGooglePositionGuidance(el,{
      level:conflicts?'red':'yellow',query:$('place-query').value.trim(),
      message:conflicts?'同じ施設名の候補地点が350m以上離れているよ。正しい施設の場所をGoogleマップで確認してね。':
       '施設そのものの位置が確認できない候補が含まれているよ。住所・地域の代表地点ではないか、Googleマップで確かめてね。'
     });
    }
   }
   return listed.length+outsiders.length+offices.length;
 }
 let suggestionTimer=null,suggestionController=null,suggestionSerial=0;
 let previewLocal=[],previewRemote=[];
  const stationCore=window.BNaviStationSearch;
  let stationIndexPromise=null;
  async function searchStations(q){
    if(!stationCore?.parse(q))return [];
    if(!stationIndexPromise){
      stationIndexPromise=fetch('./data/jr_stations.json',{cache:'force-cache'})
        .then(r=>{if(!r.ok)throw Error('駅データ HTTP '+r.status);return r.json()})
        .catch(err=>{stationIndexPromise=null;throw err});
    }
    return stationCore.rank(await stationIndexPromise,q);
  }
  function showStationResults(rows,el){
    el.replaceChildren();
    const summary=document.createElement('p');summary.className='search-summary';
    summary.textContent='検索結果 '+rows.length+'件';el.append(summary);
    rows.forEach(row=>showSearchResult(row,el,'station'));
  }
 async function searchOpenPoi(q,kind='suggest',signal){
   if(!openPoiCore)throw Error('施設検索プログラムを読み込めません');
   const response=await fetch(openPoiCore.makeURL(q,kind,25),{
     headers:{Accept:'application/json'},signal:signal||AbortSignal.timeout(12000)
   });
   if(!response.ok)throw Error('OpenPOI HTTP '+response.status);
   return openPoiCore.fromResponse(await response.json(),kind);
 }
 function renderOpenPoi(rows,el,live=false){
   el.replaceChildren();
   const summary=document.createElement('p');summary.className='search-summary';
   summary.textContent=(live?'入力候補 ':'検索結果 ')+rows.length+'件';el.append(summary);
   rows.forEach(row=>showSearchResult(row,el));
 }
 function cancelSuggestions(){
   suggestionSerial++;previewLocal=[];previewRemote=[];
   if(suggestionTimer!==null){clearTimeout(suggestionTimer);suggestionTimer=null}
   if(suggestionController){suggestionController.abort();suggestionController=null}
 }
 $('place-query').addEventListener('input',()=>{
   cancelSuggestions();
   const q=$('place-query').value.trim();
   if(q.length<2||searchBusy||!placeDialog.open||currentPlaceTab!=='search'||
      stationCore?.isExplicit(q)||addressCore.looksLikeAddress(q))return;
   const serial=suggestionSerial,group=$('registered-category').value;
   // Local results appear as soon as the installed index is available.
   searchRegistered(q).then(rows=>{
     if(serial!==suggestionSerial||q!==$('place-query').value.trim()||
       group!==$('registered-category').value||searchBusy||!placeDialog.open||currentPlaceTab!=='search')return;
     previewLocal=rows;
     if(rows.length||previewRemote.length)showGroupedResults(rows,previewRemote,$('place-search-results'),{preview:true});
   }).catch(()=>{/* Existing remote search remains available. */});
   if(q.length<3||navigator.onLine===false)return;
   suggestionTimer=setTimeout(async()=>{
     suggestionTimer=null;
     const controller=new AbortController();suggestionController=controller;
     try{
       const rows=await searchOpenPoi(q,'suggest',controller.signal);
       if(serial!==suggestionSerial||q!==$('place-query').value.trim()||
          group!==$('registered-category').value||searchBusy||!placeDialog.open||currentPlaceTab!=='search')return;
       previewRemote=mergeCore.combine(q,[{kind:'suggest',rows}]);
       if(previewRemote.length||previewLocal.length)showGroupedResults(previewLocal,previewRemote,$('place-search-results'),{preview:true});
     }catch(err){/* Autocomplete is optional, even in offline mode. */}
     finally{if(suggestionController===controller)suggestionController=null}
   },550);
 });
 $('registered-category').addEventListener('change',()=>{
   cancelSuggestions();
   const q=$('place-query').value.trim();
   if(!q||searchBusy||!placeDialog.open)return;
   lastSearch=0;runSearch(q);
 });
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function searchNominatim(q){
   const url='https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&limit=20&countrycodes=jp&accept-language=ja&q='+encodeURIComponent(q);
   const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error('Nominatim HTTP '+r.status);
   return searchCore.fromNominatim(await r.json());
 }
 async function searchPhoton(q,category=null){
   const url=new URL('https://photon.komoot.io/api/');
   url.searchParams.set('lang','ja');url.searchParams.set('limit','25');url.searchParams.set('q',q);
   if(category&&!searchCore.parts(q).region.length&&typeof map!=='undefined'&&Number.isFinite(map.lat)&&Number.isFinite(map.lon)){
     url.searchParams.set('lat',String(map.lat));url.searchParams.set('lon',String(map.lon));
   }
   const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error('Photon HTTP '+r.status);
   return searchCore.fromPhoton(await r.json());
 }

 function applySelected(kind){
   if(window.BNaviExplore?.isBrowsing())return;
   if(!picked)return;
   const dig=window.BNaviJourneyMode?.isDig();if(dig&&kind==='goal')return;
   // Address-area centroids are not facility entrances. Explicit approval is
   // required; there is no per-user GPS correction database.
   if(picked.approximate&&(kind==='goal'||kind==='via')){
    const ok=window.confirm('検索サービスが返した位置は「'+(picked.caution||'施設の位置未確定')+'」だよ。\n\n正確な施設所在地や入口とは限りません。地図で位置を確かめてから、この候補を'+(kind==='goal'?'目的地':'経由地')+'に指定する？');
    if(!ok)return;
   }
   if(kind==='via'){if(state.via.length>=50){alert('経由地は50件までだよ');return;}state.via.push(picked.coord);}
   else{$(kind).value=picked.coord}
   rememberPlaceLabel(picked.coord,picked.name);renderVia();refreshMap();fitMarkers();persist();setPick(kind);
   if($('place-action-dialog').open)$('place-action-dialog').close();
   setMessage('「'+picked.name+'」を'+(kind==='start'?(dig?'拠点':'出発地'):kind==='goal'?'目的地':'経由地')+'に設定したよ。');
 }
 function showSearchResult(row,el,kind='place'){
   const card=document.createElement('div');card.className='place-result';
   const button=document.createElement('button');button.type='button';button.className='place-main';
   button.textContent=row.name;
   if(kind==='michino')button.classList.add('registered-place-main');
   if(kind!=='station'){
    const small=document.createElement('small');small.textContent=kind==='address'?'住所の概略位置（入口は未確認） · '+row.source+(row.searchPositionNote?' · '+row.searchPositionNote:''):
     kind==='michino'?'📍 道の途中。 / '+row.group+' / '+(row.address||'所在地の詳細なし')+
        (row.caution?' ⚠ '+row.caution:row.arrivalPointType?' · '+row.arrivalPointType:' · 施設代表位置・入口は現地確認'):
       (row.address||'所在地の詳細なし')+(row.searchPositionNote?' · '+row.searchPositionNote:'');
    button.append(small);
   }
   button.onclick=()=>selectPlace(row.name,row.lat.toFixed(6)+','+row.lon.toFixed(6),
    kind==='address'?{...row,locationClass:'address',positionQuality:positionCore?.assess({...row,precision:'area'},row.name)}:row);
   card.append(button);
   if(kind==='address'){
     const goal=document.createElement('button');goal.type='button';goal.className='address-goal';goal.textContent='目的地にする';
     goal.onclick=()=>selectPlace(row.name,row.lat.toFixed(6)+','+row.lon.toFixed(6),{...row,locationClass:'address',caution:'住所の代表位置。建物・入口の座標ではない可能性があるよ'});
     card.append(goal);
   }
   el.append(card);
 }
 async function searchAddress(q){
   const candidates=[],errors=[];
   try{
     const r=await fetch(addressCore.makeGSIUrl(q),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error('住所検索 HTTP '+r.status);
     candidates.push(...addressCore.fromGSI(await r.json()));
   }catch(err){errors.push('地理院住所検索: '+err.message);}
   let results=addressCore.rank(candidates,q);
   // Some datasets index only the town/chome. Retry the locality when a
   // full building number is unknown; results are always marked approximate.
   const locality=addressCore.core(q);
   if(!results.length&&locality.length>=5&&locality!==addressCore.normalize(q)){
     await sleep(800);
     try{
       const r=await fetch(addressCore.makeGSIUrl(locality),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
       if(!r.ok)throw Error('住所検索 HTTP '+r.status);
       results=addressCore.rank(addressCore.fromGSI(await r.json()),q);
     }catch(err){errors.push('丁目付近の再検索: '+err.message);}
   }
   // A second source is checked even when GSI finds an address; neither
   // service guarantees a parcel, building or routable entrance coordinate.
   try{
     const url='https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=12&countrycodes=jp&accept-language=ja&q='+encodeURIComponent(q);
     const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
     if(!r.ok)throw Error('OSM住所検索 HTTP '+r.status);
     results.push(...addressCore.rank(addressCore.fromNominatim(await r.json()),q));
   }catch(err){errors.push('OSM住所検索: '+err.message);}
   const compared=officeLocationCandidates(null,results);
   const distant=compared.some((x,i)=>compared.slice(i+1).some(y=>metresBetween(x,y)>300));
   const el=$('place-search-results');el.replaceChildren();
   if(compared.length){
     const lead=document.createElement('p');lead.className='search-summary';
     lead.textContent='住所の位置候補 '+compared.length+'件（正確な入口ではないよ）';el.append(lead);
     if(distant){
      const notice=document.createElement('p');notice.className='smallprint';
      notice.textContent='⚠ 住所検索の候補が300m以上離れているよ。地図で所在地を確認してから選んでね。';
      el.append(notice);
     }
     showGooglePositionGuidance(el,{level:distant?'red':'yellow',query:q,
      message:distant?'住所検索の座標が300m以上離れているよ。Googleマップで正しい建物・施設を選んでから共有リンクを取り込んでね。':
       '住所検索の座標は地域や住所の代表点かもしれないよ。目的地の建物・入口をGoogleマップで確認してね。'});
     compared.forEach(x=>showSearchResult({...x,
       positionQuality:positionCore?.assess(x,q,compared),
       searchPositionNote:(x.sourceEvidence.length>1?'複数の検索元の近い候補':'検索元：'+x.source)+(distant?'・他に離れた候補あり':'')+'・入口未確認'
     },el,'address'));
   }else{
     const msg=document.createElement('p');msg.className='search-no-match';msg.textContent='住所が見つかりませんでした。丁目までに短くするか、地図を長押しして指定してね。';el.append(msg);
     if(errors.length){const note=document.createElement('p');note.className='smallprint';note.textContent='検索サービスに接続できない場合もあるよ。';el.append(note);}
     showGooglePositionGuidance(el,{level:'red',query:q,message:'住所検索では位置が見つかりませんでした。Googleマップで施設を確認して、共有リンクを取り込めるよ。'});
   }
   
 }

 async function runSearch(q,forcedAddress=false){
   if(window.BNaviExplore?.isBrowsing())return;
   if(searchBusy||!q)return;
   cancelSuggestions();
   const ext=$('online-map-search');if(ext)ext.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q);
   const el=$('place-search-results');
    const localStationQuery=!forcedAddress&&stationCore?.isExplicit(q);
    if(!localStationQuery&&Date.now()-lastSearch<1600){setMessage('続けて検索するときは少し間隔をあけてね。');return}
   lastSearch=Date.now();searchBusy=true;const addressMode=forcedAddress||addressCore.looksLikeAddress(q);
   el.textContent=addressMode?'住所を検索中…':'施設名と地域を照合して検索中…';
   try{
      if(addressMode){await searchAddress(q);return;}
      // Explicit station queries resolve locally first: no geocoder outage or
      // unrelated nearby railway station can hide an exact JR station match.
      if(localStationQuery){
        try{const matches=await searchStations(q);if(matches.length){showStationResults(matches,el);return;}}
        catch(err){/* Fall back to online geocoders when local data cannot load. */}
      }
     // Offline registered spots are always searched FIRST; no network calls.
     let localRows=[],localLoadError=null,officeRows=[];
     try{officeRows=await searchVerifiedOffices(q)}catch(err){/* Verified branch directory remains optional. */}
     try{localRows=await searchRegistered(q)}catch(err){localLoadError=err}
     if(localRows.length||officeRows.length)showGroupedResults(localRows,[],el,{offices:officeRows});
     if(navigator.onLine===false){
       if(!localRows.length&&!officeRows.length){
         el.replaceChildren();
         const note=document.createElement('p');note.className='search-no-match';
         note.textContent=localLoadError?'登録地点データが読み込めません。Wi-FiでPWAを更新してね。':
           '登録地点に一致するスポットがありません。外部検索は通信が必要だよ。';
         el.append(note);
       }
       return;
     }
     if(!localRows.length&&!officeRows.length)el.textContent='外部の施設データも検索中…';
     // Do not stop when OpenPOI finds one branch: another provider may know HQ.
      const parsed=searchCore.parts(q),cat=searchCore.category(q);
      const tasks=[
        (async()=>({kind:'suggest',rows:await searchOpenPoi(q,'suggest')}))(),
        (async()=>({kind:'search',rows:await searchOpenPoi(parsed.name||q,'search')}))(),
        (async()=>({kind:'geocoder',rows:await searchPhoton(q,cat)}))(),
        (async()=>({kind:'geocoder',rows:await searchNominatim(q)}))()
      ];
      const responses=await Promise.allSettled(tasks),groups=[],candidates=[];
      let providerSuccesses=0;
      for(const response of responses){
        if(response.status!=='fulfilled')continue;
        providerSuccesses++;
        const result=response.value;
        const rows=result.kind==='geocoder'
          ?result.rows.map(row=>({...row,categoryMatch:searchCore.categoryMatches(row,cat)}))
          :result.rows;
        groups.push({kind:result.kind,rows});
        if(result.kind==='geocoder')candidates.push(...rows);
      }
      let results=mergeCore.combine(q,groups);
      if(!results.length&&parsed.region.length&&parsed.name.length>=2){
        // Search without the locality prefix, then strictly filter returned addresses.
        // Avoid another Nominatim request (public rate limits).
        const retry=await Promise.allSettled([
          searchPhoton(parsed.name,cat),
          searchOpenPoi(parsed.name,'suggest')
        ]);
        for(let i=0;i<retry.length;i++){
          if(retry[i].status!=='fulfilled')continue;
          providerSuccesses++;
          const kind=i===0?'geocoder':'suggest';
          const rows=kind==='geocoder'
            ?retry[i].value.map(row=>({...row,categoryMatch:searchCore.categoryMatches(row,cat)}))
            :retry[i].value;
          groups.push({kind,rows});
          if(kind==='geocoder')candidates.push(...rows);
        }
        results=mergeCore.combine(q,groups);
      }
      if(!results.length&&!localStationQuery&&!localRows.length){
        try{const matches=await searchStations(q);if(matches.length){showStationResults(matches,el);return;}}
        catch(err){/* Retain online results if station index fails. */}
      }
      const suggestions=results.length?[]:searchCore.related(candidates,q,results);
      const showed=showGroupedResults(localRows,results.length?results:suggestions,el,{related:!results.length,offices:officeRows});
      if(!showed){
        const p=document.createElement('p');p.className='search-no-match';
        p.textContent=localLoadError&&providerSuccesses===0?
          '登録地点データと外部検索の両方が利用できません。通信とPWA更新を確認してね。':
          providerSuccesses===0?'施設検索サービスに接続できませんでした。登録地点も一致しませんでした。':
          '一致する地点が見つかりませんでした。住所で探すか、地図から選択してね。';
        el.append(p);
        showGooglePositionGuidance(el,{level:'red',query:q,message:'B_Naviの検索では場所を確認できませんでした。Googleマップで施設を選び、共有リンクを取り込んでね。'});
      }else if(results.length||suggestions.length){
        const note=document.createElement('p');note.className='smallprint';
        note.textContent='外部の事業所は所在地を確認して選んでね。';el.append(note);
      }
    }catch(err){
     el.replaceChildren();const p=document.createElement('p');p.textContent='検索処理に失敗しました（'+err.message+'）。';el.append(p);
   }finally{searchBusy=false}
 }
 $('place-search-form').onsubmit=e=>{e.preventDefault();runSearch($('place-query').value.trim())};
 $('search-address-btn').onclick=()=>runSearch($('place-query').value.trim(),true);
 // Share-link import is separate from searching Google. Google short links
 // require redirect expansion, which is often blocked by browser CORS.
 const googlePanel=$('google-link-panel'),googleToggle=$('google-link-toggle');
 const googleText=$('google-link-text'),googleStatus=$('google-link-status');
 const googleOpen=$('google-link-open');
 const linkParser=window.BNaviGoogleMapsLink;
 googleToggle?.addEventListener('click',()=>{
  const opening=googlePanel.hidden;
  googlePanel.hidden=!opening;
  googleToggle.setAttribute('aria-expanded',String(opening));
  if(opening)googleText.focus();
 });
 async function importGoogleLink(){
  const raw=googleText.value.trim();
  if(!raw){googleStatus.textContent='Googleマップの「共有」からコピーしたリンクを貼り付けてね。';googleText.focus();return;}
  if(!linkParser){googleStatus.textContent='リンク解析機能を読み込めなかったよ。B_Naviを更新してね。';return;}
  let result=linkParser.parse(raw);
  if(result.status==='short'){
   googleStatus.textContent='Googleマップの短縮リンクを展開中…';
   // Same relay as map distribution, with a separate, allowlisted endpoint.
   // The endpoint must be deployed to the Cloudflare Worker separately.
   const endpoint='https://bikenavigator-map-relay.yasutaka5262.workers.dev/resolve-google-map';
   let resolved=false,issue='';
   try{
    const url=endpoint+'?url='+encodeURIComponent(result.url);
    const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000),cache:'no-store'});
    if(response.ok){
     const data=await response.json();
     if(typeof data?.expandedUrl==='string'){
      const parsed=linkParser.parse(data.expandedUrl);
      if(parsed.status==='point'){result=parsed;resolved=true;}
      else issue='展開はできたけど、GoogleのURLに施設ピンの座標が含まれていなかったよ。';
     }
    }else if(response.status===404){
     issue='短縮リンク展開機能がサーバーに未設定だよ。';
    }else{
     const data=await response.json().catch(()=>({}));
     issue=typeof data.error==='string'?data.error:'展開サーバー HTTP '+response.status;
    }
   }catch{
    issue='短縮リンク展開サーバーへ接続できなかったよ。';
   }
   if(!resolved){
    googleStatus.textContent=issue+' Googleマップのウェブ版の長いURL、または緯度,経度をコピーして貼り付けてね。';
    googleOpen.href=result.url;
    return;
   }
  }
  if(result.status!=='point'){
   googleStatus.textContent=result.reason||'リンクから地点を取得できなかったよ。';
   if(result.url)googleOpen.href=result.url;
   return;
  }
  const {lat,lon}=result;
  if(lat<20||lat>46||lon<122||lon>154){
   googleStatus.textContent='B_Naviの対象範囲（日本国内）から離れた座標だよ。';
   return;
  }
  if(result.quality==='map-centre'){
   if(!confirm('このGoogleマップURLから取れたのは「画面の中心座標」で、施設のピンの位置とは限らないよ。\n\n中心地点を候補として開く？')){
    googleStatus.textContent='地図中心なので取り込みを中止したよ。施設のピンを選んで共有し直してね。';return;
   }
  }
  const label=result.name||'Googleマップの共有地点';
  googleStatus.textContent='緯度・経度を読み取ったよ。目的地にする前に地点を確認してね。';
  selectPlace(label,lat.toFixed(6)+','+lon.toFixed(6),{
   source:'Googleマップ共有URL',locationClass:'uncertain',
   caution:result.quality==='map-centre'?'Googleマップの表示中心。施設のピン座標ではない可能性あり':
    'Googleマップ共有リンクから読み取った座標。施設入口・通行可否は未確認'
  });
 }
 $('google-link-import')?.addEventListener('click',()=>{
  importGoogleLink().catch(e=>{googleStatus.textContent='取り込み処理に失敗したよ：'+(e.message||e)});
 });
 $('google-link-clipboard')?.addEventListener('click',async()=>{
  try{
   if(!navigator.clipboard?.readText)throw Error('clipboard unsupported');
   const text=await navigator.clipboard.readText();
   if(!text.trim())throw Error('clipboard empty');
   googleText.value=text;
   googleStatus.textContent='コピーしたリンクを貼り付けたよ。「地点を読み込む」を押してね。';
  }catch{
   googleStatus.textContent='自動貼り付けが許可されなかったよ。入力欄を長押しして「貼り付け」を選んでね。';
   googleText.focus();
  }
 });
 googleOpen?.addEventListener('click',()=>{
  const query=$('place-query')?.value.trim();
  if(googleOpen.getAttribute('href')==='https://www.google.com/maps'&&query)
   googleOpen.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query);
 });

 // Long-press map is not needed: use currently entered coordinates to save without reverse geocoding.
 for(const id of ['start','goal']){const target=$(id);const btn=document.createElement('button');btn.type='button';btn.className='mini';btn.textContent='☆';btn.title=id==='start'?'出発地をお気に入り':'目的地をお気に入り';btn.onclick=()=>{try{const c=fmt(parsePoint(target.value));selectPlace(id==='start'?'出発地':'目的地',c)}catch{alert('先に地点を登録してね')}};target.parentElement.append(btn)}
})();
