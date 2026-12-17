const fs=require('node:fs'),crypto=require('node:crypto');
const path='e76-evidence/osm.json',raw=fs.readFileSync(path);
const data=JSON.parse(raw);
const result=require('../regional-e76-reference.js').derive(data);
result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');
result.sources=fs.readFileSync('e76-evidence/pbf-sha256.txt','utf8').trim().split('\n');
fs.writeFileSync('e76-evidence/references.json',JSON.stringify(result,null,2));
console.log('E76_REFERENCE='+JSON.stringify(result));
