/* Run from repository root: node tools/probe_kanmon_highway_osm.cjs
 * Read-only OSM request, saves raw evidence and candidate report locally.
 * No automatic retries, no navigation or gateway updates. Node 18+.
 */
const fs=require('node:fs/promises'),path=require('node:path');
const {QUERY,SOURCE,inspect}=require('../kanmon-highway-evidence.js');
async function main(){
 const endpoint=process.env.OVERPASS_ENDPOINT||SOURCE;
 if(!['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'].includes(endpoint))throw Error('未登録Overpass接続先');
 const response=await fetch(endpoint,{method:'POST',body:new URLSearchParams({data:QUERY}),signal:AbortSignal.timeout(35000)});
 if(!response.ok)throw Error('Overpass HTTP '+response.status);
 const raw=await response.json();
 if(raw.remark||!Array.isArray(raw.elements))throw Error('不完全なOverpass応答: '+String(raw.remark||'elements missing'));
 const report=inspect(raw.elements);
 const out=path.resolve(process.argv[2]||'kanmon-osm-evidence');
 await fs.mkdir(out,{recursive:true});
 await fs.writeFile(path.join(out,'raw.json'),JSON.stringify(raw,null,2)+'\n');
 const evidence={retrievedAt:new Date().toISOString(),endpoint,query:QUERY,osmBase:raw.osm3s?.timestamp_osm_base??null,attribution:'© OpenStreetMap contributors (ODbL)',...report,source:endpoint};
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(evidence,null,2)+'\n');
 const directions=new Set(report.candidates.map(x=>x.direction));
 console.log(JSON.stringify({out,ways:report.candidates.map(x=>({id:x.wayId,direction:x.direction,lengthMeters:Math.round(x.lengthMeters)})),bothDirections:directions.size===2,ready:false},null,2));
 if(directions.size!==2)process.exitCode=2;
}
main().catch(e=>{console.error(String(e.message||e));process.exitCode=1});
