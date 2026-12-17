'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const coast=require('../coast-route.js');
// Isolate production endpoint cooldown and cached candidate state between independent mocked trips.
function freshCoast(){delete require.cache[require.resolve('../coast-route.js')];return require('../coast-route.js')}
function fixture(){
 const start=[35.395,135.45],goal=[35.49,136.51],elements=[];
 for(const [i,t] of [.25,.5,.75].entries()){
  const lat=start[0]+(goal[0]-start[0])*t-.1,lon=start[1]+(goal[1]-start[1])*t;
  elements.push({type:'way',id:100+i,tags:{natural:'coastline'},
   geometry:[{lat,lon:lon-.02},{lat,lon},{lat,lon:lon+.02}]});
  elements.push({type:'way',id:200+i,tags:{highway:'secondary'},
   geometry:[{lat:lat+.002,lon:lon-.01},{lat:lat+.002,lon},{lat:lat+.002,lon:lon+.01}]});
 }
 return {start,goal,elements};
}
test('the forced coast planner inserts mandatory real shoreline road waypoints',async()=>{
 const {start,goal,elements}=fixture();let queries=0;
 const mock=async(url,options)=>{
  queries++;
  assert.match(url,/^https:\/\/[^/]+\/api\/interpreter$/);
  const query=options.body.get('data');
  if(query.includes('natural'))return {ok:true,json:async()=>({elements:elements.filter(x=>x.tags.natural==='coastline')})};
  assert.match(query,/around:1900/);
  return {ok:true,json:async()=>({elements:elements.filter(x=>x.tags.highway)})};
 };
 const plan=await freshCoast().plan([start,goal],mock);
 assert.equal(queries,2);
 assert.equal(plan.anchors.length,3);
 assert.deepEqual(plan.points,[start,...plan.anchors,goal]);
 assert.deepEqual(plan.source,'OpenStreetMap natural=coastline + highway');
});
test('Hiroshima to Kasaoka can use bundled R185 corridor without live Overpass',async()=>{
 const start=[34.395,132.45],goal=[34.49,133.51];
 const plan=await coast.plan([start,goal],async()=>{throw Error('Public OSM is down')});
 assert.equal(plan.approximate,true);
 assert.equal(plan.anchors.length,1);
 assert.deepEqual(plan.points[0],start);
 assert.deepEqual(plan.points.at(-1),goal);
 assert.match(plan.source,/R185/);
 assert.ok(!plan.anchorLabels.includes('熊野'));
 assert.ok(!plan.anchorLabels.includes('安浦'));
 assert.ok(!plan.anchorLabels.includes('竹原'));
 assert.ok(!plan.anchorLabels.includes('尾道'));
 assert.ok(!plan.anchorLabels.includes('松永'));
 assert.ok(!plan.anchorLabels.includes('忠海'));
 assert.ok(!plan.anchorLabels.includes('須波'));
 assert.deepEqual(plan.anchorLabels,['安芸津沿岸道路']);
 assert.deepEqual(plan.anchors[0],[34.317131,132.814118]);
 assert.ok(coast.km(plan.anchors[0],[34.318008,132.818243])>.3);
 const reverse=await coast.plan([goal,start],async()=>{throw Error('Public OSM is down')});
 assert.deepEqual(reverse.anchorLabels,['安芸津沿岸道路']);
});
test('coastline road search refuses forbidden access and ferry/service ways',()=>{
 assert.equal(coast.eligible({highway:'secondary',motorcycle:'no'}),false);
 assert.equal(coast.eligible({highway:'primary',motorroad:'yes'}),false);
 assert.equal(coast.eligible({highway:'secondary',access:'private'}),false);
 assert.equal(coast.eligible({highway:'service'}),false);
 assert.equal(coast.eligible({highway:'secondary'}),true);
});
test('without actual coastline data no plausible sea route is invented',async()=>{
 const {start,goal}=fixture();
 await assert.rejects(coast.plan([start,goal],async()=>({ok:true,json:async()=>({elements:[]})})),/海岸線に近い走行道路/);
});
test('coastline query is based on actual OSM coastline, not a river hint',()=>{
 const {start,goal}=fixture(),q=coast.requestQL(start,goal);
 assert.match(q,/natural"="coastline/);
 assert.match(coast.roadQL([[34.3,132.7]]),/around:1900/);
 assert.doesNotMatch(q,/estimated_river_class/);
});
test('PWA loads the offline coast corridor before app and caches static reference data',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
 const coastScript=html.match(/src="(\.\/coast-corridor\.js\?v=[^"]+)"/)[1],appScript=html.match(/src="(\.\/app\.js\?v=[^"]+)"/)[1];assert.ok(html.indexOf(coastScript)<html.indexOf(appScript));assert.ok(sw.includes(coastScript)&&sw.includes(appScript));
 assert.match(sw,/data\/japan_coast_reference\.json/);
 assert.match(sw,/bnavi-pc-pwa-[^'\s]+/);
 assert.match(app,/BNaviCoastCorridor\.scoreTrack\(baseline\.track\.points,coastData\)/);
});
test('coast mode never asks permission for distance detour or calls public Overpass',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 const start=app.indexOf('   else if(p.coast){'),end=app.indexOf('   else await calculatePublicRoute(points,version);',start);
 const branch=app.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(branch,/const baseline=await BNaviPublicBrouter\.query\(points/);
 assert.doesNotMatch(branch,/window\.confirm|BNaviCoastRoute\.plan\(/);
 assert.match(branch,/await calculatePublicRoute\(selectedPoints,version,coastPlan,selected\)/);
});
test('coast spine: detect an out-and-back spur at an auto waypoint',()=>{
 const track=[[34.3,132.7],[34.3,132.702],[34.301,132.704],[34.3025,132.704],[34.301,132.704],[34.301,132.707],[34.301,132.71]];
 const points=[track[0],track[3],track.at(-1)];
 assert.deepEqual(coast.spurWaypointIndices(track,points),[1]);
 assert.deepEqual(coast.spurWaypointIndices(track,[track[0],[34.301,132.707],track.at(-1)]),[]);
});
test('coast spine: no false twig for a straight route',()=>{
 const track=[[34.3,132.7],[34.3,132.702],[34.3,132.704],[34.3,132.706],[34.3,132.708]];
 assert.deepEqual(coast.spurWaypointIndices(track,[track[0],track[2],track.at(-1)]),[]);
});
test('spurs are removed through BRouter re-query, never by cutting GPX geometry',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 assert.match(app,/BNaviCoastRoute\.spurWaypointIndices\(result\.track\.points,routedPoints\)/);
 assert.match(app,/const candidate=await BNaviPublicBrouter\.query\(candidatePoints/);
 assert.match(app,/routedPoints=candidatePoints/);
 assert.match(app,/if\(coastPlan&&/);
});

test('coastal-spine validator accepts the same road with a short via spur removed',()=>{
 const original=[];
 for(let i=0;i<=20;i++){
  original.push([34.3,132.70+i*.001]);
  if(i===10)original.push([34.302,132.71],[34.3,132.71]);
 }
 const candidate=original.filter(p=>p[0]===34.3);
 assert.equal(coast.preservesCoastalSpine(original,candidate,[34.302,132.71]),true);
});
test('coastal-spine validator refuses a different inland corridor',()=>{
 const original=Array.from({length:31},(_,i)=>[34.3,132.7+i*.002]);
 const inland=Array.from({length:31},(_,i)=>[34.32,132.7+i*.002]);
 assert.equal(coast.preservesCoastalSpine(original,inland,[34.3,132.73]),false);
});
test('all tuning styles use the same road-level automatic waypoint comparisons',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 assert.match(app,/BNaviCoastRoute\.preservesCoastalSpine\(result\.track\.points,candidate\.track\.points,removedAnchor\)/);
 assert.match(app,/const candidate=await BNaviPublicBrouter\.query\(candidatePoints/);
 assert.match(app,/if\(coastPlan&&/);
});

test('public Overpass HTTP 502 switches to another host and preserves coastline via calculation',async()=>{
 const {start,goal,elements}=fixture();let requests=0,failures=0,hosts=[];
 const fake=async(url,options)=>{
  requests++;hosts.push(new URL(url).hostname);
  if(url.includes('private.coffee')&&requests===1){failures++;return {ok:false,status:502};}
  const query=options.body.get('data');
  return {ok:true,json:async()=>({elements:query.includes('natural')?
   elements.filter(e=>e.tags.natural==='coastline'):
   elements.filter(e=>e.tags.highway)})};
 };
 const plan=await freshCoast().plan([start,goal],fake);
 assert.equal(failures,1);
 assert.equal(plan.anchors.length,3);
 assert.ok(hosts.some(host=>host!=='overpass.private.coffee'));
});
test('all Overpass servers failing returns an identifiable sea-data error',async()=>{
 const a=[35.1,135.1],b=[35.3,136.1];
 await assert.rejects(coast.plan([a,b],async()=>({ok:false,status:502})),/海沿い経由：海岸線の取得に失敗.*HTTP 502/);
});

test('nationwide coastline samples use small bounded windows instead of 50-km rectangles',()=>{
 const q=coast.requestQL([34.40,132.45],[33.95,132.35]);
 const boxes=[...q.matchAll(/coastline"\]\(([-0-9.,]+)\)/g)].map(x=>x[1].split(',').map(Number));
 assert.equal(boxes.length,3);
 for(const [south,west,north,east] of boxes){
  assert.ok(north-south<0.14,'coast query latitude window should be bounded');
  assert.ok(east-west<0.20,'coast query longitude window should be bounded');
 }
 assert.match(q,/timeout:13/);
});

test('HTML/XML 200 responses fail over without leaking JSON SyntaxError to users',async()=>{
 const {start,goal,elements}=fixture();
 let calls=0;
 const fake=async(url,options)=>{
  calls++;
  if(calls===1)return {ok:true,json:async()=>{throw new SyntaxError('Unexpected token <')}};
  const q=options.body.get('data');
  return {ok:true,json:async()=>({elements:q.includes('natural')?
   elements.filter(x=>x.tags.natural==='coastline'):
   elements.filter(x=>x.tags.highway)})};
 };
 const plan=await freshCoast().plan([start,goal],fake);
 assert.equal(plan.anchors.length,3);
 assert.ok(calls>=3);
});
test('previously successful coastal candidates can be reused without Overpass',async()=>{
 const {start,goal,elements}=fixture();
 const old=global.localStorage,storage=new Map();
 global.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
 try{
  const a=[start[0]+.001,start[1]+.001],b=[goal[0]+.001,goal[1]+.001];
  const first=await coast.plan([a,b],async(url,options)=>{
   const q=options.body.get('data');
   return {ok:true,json:async()=>({elements:q.includes('natural')?
    elements.filter(x=>x.tags.natural==='coastline'):
    elements.filter(x=>x.tags.highway)})};
  });
  assert.ok(storage.has('bnavi.coastAnchors.v1'));
  const second=await coast.plan([a,b],async()=>{throw Error('Offline')});
  assert.deepEqual(second.anchors,first.anchors);
 }finally{
  if(old===undefined)delete global.localStorage;else global.localStorage=old;
 }
});

test('manual coastal waypoints bypass all unavailable Overpass endpoints without removing user via',async()=>{
 const points=[[34.4,132.45],[34.3,132.7],[34.2,132.9]];
 let calls=0;
 const plan=await coast.plan(points,async()=>{calls++;throw Error('public Overpass offline')});
 assert.equal(calls,0);
 assert.equal(plan.manual,true);
 assert.deepEqual(plan.points,points);
 assert.deepEqual(plan.anchors,[]);
 const app=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','app.js'),'utf8');
 assert.match(app,/if\(coastPlan&&!coastPlan\.manual&&/);
});

test('offline coastal corridor scores GPX roads without public Overpass',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const coastal=require('../coast-corridor.js');
 const data=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','japan_coast_reference.json'),'utf8'));
 const track=[[34.39,132.45],[34.2,132.22],[34.13,132.18],[34.05,132.15],[33.97,132.11],[33.92,132.07]];
 const score=coastal.scoreTrack(track,data);
 assert.ok(score.coastalKm>20);
 assert.equal(score.classification,'coastal-corridor');
 assert.equal(coastal.preferAlternate(score,score),false);
});
test('automatic coast routing begins with BRouter and never invokes Overpass',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 const start=app.indexOf('   else if(p.coast){'),end=app.indexOf('   else await calculatePublicRoute(points,version);',start);
 const part=app.slice(start,end);
 assert.ok(start>=0&&end>start);
 assert.match(part,/const baseline=await BNaviPublicBrouter\.query\(points/);
 assert.match(part,/BNaviCoastCorridor\.scoreTrack\(baseline\.track\.points,coastData\)/);
 assert.doesNotMatch(part,/BNaviCoastRoute\.plan\(|window\.confirm\(/);
 assert.match(part,/await calculatePublicRoute\(selectedPoints,version,coastPlan,selected\)/);
});
