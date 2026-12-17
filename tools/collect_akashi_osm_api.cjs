/* OSM main API fallback: tiny map window -> E28 route relation -> local ramps.
 * ODbL, bounded requests, no automatic retry. Not a bulk map download. */
const fs=require('node:fs'),crypto=require('node:crypto');
const folder='akashi-evidence';fs.mkdirSync(folder,{recursive:true});
let calls=0,last=0;const sources=[],elements=new Map();
async function get(name,path){
 if(++calls>6)throw Error('OSM request budget exceeded');
 const delay=Math.max(0,4000-(Date.now()-last));if(delay)await new Promise(r=>setTimeout(r,delay));
 const response=await fetch('https://api.openstreetmap.org/api/0.6/'+path,{headers:{'User-Agent':'B_Navi phase4 route research (github.com/Penta2026/b_navi)','Accept':'application/json'},signal:AbortSignal.timeout(45000)});
 last=Date.now();console.log('OSM_API',name,response.status);
 if(!response.ok)throw Error(name+' OSM API HTTP '+response.status);
 const raw=await response.text(),data=JSON.parse(raw);if(!Array.isArray(data.elements)||!data.elements.length)throw Error(name+' missing elements');
 fs.writeFileSync(folder+'/'+name+'.json',raw);sources.push({name,sha256:crypto.createHash('sha256').update(raw).digest('hex'),count:data.elements.length});
 for(const e of data.elements){const key=e.type+':'+e.id,p=elements.get(key);if(p&&p.version!==e.version)throw Error('OSM changed during acquisition '+key);elements.set(key,e)}
 return data.elements;
}
(async()=>{
 const sample=await get('bridge-sample','map.json?bbox=135.012,34.608,135.027,34.620');
 const ways=new Set(sample.filter(e=>e.type==='way'&&e.tags?.highway==='motorway'&&/(^|[; ])E28($|[; ])/.test(e.tags?.ref||'')).map(e=>e.id));
 const routes=sample.filter(e=>e.type==='relation'&&e.tags?.type==='route'&&e.tags?.route==='road'&&/(^|[; ])E28($|[; ])/.test(e.tags?.ref||'')&&e.members?.some(m=>m.type==='way'&&ways.has(m.ref)));
 console.log('E28_RELATIONS',JSON.stringify(routes.map(x=>({id:x.id,tags:x.tags,members:x.members.length}))));
 if(!routes.length||routes.length>3)throw Error('unresolved E28 route relations');
 for(const r of routes)await get('relation-'+r.id,'relation/'+r.id+'/full.json');
 await get('tarumi-local','map.json?bbox=135.050,34.647,135.081,34.672');
 await get('naruto-local','map.json?bbox=134.560,34.160,134.596,34.190');
 const nodes=new Map([...elements.values()].filter(e=>e.type==='node').map(e=>[e.id,e]));
 const normalized=[...elements.values()].map(e=>e.type==='way'?{...e,geometry:e.nodes.map(id=>{const n=nodes.get(id);return n?{lat:n.lat,lon:n.lon}:null})}:e);
 const data={elements:normalized,osm3s:{timestamp_osm_base:null}},raw=JSON.stringify(data);
 fs.writeFileSync(folder+'/osm.json',raw);
 const result=require('../regional-akashi-reference.js').derive(data);
 result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');result.sources=sources;
 fs.writeFileSync(folder+'/references.json',JSON.stringify(result,null,2));
 console.log('AKASHI_REFERENCE='+JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1});
