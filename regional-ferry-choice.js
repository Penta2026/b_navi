/* Phase 5.3 ferry choice: explicit, per-leg, no route adoption until gates audited. */
(function(root){'use strict';
const regions={honshu:'本州',shikoku:'四国',awaji:'淡路島',naoshima:'直島',hokkaido:'北海道',kyushu:'九州',sado:'佐渡島',amami:'奄美大島',okinawa:'沖縄本島'};
const clone=x=>JSON.parse(JSON.stringify(x));
const vehicleNames=['50cc','51〜125cc','126cc以上'];
const N=root.BNaviFerryNationalRegion||(typeof require==='function'?require('./regional-ferry-national-region.js'):null);
const nationalRegion=r=>['hokkaido','kyushu','sado','amami','okinawa'].includes(r);
function classify(points,S){return points.map(p=>S.awaji(p)?'awaji':S.mainland(p)||N?.region(p)||null);}
const kanmon=(a,b)=>a!==b&&[a,b].every(r=>r==='honshu'||r==='kyushu');
// Optional ferries must be geographically plausible for THIS ordered leg.
const km=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,x)))};
function relevant(l,c,ports,vehicle,gateCatalogue){
 const a=ports.port(c.legs[0].from.id)?.gate?.point,b=ports.port(c.legs.at(-1).to.id)?.gate?.point;
 if(!a||!b)return false;
 const x=km(l.from,a),y=km(l.to,b),direct=km(l.from,l.to);
 const individual=Math.min(120,Math.max(40,direct*.55)),total=Math.min(160,Math.max(60,direct*.75));
 if(x>individual||y>individual||x+y>total)return false;
 if(kanmon(l.fromRegion,l.toRegion)){
  // The Honshu port must be local to this leg, not a trip back east.
  const forward=l.fromRegion==='honshu',land=forward?l.from:l.to,access=forward?x:y;
  if(access>80)return false;
  if(gateCatalogue){
   const refs=gateCatalogue.crossing(vehicle===0?'kanmon-walk':'kanmon-road',l.fromRegion,l.toRegion,vehicle);
   const gate=(forward?refs.entry:refs.exit)?.point;
   if(!gate||access+25>=km(land,gate))return false;
  }
 }
 return true;
}
function prepare(spec,cat,bridgeChoice,bridgeData,S,auditedPorts=null,portLocations=null){
 const geo=classify(spec.points,S);
 // Preserve existing local-island and Kanmon logic. Only known region pairs.
 if(geo.some(r=>!r)||!geo.some((r,i)=>i&&r!==geo[i-1]))return null;
 const F=root.BNaviFerryCatalogue||(typeof require==='function'?require('./regional-ferry.js'):null);
 const plan=F.plan(cat,{...spec,regions:geo});
 const legs=plan.legs.filter(l=>l.kind==='crossing').map(l=>{
  const mainland=[l.fromRegion,l.toRegion].every(r=>r==='honshu'||r==='shikoku');
  const normal=mainland?bridgeChoice.chooseLeg({from:l.from,to:l.to,fromRegion:l.fromRegion,toRegion:l.toRegion,vehicle:spec.vehicle,ferryPolicy:'avoid',highwayPolicy:spec.vehicle===2?'ask':'avoid'},bridgeData):null;
  const isKanmon=kanmon(l.fromRegion,l.toRegion);
  const canRoad=isKanmon||!!normal&&['highway','moped-bridge'].includes(normal.kind);
  const candidates=canRoad&&portLocations?l.candidates.filter(c=>relevant(l,c,portLocations,spec.vehicle,bridgeData.catalogue)):l.candidates;
  const name=i=>i===0?(spec.journey==='dig'?'拠点':'出発地'):i===spec.points.length-1?(spec.journey==='dig'?'拠点へ帰着':'ゴール'):'経由地'+i;
  return {...l,candidates,heading:'区間 '+l.index+'：'+name(l.index-1)+'（'+regions[l.fromRegion]+'） → '+name(l.index)+'（'+regions[l.toRegion]+'）',canRoad,roadName:isKanmon?(spec.vehicle===0?'関門トンネル人道（押し歩き）':'関門の既存道路案内'):canRoad?normal.name:null,pendingCandidateIds:auditedPorts?candidates.filter(c=>c.legs.some(x=>!auditedPorts.has(x.from.id)||!auditedPorts.has(x.to.id))).map(c=>c.id):[]};
 });
 if(!legs.some(l=>l.candidates.length))return null;
 return {...plan,legs,vehicleName:vehicleNames[spec.vehicle],canContinueRoad:legs.every(l=>l.canRoad),executable:false,navigable:false};
}
function choose(plan,answers){
 if(!plan||!Array.isArray(answers)||answers.length!==plan.legs.length)throw Error('フェリー選択が不完全です');
 const choices=plan.legs.map((l,i)=>{
  const a=answers[i];
  if(a==='road'&&l.canRoad)return {index:l.index,kind:'road',name:l.roadName};
  const c=l.candidates.find(x=>x.id===a);if(!c)throw Error('利用できる横断方法を選択してください');
  return {index:l.index,kind:'ferry',id:c.id,name:c.legs.map(x=>x.from.name+' → '+x.to.name).join(' ／ '),candidate:clone(c)};
 });
 return {catalogueRevision:plan.catalogueRevision,choices,kind:choices.every(c=>c.kind==='road')?'road':'ferry-pending',executable:false,navigable:false};
}
// Reference prices deliberately kept separate from route/booking evidence.
// Amounts are standard single rider + bike base fares, not a quote.
const rates={
 'akashi-iwaya':{amounts:[1330,1330,null],note:'大人700円＋二輪630円。2025/1改定表。最新額は公式確認。',url:'https://www.jenova-line.co.jp/jikoku.php'},
 'kobe-takamatsu':{amounts:[3490,3490,3990],note:'公表基本運賃の合計例。燃油・深夜・土休日等の加算前。最新額は公式確認。',url:'https://ferry.co.jp/home/kobe-takamatsu/'}
};
function fare(leg,vehicle){const r=rates[leg.routeId],n=r?.amounts[vehicle];return Number.isFinite(n)?{text:n.toLocaleString('ja-JP')+'円（参考基本額）',note:r.note}: {text:'公式料金表で確認',note:'排気量区分・運賃改定・割引・加算を確認してください。'};}
const links={
 'yanai-mitsuhama':[{label:'公式時刻表',url:'https://www.boyoferry.co.jp/c_timetable.html'},{label:'臨時ダイヤ',url:'https://www.boyoferry.co.jp/c_time_extra.html'}],
 'uno-miyanoura':[{label:'運航状況（フェリー）',url:'https://shikokukisen.com/uno-miyanoura-ferry-unko/'}],
 'miyanoura-takamatsu':[{label:'航路・運航状況',url:'https://shikokukisen.com/routes/'}]
};
function describe(l,vehicle){const f=fare(l,vehicle);return {title:l.from.name+' → '+l.to.name,details:[l.operator,l.minutes===null?'航海時間：公式時刻表で確認':'航海時間：約'+l.minutes+'分（待ち時間別）', '料金：'+f.text,f.note,l.vessel?'対応船：'+l.vessel:null,l.notes,'運航・空席：未確認（公式サイトで確認。自動取得なし）'].filter(Boolean),links:[{label:'公式時刻表・料金・乗船条件',url:l.source},...(links[l.routeId]||[])]};}
function bind(doc){
 const dialog=doc.getElementById('ferry-confirm-dialog'),list=doc.getElementById('ferry-confirm-list'),accept=doc.getElementById('ferry-confirm-accept'),normal=doc.getElementById('ferry-confirm-normal'),close=doc.getElementById('ferry-confirm-close');
 if(!dialog||!list||!accept||!normal||!close)throw Error('フェリー選択UIがありません');
 let resolve=null,plan=null,fields=[];
 const finish=value=>{if(!resolve)return;const cb=resolve;resolve=null;plan=null;fields=[];if(dialog.open)dialog.close();cb(value);};
 close.addEventListener('click',()=>finish(null));dialog.addEventListener('close',()=>finish(null));dialog.addEventListener('cancel',e=>{e.preventDefault();finish(null)});
 accept.addEventListener('click',()=>{try{if(fields.some((f,i)=>plan.legs[i].pendingCandidateIds?.includes(f.value)))throw Error('港道路接続未検証');const result=choose(plan,fields.map(f=>f.value));finish(result)}catch(e){doc.getElementById('ferry-confirm-status').textContent=e.message}});
 normal.addEventListener('click',()=>{if(plan?.canContinueRoad)finish(choose(plan,plan.legs.map(()=> 'road')))});
 function el(tag,text,cls){const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}
 return {ask(p){if(dialog.open||resolve)return Promise.resolve(null);plan=p;fields=[];list.replaceChildren();doc.getElementById('ferry-confirm-status').textContent='';normal.hidden=!p.canContinueRoad;doc.getElementById('ferry-confirm-vehicle').textContent=p.vehicleName+' ／ '+(p.journey==='dig'?'ディグ':'案内');
 for(const l of p.legs){
  const section=el('section');section.append(el('h3',l.heading));const select=el('select');select.setAttribute('aria-label',l.heading+'の横断方法');const placeholder=el('option','横断方法を選択');placeholder.value='';select.append(placeholder);
  if(l.canRoad){const o=el('option','この区間はフェリーを使わない：'+l.roadName);o.value='road';select.append(o)}
  for(const c of l.candidates){const pending=l.pendingCandidateIds?.includes(c.id);const o=el('option',c.legs.map(x=>x.from.name).join(' → ')+' → '+c.legs.at(-1).to.name+(pending?'（港接続未検証）':''));o.value=c.id;select.append(o)}
  section.append(select);fields.push(select);const detail=el('div',null,'smallprint');section.append(detail);const draw=()=>{detail.replaceChildren();const c=l.candidates.find(x=>x.id===select.value);if(c){if(l.pendingCandidateIds?.includes(c.id))detail.append(el('p','港道路接続の監査が未完了のため、現在は航路情報のみ。経路計算は行いません。'));for(const leg of c.legs){const d=describe(leg,p.vehicle);detail.append(el('strong',d.title));for(const t of d.details)detail.append(el('p',t));for(const link of d.links){const a=el('a',link.label);a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';detail.append(a,el('p',''));}}if(c.transferCount)detail.append(el('p','乗継待ち時間・接続便は未確認です。'));}else if(select.value==='road')detail.append(el('p',l.roadName+'を既存の計算処理で検索します。'));accept.disabled=fields.length!==p.legs.length||fields.some((f,i)=>!f.value||p.legs[i].pendingCandidateIds?.includes(f.value));};
  select.addEventListener('change',draw);if(l.canRoad)select.value='road';else if(l.candidates.length===1)select.value=l.candidates[0].id;draw();list.append(section);
 }
 accept.disabled=fields.some((f,i)=>!f.value||p.legs[i].pendingCandidateIds?.includes(f.value));return new Promise(r=>{resolve=r;dialog.showModal()});},cancel:()=>finish(null)};
}
let catPromise,nationalPromise,ui;
async function json(netFetch,path){const r=await netFetch('./data/'+path+'.json');if(!r.ok)throw Error('航路資料取得失敗 HTTP '+r.status);return r.json()}
async function request(spec,{isCurrent=()=>true,netFetch=fetch,doc=document}={}){
 if(!root.BNaviFerryCatalogue||!root.BNaviRegionalShikoku||!root.BNaviRegionalPreview?.enabled?.())return {kind:'road'};
 const geo=classify(spec.points,root.BNaviRegionalShikoku);
 const national=geo.some(nationalRegion);
 if(national&&geo.some(r=>!r))throw Error('島の地域判定を確認できません。地点を陸上の道路に設定してください。');
 if(geo.some(r=>!r)||!geo.some((r,i)=>i&&r!==geo[i-1]))return {kind:'road'};
 if(!catPromise)catPromise=json(netFetch,'ferry_catalogue').catch(e=>{catPromise=null;throw e});
 const base=await catPromise;
 if(national&&!nationalPromise)nationalPromise=json(netFetch,'ferry_national_catalogue').catch(e=>{nationalPromise=null;throw e});
 const cat=national?root.BNaviFerryCatalogue.extend(base,await nationalPromise):root.BNaviFerryCatalogue.createCatalogue(base),bridgeData=await root.BNaviRegionalPreview.recordData();
 const api=root.BNaviFerryPortRoad;
 const [ref,audits]=await Promise.all(['ferry_port_road_reference','ferry_port_road_audit'].map(n=>json(netFetch,n)));
 let ports=api.catalogue(ref,cat),records=audits;
 if(national){const [nref,naudit]=await Promise.all(['ferry_national_port_reference','ferry_national_port_audit'].map(n=>json(netFetch,n)));
 ports=api.catalogue({...nref,ports:[...ref.ports,...nref.ports]},cat);records={...naudit,checks:[...audits.checks,...naudit.checks]};}
 const ready=new Set(ports.ports().filter(p=>api.readiness(ports,records,p.id,1).status==='road-handoff-tested').map(p=>p.id));
 if(!isCurrent())return null;
 const p=prepare(spec,cat,root.BNaviRegionalCrossingChoice,bridgeData,root.BNaviRegionalShikoku,ready,ports);
 if(!p){if(national&&!geo.slice(1).every((r,i)=>r===geo[i]||kanmon(geo[i],r)))throw Error('対応するフェリー航路が未登録です。海を道路として検索しません。');return {kind:'road'};}
 if(!ui)ui=bind(doc);
 const result=await ui.ask(p);return isCurrent()?result:null;
}
const api={classify,prepare,choose,describe,bind,request,relevant};root.BNaviFerryChoice=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
