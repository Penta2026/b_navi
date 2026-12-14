const {test}=require('node:test'),assert=require('node:assert/strict'),{gzipSync}=require('node:zlib');
const {createStore}=require('../lane-local-store.js');
function dir(){
 const dirs=new Map(),files=new Map();
 return {async getDirectoryHandle(n,o={}){if(!dirs.has(n)){if(!o.create)throw Error('missing');dirs.set(n,dir())}return dirs.get(n)},
 async getFileHandle(n,o={}){if(!files.has(n)){if(!o.create)throw Error('missing');files.set(n,new Blob())}return {async getFile(){return files.get(n)},async createWritable(){let data;return {async write(v){data=new Blob([v])},async close(){files.set(n,data)},async abort(){}}}}},
 async removeEntry(n){dirs.delete(n);files.delete(n)}};
}
const key='2480_6260',dataAt='2026-12-13T00:00:00Z';
function fixture(version='one'){
 const manifest={schema:1,source:'osm',version,dataAt,attribution:'OSM contributors',tiles:[key]};
 const tile={schema:1,source:'osm',version,dataAt,key,records:[]};
 return {manifest,tile,blob:new Blob([gzipSync(JSON.stringify(tile))])};
}
function setup(){const d=dir(),clock={value:Date.parse('2026-12-14T00:00:00Z')};return {clock,store:createStore({getRoot:async()=>d,locks:{request:async(n,o,f)=>f()},now:()=>clock.value})}}
test('install and read local compressed tiles',async()=>{const {store}=setup(),f=fixture();const r=await store.install('shikoku',f.manifest,async()=>f.blob);assert.equal(r.tiles,1);assert.equal((await store.getTile('shikoku',key)).state,'ready');assert.equal((await store.getTile('shikoku','1_1')).state,'unavailable')});
test('failed update preserves old active version',async()=>{const {store}=setup(),a=fixture(),b=fixture('two');await store.install('shikoku',a.manifest,async()=>a.blob);await assert.rejects(store.install('shikoku',b.manifest,async()=>a.blob));assert.equal((await store.getTile('shikoku',key)).version,'one')});
test('expired data is never returned',async()=>{const {store,clock}=setup(),f=fixture();await store.install('shikoku',f.manifest,async()=>f.blob);clock.value+=31*86400000;assert.equal((await store.getTile('shikoku',key)).state,'unavailable')});
test('uninstalled regions and invalid paths are unavailable',async()=>{const {store}=setup();assert.equal((await store.getTile('chugoku',key)).state,'unavailable');assert.equal((await store.getTile('../maps',key)).state,'unavailable')});
test('gzip expanded size is bounded',async()=>{const {store}=setup(),f=fixture();await assert.rejects(store.install('shikoku',f.manifest,async()=>new Blob([gzipSync(' '.repeat(4*1024*1024+1))])),/Expanded tile too large/)});

test('corridor read uses one active version and reports absent tiles',async()=>{const {store}=setup(),f=fixture();f.manifest.datasetKind='full-context';await store.install('shikoku',f.manifest,async()=>f.blob);const a=await store.readCorridor('shikoku',[key,'1_1']);assert.equal(a.state,'partial');assert.equal(a.datasetKind,'full-context');assert.deepEqual(a.tiles.map(t=>t.state),['ready','unavailable']);});
