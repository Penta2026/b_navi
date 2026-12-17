/* Phase 4.2 research only. Fetch OSM geometry, never use POI centres as waypoints.
 * The two centres are search windows only: Tarumi IC and Naruto IC.
 * OSM contributors, ODbL. One bounded Overpass request, no retry. */
const fs=require('node:fs'),crypto=require('node:crypto');
const q='[out:json][timeout:45];(way["highway"="motorway"](34.15,134.54,34.69,135.10);way["highway"="motorway_link"](around:2200,34.659321,135.065596);way["highway"="motorway_link"](around:2200,34.17443,134.577792);way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"](around:1600,34.659321,135.065596);way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"](around:1600,34.17443,134.577792););out geom; >; out body qt;';
(async()=>{
 const res=await fetch('https://overpass.kumi.systems/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','User-Agent':'B_Navi phase4 research Penta2026/b_navi'},body:new URLSearchParams({data:q}),signal:AbortSignal.timeout(90000)});
 if(!res.ok)throw Error('Overpass HTTP '+res.status);const raw=await res.text(),data=JSON.parse(raw);
 if(data.remark||!Array.isArray(data.elements))throw Error(data.remark||'missing elements');
 fs.mkdirSync('akashi-evidence',{recursive:true});fs.writeFileSync('akashi-evidence/osm.json',raw);
 const {derive}=require('../regional-akashi-reference.js'),result=derive(data);result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');
 fs.writeFileSync('akashi-evidence/references.json',JSON.stringify(result,null,2));
 console.log('AKASHI_REFERENCE='+JSON.stringify(result)); 
})().catch(e=>{console.error(e);process.exitCode=1});
