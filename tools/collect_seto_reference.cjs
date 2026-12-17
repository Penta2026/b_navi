/* Phase 4.2 research only. Fetch OSM geometry, never use POI centres as waypoints.
 * The two centres are search windows only: Kojima IC and Sakaide IC.
 * OSM contributors, ODbL. One bounded Overpass request, no retry. */
const fs=require('node:fs'),crypto=require('node:crypto');
const q='[out:json][timeout:45];(way["highway"~"^(motorway|motorway_link)$"](34.27,133.74,34.48,133.89);way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"](around:1600,34.451833,133.798917);way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"](around:1600,34.296056,133.844889););out geom; >; out skel qt;';
(async()=>{
 const res=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','User-Agent':'B_Navi phase4 research Penta2026/b_navi'},body:new URLSearchParams({data:q}),signal:AbortSignal.timeout(90000)});
 if(!res.ok)throw Error('Overpass HTTP '+res.status);const raw=await res.text(),data=JSON.parse(raw);
 if(data.remark||!Array.isArray(data.elements))throw Error(data.remark||'missing elements');
 fs.mkdirSync('seto-evidence',{recursive:true});fs.writeFileSync('seto-evidence/osm.json',raw);
 const {derive}=require('../regional-seto-reference.js'),result=derive(data);result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');
 fs.writeFileSync('seto-evidence/references.json',JSON.stringify(result,null,2));
 console.log('SETO_REFERENCE='+JSON.stringify(result)); 
})().catch(e=>{console.error(e);process.exitCode=1});
