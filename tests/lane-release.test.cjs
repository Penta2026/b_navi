const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {validate}=require('../tools/validate_lane_release.cjs');
const now=Date.parse('2026-12-14T00:00:00Z'),dataAt='2026-12-13T00:00:00Z',key='2480_6260';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'lane-release-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,'osm','fixture');fs.mkdirSync(dir,{recursive:true});
 const m={schema:1,source:'osm',version:'fixture',dataAt,attribution:'OSM contributors',tiles:[key]};
 const point=[34.025,133.025],a={id:'a',nodeId:'n1',wayId:'w1',connected:true,direction:'both',travelDirection:'forward',highway:'primary',points:[point,[34.026,133.025]],tags:{},hasLaneData:true};
 const tile={schema:1,source:'osm',version:'fixture',dataAt,key,records:[{id:'n1',point,source:'OSM',topologyVerified:true,arms:[a,{...a,id:'b'},{...a,id:'c'}]}]};
 const mp=path.join(root,'osm','manifest.json'),tp=path.join(dir,key+'.json');
 const write=()=>{fs.writeFileSync(mp,JSON.stringify(m));fs.writeFileSync(tp,JSON.stringify(tile));};write();
 return {root,dir,m,tile,mp,tp,write};
}
test('release inventory and browser schema agree',t=>{const f=fixture(t);assert.equal(validate(f.root,now).withLaneData,1)});
test('missing tile blocks publication',t=>{const f=fixture(t);fs.unlinkSync(f.tp);assert.throws(()=>validate(f.root,now),/inventory/)});
test('extra tile blocks publication',t=>{const f=fixture(t);fs.writeFileSync(path.join(f.dir,'extra.json'),'{}');assert.throws(()=>validate(f.root,now),/inventory/)});
test('wrong version blocks publication',t=>{const f=fixture(t);f.tile.version='other';f.write();assert.throws(()=>validate(f.root,now))});
test('stale release blocks publication',t=>{const f=fixture(t);assert.throws(()=>validate(f.root,now+31*86400000),/Stale/)});
test('corrupt JSON blocks publication',t=>{const f=fixture(t);fs.writeFileSync(f.tp,'{');assert.throws(()=>validate(f.root,now))});
test('empty inventory blocks publication',t=>{const f=fixture(t);f.m.tiles=[];f.write();assert.throws(()=>validate(f.root,now),/Empty/)});
test('oversize tile blocks publication',t=>{const f=fixture(t);fs.writeFileSync(f.tp,' '.repeat(4*1024*1024+1));assert.throws(()=>validate(f.root,now),/Oversize/)});

const {publish}=require('../tools/publish_lane_local.cjs');
test('publish validated version and refuse overwrite',t=>{const f=fixture(t),dest=path.join(f.root,'public');publish(f.root,dest,now);assert.equal(validate(dest,now).records,1);assert.throws(()=>publish(f.root,dest,now),/already exists/)});
test('invalid stage leaves live manifest intact',t=>{const f=fixture(t),dest=path.join(f.root,'public');publish(f.root,dest,now);const p=path.join(dest,'osm','manifest.json'),old=fs.readFileSync(p,'utf8');fs.unlinkSync(f.tp);assert.throws(()=>publish(f.root,dest,now));assert.equal(fs.readFileSync(p,'utf8'),old)});
