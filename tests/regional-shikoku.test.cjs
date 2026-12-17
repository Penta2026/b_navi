const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const R=require('../shimanami-web-router.js'),S=require('../regional-shikoku.js'),refs=require('../shimanami-bridge-references.js'),P=require('../regional-route-plan.js');
const geometry=vm.runInNewContext(fs.readFileSync(require.resolve('../shimanami-geometry.js'),'utf8')+'\nBNaviShimanamiGeometry;');
const H=[34.397,132.459],K=[33.8,133.4],E=[34.69,135.5],M=[33.56,133.53];
test('wide mainland selection is restricted to Honshu-Shikoku, not water or Kyushu',()=>{
 const h=P.makeLandHints(require('../data/japan_coast_reference.json'));
 for(const p of [H,K,E,M])assert.equal(S.mainland(p),h(p).coarseRegion);
 assert.equal(S.pair(H,[33.883,130.875]),null);assert.equal(S.pair(H,[34,133.5]),null);
 assert.equal(R.needsSpecialJourney([H,K],2),false);
 assert.equal(R.needsSpecialJourney([H,[33.883,130.875]],1),false);
});
test('all six bridges in both directions, with R317 and original mainland endpoints',()=>{
 for(const vehicle of [0,1])for(const [a,b] of [[H,K],[E,M],[K,H],[M,E]]){
  assert.equal(R.needsSpecialJourney([a,b],vehicle),true);
  const stages=R.plan([a,b],vehicle,geometry,refs),forward=S.mainland(a)==='honshu';
  assert.equal(stages.length,13);assert.deepEqual(Array.from(stages.filter(s=>s.type==='bridge'),s=>s.bridgeIndex),forward?[1,2,3,4,5,6]:[6,5,4,3,2,1]);
  assert.deepEqual(stages[0].from,a);assert.deepEqual(stages.at(-1).to,b);assert.equal(stages[0].wide,true);assert.equal(stages.at(-1).wide,true);
  const r317=stages.find(s=>s.mainlandCrossing);assert.equal(r317.mainlandCrossing,forward?'to_island':'to_mainland');assert.deepEqual(r317.via,[R.ONOMICHI_BRIDGE_ROAD_ANCHOR]);
  assert.ok(stages.filter(s=>s.type==='bridge').every(s=>s.forward===forward));
 }
});
test('Dig mainland loop plans 12 directional bridge references and retains checkpoints',()=>{
 for(const v of [0,1]){
  const stages=R.plan([H,K,H],v,geometry,refs);
  assert.equal(stages.filter(s=>s.type==='road').length,14);
  assert.deepEqual(Array.from(stages.filter(s=>s.type==='bridge'),s=>s.bridgeIndex),[1,2,3,4,5,6,6,5,4,3,2,1]);
  assert.deepEqual(stages.filter(s=>s.checkpointEnd).map(s=>s.checkpoint),[1,2]);
  assert.deepEqual(stages.at(-1).to,H);
 }
});

test('guide planning GPX preserves disjoint road tracks and excludes bridge references',()=>{
 const a=[34.38,133.2],b=[34.37,133.19],m=[34.35,133.18],c=[34.33,133.17],d=[34.32,133.16];
 const result={sections:[{type:'road',points:[a,b],gpx:'test evidence'},{type:'bridge',points:[b,m,c],referenceOnly:true},{type:'road',points:[c,d],gpx:'test evidence'}],guidance:[{points:[a,b],bridgeAfter:true},{points:[c,d],checkpointAfter:1}],bridges:1};
 const xml=R.planningGpx(result,[a,d]);assert.equal((xml.match(/<trk>/g)||[]).length,2);assert.equal((xml.match(/<trkpt /g)||[]).length,4);assert.ok(!xml.includes('lat="34.35"'));
 assert.throws(()=>R.planningGpx({...result,sections:result.sections.map(s=>s.type==='bridge'?{...s,gpx:'bad'}:s)},[a,d]));
});
