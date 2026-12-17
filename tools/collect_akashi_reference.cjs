/* Phase 4.3: bounded split acquisition, OSM contributors / ODbL.
 * Each response is archived, no automatic retry or synthetic connections. */
const fs=require('node:fs'),crypto=require('node:crypto');
const folder='akashi-evidence';fs.mkdirSync(folder,{recursive:true});
const motorway='way["highway"="motorway"]["ref"~"(^|[; ])E28($|[; ])"]';
const ordinary='way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"]';
const parts=[
 ['north',motorway+'(34.45,134.90,34.69,135.10);'],
 ['middle',motorway+'(34.30,134.70,34.49,134.99);'],
 ['south',motorway+'(34.15,134.54,34.34,134.79);'],
 ['tarumi','way["highway"="motorway_link"](34.643,135.045,34.677,135.086);'+ordinary+'(34.643,135.045,34.677,135.086);'],
 ['naruto','way["highway"="motorway_link"](34.157,134.558,34.192,134.598);'+ordinary+'(34.157,134.558,34.192,134.598);']
];
(async()=>{
 const elements=new Map(),sources=[];
 for(const [name,body] of parts){
  const q='[out:json][timeout:25];('+body+');out geom; >; out body qt;';
  const u=new URL('https://overpass-api.de/api/interpreter');u.searchParams.set('data',q);
  const res=await fetch(u,{headers:{'User-Agent':'B_Navi phase4 research Penta2026/b_navi'},signal:AbortSignal.timeout(45000)});
  console.log('OSM_PART',name,res.status);
  if(!res.ok)throw Error(name+' Overpass HTTP '+res.status);
  const raw=await res.text(),data=JSON.parse(raw);
  if(data.remark||!Array.isArray(data.elements)||!data.elements.length)throw Error(name+' '+(data.remark||'missing elements'));
  fs.writeFileSync(folder+'/'+name+'.json',raw);
  sources.push({name,sha256:crypto.createHash('sha256').update(raw).digest('hex'),timestamp:data.osm3s?.timestamp_osm_base||null,count:data.elements.length});
  for(const e of data.elements){const key=e.type+':'+e.id,prior=elements.get(key);if(prior&&JSON.stringify(prior)!==JSON.stringify(e))throw Error('OSM changed across parts: '+key);elements.set(key,e)}
  console.log('OSM_COUNT',name,data.elements.length);
  if(name!==parts.at(-1)[0])await new Promise(r=>setTimeout(r,5000));
 }
 const data={elements:[...elements.values()],osm3s:{timestamp_osm_base:sources.at(-1).timestamp}};
 const raw=JSON.stringify(data);fs.writeFileSync(folder+'/osm.json',raw);
 const {derive}=require('../regional-akashi-reference.js'),result=derive(data);
 result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');result.sources=sources;
 fs.writeFileSync(folder+'/references.json',JSON.stringify(result,null,2));
 console.log('AKASHI_REFERENCE='+JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1});
