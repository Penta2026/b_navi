/* Run from repository root: node tools/probe_kanmon_highway_osm.cjs
 * Read-only OSM request, saves raw evidence and candidate report locally.
 * No automatic retries, no navigation or gateway updates. Node 18+.
 */
const fs=require('node:fs/promises'),path=require('node:path');
const {QUERY,SOURCE,inspect}=require('../kanmon-highway-evidence.js');
async function main(){
 const args=process.argv.slice(2),offline=args[0]==='--input';
 if(offline&&!args[1])throw Error('--input にOverpass JSONファイルを指定してください');
 const endpoint=offline?null:process.env.OVERPASS_ENDPOINT||SOURCE;
 let raw;
 if(offline)raw=JSON.parse(await fs.readFile(args[1],'utf8'));
 else{
  if(!['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'].includes(endpoint))throw Error('未登録Overpass接続先');
  const response=await fetch(endpoint,{method:'POST',body:new URLSearchParams({data:QUERY}),signal:AbortSignal.timeout(35000)});
  if(!response.ok)throw Error('Overpass HTTP '+response.status);
  raw=await response.json();
 }
 if(raw.remark||!Array.isArray(raw.elements))throw Error('不完全なOverpass応答: '+String(raw.remark||'elements missing'));
 const report=inspect(raw.elements);
 const out=path.resolve((offline?args[2]:args[0])||'kanmon-osm-evidence');
 await fs.mkdir(out,{recursive:true});
 if(offline&&path.resolve(args[1])===path.join(out,'raw.json'))throw Error('入力原本と保存先が同一です');
 await fs.writeFile(path.join(out,'raw.json'),JSON.stringify(raw,null,2)+'\n');
 const evidence={processedAt:new Date().toISOString(),retrievedAt:offline?null:new Date().toISOString(),endpoint,query:offline?null:QUERY,inputMode:offline?'imported-unverified':'live',osmBase:raw.osm3s?.timestamp_osm_base??null,attribution:'© OpenStreetMap contributors (ODbL)',...report,source:offline?'user-supplied Overpass JSON (origin not independently verified)':endpoint};
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(evidence,null,2)+'\n');
 const directions=new Set(report.candidates.map(x=>x.direction));
 console.log(JSON.stringify({out,ways:report.candidates.map(x=>({id:x.wayId,direction:x.direction,lengthMeters:Math.round(x.lengthMeters)})),bothDirections:directions.size===2,ready:false},null,2));
 if(directions.size!==2)process.exitCode=2;
}
main().catch(e=>{console.error(String(e.message||e));process.exitCode=1});
