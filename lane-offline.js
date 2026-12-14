/* 16.7.6e experimental offline-only corridor adapter. No runtime binding. */
(function(root){'use strict';
const D=root.BNaviLaneData||(typeof require==='function'?require('./lane-data.js'):null);
const J=root.BNaviLaneJunction||(typeof require==='function'?require('./lane-junction-core.js'):null);
function createClient({store,region,now=()=>Date.now()}={}){
 if(typeof store?.readCorridor!=='function'||!['hokkaido','tohoku','kanto','chubu','kansai','chugoku','shikoku','kyushu'].includes(region))throw Error('Local lane store and region required');
 async function load(route,fix,{signal}={}){
  const check=()=>{if(signal?.aborted)throw Error('Lane read cancelled')};check();
  const keys=D.corridor(route,fix),status={state:'unavailable',complete:false,tiles:{},version:null,dataAt:null,attribution:null};
  const result={keys,sources:{osm:status,jartic:{state:'unavailable',complete:false}},junctions:[],regulations:[],candidates:[]};
  if(!keys.length)return result;
  let data;try{data=await store.readCorridor(region,keys,{signal})}catch(e){check();return result}
  check();
  if(!data||!Array.isArray(data.tiles))return result;
  Object.assign(status,{state:data.state,version:data.version??null,dataAt:data.dataAt??null,attribution:data.attribution??null});
  // Sparse measurements do not establish ambiguity-safe coverage.
  if(data.datasetKind!=='full-context'){status.state='unavailable';return result}
  if(!Number.isFinite(Date.parse(data.dataAt))||now()-Date.parse(data.dataAt)>30*86400000||Date.parse(data.dataAt)>now()+300000){status.state='stale';return result}
  const seen=new Set(),ids=new Set(),rows=[];
  for(const t of data.tiles){
   if(!keys.includes(t.key)||seen.has(t.key)){status.state='error';return result}
   seen.add(t.key);status.tiles[t.key]=t.state;
   if(t.state!=='ready')continue;
   if(!Array.isArray(t.records)){status.state='error';return result}
   for(const r of t.records){
    if(!r||typeof r.id!=='string'||ids.has(r.id)){status.state='error';return result}
    ids.add(r.id);rows.push(r);
    if(rows.length>10000){status.state='error';return result}
   }
  }
  if(data.state!=='ready'||!keys.every(k=>status.tiles[k]==='ready')){status.state='partial';return result}
  status.complete=true;status.state='ready';result.junctions=rows;result.candidates=J.ahead(route,rows,fix);return result;
 }
 return {load};
}
const api={createClient};root.BNaviLaneOffline=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
