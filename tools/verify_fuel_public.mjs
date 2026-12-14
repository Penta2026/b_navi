// Verify the public static response for each region, against the application validator.
// Called only after publication or explicitly by a maintainer. No Overpass fallback.
import {REGIONS,validateFuel} from '../fuel-static.mjs';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const expectedDir=process.argv[2];
const base='https://raw.githubusercontent.com/Penta2026/b_navi/fuel-data/data/fuel/';
const rows=[];
for(const region of Object.keys(REGIONS)){
 const response=await fetch(base+region+'.json',{cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error(region+' HTTP '+response.status);
 if(response.headers.get('access-control-allow-origin')!=='*')throw Error(region+' CORS header missing');
 const bytes=Buffer.from(await response.arrayBuffer());
 if(bytes.length>8*1024*1024)throw Error(region+' size limit');
 if(expectedDir&&!bytes.equals(await readFile(join(expectedDir,region+'.json'))))throw Error(region+' published bytes differ from generated snapshot');
 const data=JSON.parse(bytes.toString('utf8'));
 validateFuel(data,region);
 rows.push({region,count:data.stations.length,bytes:bytes.length,osmTimestamp:data.osmTimestamp,sha256:createHash('sha256').update(bytes).digest('hex')});
}
if(new Set(rows.map(r=>r.osmTimestamp)).size!==1)throw Error('Mixed release timestamps');
console.log(JSON.stringify(rows,null,2));
