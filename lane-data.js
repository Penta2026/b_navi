/* 16.3: independent, versioned regional lane data retrieval.
 * No default external service, GPS watcher, route modification or inferred regulations. */
(function(root){'use strict';
const L=root.BNaviLaneJunction||(typeof require==='function'?require('./lane-junction-core.js'):null);
const SCHEMA=1,STEP=.05,MAX_TILES=16,MAX_BYTES=4*1024*1024,MAX_CACHE=64;
const ageDays={osm:30,jartic:62},sources=['osm','jartic'];
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=-90&&p[0]<=90&&p[1]>=-180&&p[1]<=180;
const key=p=>Math.floor((p[0]+90)*20+1e-9)+'_'+Math.floor((p[1]+180)*20+1e-9);
const tileKey=k=>typeof k==='string'&&/^\d{1,4}_\d{1,4}$/.test(k)&&Number(k.split('_')[0])<3600&&Number(k.split('_')[1])<7200;
function corridor(route,fix){
 const pos=L.locate(route,fix);if(!pos)return [];
 const start=Math.max(0,pos.distance-20),end=Math.min(route.length,pos.distance+L.P.ahead+20),keys=new Set();
 // Sampling with 60m padding covers every point between samples (<=30m apart).
 for(let d=start;;d=Math.min(end,d+30)){
  const p=L.at(route,d),dy=60/111195,dx=60/(111320*Math.max(.01,Math.cos(p[0]*Math.PI/180)));
  const y0=Math.floor((p[0]-dy+90)*20+1e-9),y1=Math.floor((p[0]+dy+90)*20+1e-9),x0=Math.floor((p[1]-dx+180)*20+1e-9),x1=Math.floor((p[1]+dx+180)*20+1e-9);
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const k=y+'_'+x;if(tileKey(k))keys.add(k)}
  if(keys.size>MAX_TILES)throw Error('車線データ探索範囲が上限を超えました');
  if(d===end)break;
 }return [...keys].sort();
}
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)&&Number.isFinite(Date.parse(v));
const version=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(v);
function manifest(m,source,now){
 if(m?.schema!==SCHEMA||m.source!==source||!version(m.version)||!date(m.dataAt)||Date.parse(m.dataAt)>now+300000||typeof m.attribution!=='string'||!m.attribution.trim()||!Array.isArray(m.tiles)||m.tiles.length>100000||!m.tiles.every(tileKey)||new Set(m.tiles).size!==m.tiles.length)throw Error('車線データの目録が不正です');
 return {...m,tiles:new Set(m.tiles)};
}
const tags=t=>t&&typeof t==='object'&&!Array.isArray(t)&&Object.keys(t).length<=256&&Object.entries(t).every(([k,v])=>k.length<=150&&typeof v==='string'&&v.length<=4000);
function osmRecord(j,k){
 return j&&typeof j.id==='string'&&j.id.length<=100&&valid(j.point)&&key(j.point)===k&&j.source==='OSM'&&j.topologyVerified===true&&Array.isArray(j.arms)&&j.arms.length>=3&&j.arms.length<=32&&j.arms.every(a=>a&&typeof a.id==='string'&&a.nodeId===j.id&&typeof a.wayId==='string'&&a.connected===true&&['in','out','both'].includes(a.direction)&&['forward','backward'].includes(a.travelDirection)&&typeof a.highway==='string'&&Array.isArray(a.points)&&a.points.length>=2&&a.points.length<=256&&a.points.every(valid)&&tags(a.tags));
}
function jarticRecord(r,k){
 // Normalized transport envelope only. Do not interpret raw regulation fields.
 return r&&typeof r.id==='string'&&r.id.length<=160&&valid(r.point)&&key(r.point)===k&&r.source==='JARTIC'&&typeof r.kind==='string'&&r.kind.length<=80&&typeof r.raw==='string'&&r.raw.length<=8000&&typeof r.prefecture==='string'&&r.prefecture.length<=80;
}
function tile(t,m,k){
 if(t?.schema!==SCHEMA||t.source!==m.source||t.version!==m.version||t.dataAt!==m.dataAt||t.key!==k||!Array.isArray(t.records)||t.records.length>10000||!t.records.every(r=>m.source==='osm'?osmRecord(r,k):jarticRecord(r,k))||new Set(t.records.map(r=>r.id)).size!==t.records.length)throw Error('車線タイルの形式または版が不正です');
 return t;
}
function createClient({base,fetcher=(...a)=>fetch(...a),storage=null,now=()=>Date.now(),online=()=>true}={}){
 const url=new URL(base);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/'))throw Error('車線データ配信先を確認してください');
 const mem=new Map();
 const save=async(k,v)=>{mem.delete(k);mem.set(k,v);while(mem.size>MAX_CACHE)mem.delete(mem.keys().next().value);try{await storage?.put(k,v)}catch{}};
 const read=async k=>{if(mem.has(k)){const v=mem.get(k);mem.delete(k);mem.set(k,v);return v}try{return await storage?.get(k)||null}catch{return null}};
 async function fetchJson(path,signal){const ac=new AbortController(),cancel=()=>ac.abort();if(signal?.aborted)throw Error('車線取得を中止しました');signal?.addEventListener('abort',cancel,{once:true});const timer=setTimeout(cancel,12000);try{const r=await fetcher(new URL(path,url).href,{signal:ac.signal,cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('車線データ HTTP '+r.status);const len=Number(r.headers?.get('content-length'));if(len>MAX_BYTES)throw Error('車線データ容量上限');const text=await r.text();if(ac.signal.aborted)throw Error('車線取得を中止しました');if(new TextEncoder().encode(text).length>MAX_BYTES)throw Error('車線データ容量上限');return JSON.parse(text)}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}}
 const fresh=m=>now()-Date.parse(m.dataAt)<=ageDays[m.source]*86400000;
 async function getManifest(source,signal){
  const k=source+'/manifest.json',cached=await read(k);
  const check=v=>manifest(v.data,source,now());
  if(cached&&now()-cached.at<3600000){try{return check(cached)}catch{}}
  if(online()){try{const data=await fetchJson(k,signal),m=manifest(data,source,now());await save(k,{data,at:now()});return m}catch(e){if(signal?.aborted)throw e}}
  if(cached){try{return check(cached)}catch{}}
  return null;
 }
 async function getTile(m,k,signal){
  if(!m.tiles.has(k))return {state:'unavailable',records:[]};
  if(!fresh(m))return {state:'stale',records:[]};
  const path=m.source+'/'+m.version+'/'+k+'.json',cached=await read(path);
  if(cached){try{return {state:'ready',records:tile(cached.data,m,k).records}}catch{}}
  if(!online())return {state:'offline-miss',records:[]};
  try{const data=await fetchJson(path,signal),t=tile(data,m,k);await save(path,{data,at:now()});return {state:'ready',records:t.records}}catch(e){if(signal?.aborted)throw e;return {state:'error',records:[]}}
 }
 async function load(route,fix,{signal}={}){
  const keys=corridor(route,fix),result={keys,sources:{},junctions:[],regulations:[],candidates:[]};
  if(!keys.length)return result;
  const check=()=>{if(signal?.aborted)throw Error('車線取得を中止しました')};check();
  for(const source of sources){const m=await getManifest(source,signal);check();const status={state:m?(fresh(m)?'ready':'stale'):'unavailable',dataAt:m?.dataAt||null,version:m?.version||null,attribution:m?.attribution||null,tiles:{},complete:false};result.sources[source]=status;if(!m)continue;
   const rows=[];let i=0;await Promise.all(Array.from({length:Math.min(3,keys.length)},async()=>{while(i<keys.length){check();const k=keys[i++],t=await getTile(m,k,signal);status.tiles[k]=t.state;rows.push(...t.records)}}));check();
   status.complete=keys.every(k=>status.tiles[k]==='ready');if(status.state==='ready'&&!status.complete)status.state='partial';
   if(source==='osm')result.junctions=rows;else result.regulations=rows;
  }
  // Only complete, current OSM corridor coverage can produce candidate hints.
  result.candidates=result.sources.osm?.complete?L.ahead(route,result.junctions,fix):[];
  return result;
 }
 return {load};
}
// Browser storage isolated from the app-shell and offline-map caches.
function cacheStorage(base,cachesApi=root.caches){
 if(!cachesApi)return null;
 const cacheName='bnavi-lane-data-v1',prefix=new URL(base).href;
 return {async get(k){const c=await cachesApi.open(cacheName),r=await c.match(prefix+k);return r?await r.json():null},async put(k,v){const c=await cachesApi.open(cacheName);await c.delete(prefix+k);await c.put(prefix+k,new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}}));const keys=await c.keys();for(const old of keys.slice(0,Math.max(0,keys.length-MAX_CACHE)))await c.delete(old)}};
}
const api={SCHEMA,STEP,key,corridor,manifest,tile,createClient,cacheStorage};root.BNaviLaneData=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
