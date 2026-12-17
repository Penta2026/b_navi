const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const api=require('../public-brouter-client.js');
const evidence=require('../data/kanmon_highway_bridge_evidence.json');
const distance=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos(a[0]*Math.PI/180));
function fixture(direction){
 const points=evidence.directions[direction].flatMap((id,i)=>evidence.ways.find(w=>w.id===id).points.slice(i?1:0));
 const meters=points.slice(1).reduce((n,p,i)=>n+distance(points[i],p),0);
 const messages=[['Longitude','Latitude','Distance','WayTags','NodeTags'],...points.slice(1).map((p,i)=>[Math.round(p[1]*1e6),Math.round(p[0]*1e6),distance(points[i],p),'highway=motorway toll=yes motorcycle=designated',''])];
 return {track:{points,meters},raw:{features:[{geometry:{type:'LineString'},properties:{messages}}]}};
}
test('only three expected BRF gates change',()=>{
 const base=fs.readFileSync(path.join(__dirname,'../profiles/bn_big_general.brf'),'utf8');
 const derived=api.kanmonHighwayProfile(base);
 assert.equal(derived.replace('    switch not highway=motorway 10000','    switch toll=yes 10000').replace('\n\n    switch highway=motorway 1.0','\n    switch motorroad=yes 10000\n    switch highway=motorway|motorway_link 10000'),base);
});
for(const direction of Object.keys(evidence.directions)){
 test(direction+' accepts matching diagnostic geometry',()=>{const f=fixture(direction);assert.equal(api.auditKanmonHighway(f.raw,f.track,direction).direction,direction)});
 test(direction+' rejects opposite direction',()=>{const f=fixture(direction);assert.throws(()=>api.auditKanmonHighway(f.raw,f.track,Object.keys(evidence.directions).find(x=>x!==direction)))});
 test(direction+' rejects forbidden access',()=>{const f=fixture(direction);f.raw.features[0].properties.messages[1][3]+=' motorcycle=no';assert.throws(()=>api.auditKanmonHighway(f.raw,f.track,direction))});
 test(direction+' rejects incomplete messages',()=>{const f=fixture(direction);f.raw.features[0].properties.messages.pop();assert.throws(()=>api.auditKanmonHighway(f.raw,f.track,direction))});
 test(direction+' rejects ordinary roads',()=>{const f=fixture(direction);f.raw.features[0].properties.messages[1][3]='highway=trunk';assert.throws(()=>api.auditKanmonHighway(f.raw,f.track,direction))});
}
