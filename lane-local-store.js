/* 16.7.6d experimental local-only store. No URL, fetch, or automatic update. */
(function(root){'use strict';
const L=root.BNaviLaneData||(typeof require==='function'?require('./lane-data.js'):null);
const MAX_TILE=4*1024*1024,MAX_REGION=100*1024*1024;
const regions=new Set(['hokkaido','tohoku','kanto','chubu','kansai','chugoku','shikoku','kyushu']);
const enc=new TextEncoder();
function fresh(m,now){if(now-Date.parse(m.dataAt)>30*86400000)throw Error('Expired lane dataset');return m}
async function read(dir,name,limit=MAX_TILE){
 const file=await (await dir.getFileHandle(name)).getFile();
 if(file.size>limit)throw Error('Lane file too large');
 return file;
}
async function write(dir,name,data){
 const w=await (await dir.getFileHandle(name,{create:true})).createWritable();
 try{await w.write(data);await w.close()}catch(e){try{await w.abort()}catch{}throw e}
}
async function decode(blob){
 if(!(blob instanceof Blob)||blob.size>MAX_TILE)throw Error('Invalid compressed tile');
 const reader=blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 let total=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_TILE)throw Error('Expanded tile too large');chunks.push(value)}}
 finally{try{await reader.cancel()}catch{}}
 return JSON.parse(await new Blob(chunks).text());
}
function createStore({getRoot=()=>root.navigator.storage.getDirectory(),locks=root.navigator?.locks,now=()=>Date.now()}={}){
 async function regionDir(region,create=false){
  if(!regions.has(region))throw Error('Invalid region');
  const base=await getRoot();
  const app=await base.getDirectoryHandle('BikeNavigator',{create});
  const lanes=await app.getDirectoryHandle('lanes-experimental',{create});
  return lanes.getDirectoryHandle(region,{create});
 }
 async function active(dir){
  const raw=JSON.parse(await (await read(dir,'active.json')).text());
  if(!/^data-[a-f0-9-]{36}$/.test(raw.folder))throw Error('Invalid lane folder');
  const manifest=fresh(L.manifest(raw.manifest,'osm',now()),now());
  return {raw,manifest,folder:await dir.getDirectoryHandle(raw.folder)};
 }
 // The caller explicitly supplies local gzip blobs. No network adapter is accepted.
 async function install(region,manifestInput,readLocalTile){
  if(!locks?.request)throw Error('Exclusive local storage lock unavailable');
  if(typeof readLocalTile!=='function')throw Error('Local tile reader required');
  return locks.request('bnavi-lanes-'+region,{mode:'exclusive'},async()=>{
   const m=fresh(L.manifest(manifestInput,'osm',now()),now());
   if(!m.tiles.size)throw Error('Empty lane dataset');
   const dir=await regionDir(region,true);
   const name='data-'+root.crypto.randomUUID();
   const folder=await dir.getDirectoryHandle(name,{create:true});
   let bytes=0;
   try{
    for(const key of m.tiles){
     const blob=await readLocalTile(key);
     L.tile(await decode(blob),m,key);
     bytes+=blob.size;
     if(bytes>MAX_REGION)throw Error('Regional storage limit');
     await write(folder,key+'.json.gz',blob);
     L.tile(await decode(await read(folder,key+'.json.gz')),m,key);
    }
    const pointer=JSON.stringify({folder:name,manifest:manifestInput});
    bytes+=enc.encode(pointer).length;
    if(bytes>MAX_REGION)throw Error('Regional storage limit');
    // Only commit after every file has been written and revalidated.
    await write(dir,'active.json',pointer);
    return {region,version:m.version,bytes,tiles:m.tiles.size};
   }catch(e){try{await dir.removeEntry(name,{recursive:true})}catch{}throw e}
  });
 }
 async function getTile(region,key){
  try{
   const dir=await regionDir(region),a=await active(dir);
   if(!a.manifest.tiles.has(key))return {state:'unavailable',records:[]};
   const t=L.tile(await decode(await read(a.folder,key+'.json.gz')),a.manifest,key);
   return {state:'ready',records:t.records,version:a.manifest.version,dataAt:a.manifest.dataAt};
  }catch(e){return {state:'unavailable',records:[],reason:String(e.message||e)}}
 }
 async function readCorridor(region,keys,{signal}={}){
  if(!Array.isArray(keys)||!keys.length||keys.length>16||new Set(keys).size!==keys.length||!keys.every(k=>typeof k==='string'&&/^\d{1,4}_\d{1,4}$/.test(k)))throw Error('Invalid corridor keys');
  const check=()=>{if(signal?.aborted)throw Error('Lane read cancelled')};
  check();
  try{
   const dir=await regionDir(region),a=await active(dir),tiles=[];
   // One active pointer for the whole read; installed folders are immutable.
   for(const k of keys){
    check();
    if(!a.manifest.tiles.has(k)){tiles.push({key:k,state:'unavailable',records:[]});continue}
    try{
     const t=L.tile(await decode(await read(a.folder,k+'.json.gz')),a.manifest,k);
     tiles.push({key:k,state:'ready',records:t.records});
    }catch{tiles.push({key:k,state:'error',records:[]})}
   }
   check();fresh(a.manifest,now());
   return {state:tiles.every(t=>t.state==='ready')?'ready':'partial',version:a.manifest.version,dataAt:a.manifest.dataAt,attribution:a.manifest.attribution,datasetKind:a.manifest.datasetKind||'unknown',tiles};
  }catch(e){check();return {state:'unavailable',tiles:[]}}
 }
 return {install,getTile,readCorridor};
}
const api={createStore,MAX_TILE,MAX_REGION};root.BNaviLaneLocalStore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
