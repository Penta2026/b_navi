// Validate a staged OSM release using the same schema as the browser.
const fs=require('node:fs'), path=require('node:path');
const L=require('../lane-data.js');
const LIMIT=4*1024*1024;
function read(p){
 if(!fs.lstatSync(p).isFile())throw Error('Not a regular file: '+p);
 if(fs.statSync(p).size>LIMIT)throw Error('Oversize: '+p);
 return JSON.parse(fs.readFileSync(p,'utf8'));
}
function validate(root,now=Date.now()){
 const dir=path.join(root,'osm');
 const m=L.manifest(read(path.join(dir,'manifest.json')),'osm',now);
 if(now-Date.parse(m.dataAt)>30*86400000)throw Error('Stale OSM release');
 if(!m.tiles.size)throw Error('Empty release');
 const folder=path.join(dir,m.version);
 if(!fs.lstatSync(folder).isDirectory())throw Error('Invalid version directory');
 let records=0,bytes=0,withLaneData=0;
 const actual=fs.readdirSync(folder).sort();
 const expected=[...m.tiles].map(k=>k+'.json').sort();
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Tile inventory mismatch');
 for(const k of m.tiles){
  const p=path.join(folder,k+'.json'),t=L.tile(read(p),m,k);
  records+=t.records.length;bytes+=fs.statSync(p).size;
  withLaneData+=t.records.filter(r=>r.arms.some(a=>a.hasLaneData===true)).length;
 }
 if(!records)throw Error('No junction records');
 return {source:m.source,version:m.version,dataAt:m.dataAt,tiles:m.tiles.size,records,withLaneData,bytes,coverage:'inventory only; not nationwide completeness or legal permission'};
}
module.exports={validate};
if(require.main===module){
 try{if(process.argv.length!==3)throw Error('Usage: node tools/validate_lane_release.cjs STAGING_ROOT');console.log(JSON.stringify(validate(process.argv[2]),null,2));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
