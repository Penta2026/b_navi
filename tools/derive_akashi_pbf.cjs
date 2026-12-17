const fs=require('node:fs'),crypto=require('node:crypto');
const path='akashi-evidence/osm.json',raw=fs.readFileSync(path);
const data=JSON.parse(raw);
const result=require('../regional-akashi-reference.js').derive(data);
result.sourceSha256=crypto.createHash('sha256').update(raw).digest('hex');
result.sources=fs.readFileSync('akashi-evidence/pbf-sha256.txt','utf8').trim().split('\n');
fs.writeFileSync('akashi-evidence/references.json',JSON.stringify(result,null,2));
console.log('AKASHI_REFERENCE='+JSON.stringify(result));
