'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const tune=require('../route-tuning.js'),client=require('../public-brouter-client.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const modes=['beginner','general','explore'],vehicles=['50','125','big'];
const immutable=s=>{
 const begin=s.indexOf('assign costfactor\n'),end=s.indexOf('    max 1.01',begin);
 return s.slice(begin,end).replace(/^.*?\n/,'');
};
test('the two independent switches are saved and normalized without forcing the other OFF',()=>{
 assert.deepEqual(tune.normalizePreferences({view:'distance',ride:'cruise',backroad:true,coast:true}),
  {view:'distance',ride:'cruise',cruiseWidth:'standard',backroad:true,coast:true,signalUltra:false});
 assert.equal(tune.normalizePreferences({backroad:true}).coast,false);
 assert.equal(tune.normalizePreferences({}).signalUltra,false);
 assert.equal(tune.normalizePreferences({signalUltra:true}).signalUltra,true);
 assert.notEqual(tune.key({preferences:{signalUltra:true}},1),tune.key({preferences:{signalUltra:false}},1));
 assert.equal(tune.normalizePreferences({coast:true}).backroad,false);
 assert.deepEqual(tune.normalizePreferences({view:'scenic'}),{view:'scenic',ride:'normal',cruiseWidth:'standard',backroad:false,coast:false,signalUltra:false});
 assert.notEqual(tune.key({preferences:{backroad:true,coast:true}},1),
                 tune.key({preferences:{backroad:true,coast:false}},1));
 assert.notEqual(tune.key({preferences:{backroad:false,coast:true}},1),
                 tune.key({preferences:{backroad:true,coast:true}},1));
});
test('coast relies on shoreline waypoints, never inland river attraction',()=>{
 const base=read('profiles/bn_125_general.brf');
 const normal=tune.tuneProfile(base,{preferences:{view:'distance',ride:'cruise',backroad:true,coast:false}},1,1);
 const coast=tune.tuneProfile(base,{preferences:{view:'distance',ride:'cruise',backroad:true,coast:true}},1,1);
 const scenicCoast=tune.tuneProfile(base,{preferences:{view:'scenic',ride:'cruise',backroad:true,coast:true}},1,1);
 assert.doesNotMatch(coast,/additive_coastal_water_bias/);
 assert.doesNotMatch(scenicCoast,/additive_coastal_water_bias/);
 assert.doesNotMatch(scenicCoast,/switch estimated_river_class=[3-6] -/);
 assert.match(scenicCoast,/assign additive_scenic_bias/);
 assert.equal(immutable(normal),immutable(coast));
 assert.match(normal,/switch highway=traffic_signals 180\\.000/);
 assert.match(coast,/switch highway=traffic_signals 180\\.000/);
 assert.match(coast,/switch access=no\\|private 10000/);
 assert.match(coast,/switch motorcycle=no\\|private 10000/);
 assert.match(coast,/switch toll=yes 10000/);
});
test('all vehicle classes and basic modes preserve routing legal gates with waterfront+backroad enabled',()=>{
 for(let v=0;v<3;v++)for(let m=0;m<3;m++){
  const base=read('profiles/bn_'+vehicles[v]+'_'+modes[m]+'.brf');
  const plain=tune.tuneProfile(base,{preferences:{view:'normal',ride:'normal',backroad:false,coast:false}},v,m);
  const both=tune.tuneProfile(base,{preferences:{view:'scenic',ride:'cruise',backroad:true,coast:true}},v,m);
  assert.equal(immutable(both),immutable(base));
  assert.doesNotMatch(both,/assign additive_coastal_water_bias/);
  assert.match(both,/assign additive_scenic_bias/);
  assert.ok(both.includes('switch highway=traffic_signals '+(m===0?'120':'180')+'.000'));
  const ultra=tune.tuneProfile(base,{preferences:{view:'scenic',ride:'cruise',backroad:true,coast:true,signalUltra:true}},v,m);
  assert.match(ultra,/switch highway=traffic_signals 850\\.000/);
  assert.equal(immutable(ultra),immutable(base));
  assert.match(both,/switch highway=footway\|pedestrian\|steps\|bridleway\|construction\|proposed\|abandoned 10000|switch highway=footway\|pedestrian\|cycleway\|steps\|path\|bridleway\|construction\|proposed\|abandoned 10000/);
  assert.doesNotMatch(plain,/additive_coastal_water_bias/);
 }
});
test('the UI exposes two separately toggleable checkboxes and explicitly does not claim verified coast views',()=>{
 const html=read('index.html'),app=read('app.js'),sw=read('sw.js'),css=read('style.css');
 assert.equal((html.match(/id="route-backroad"/g)||[]).length,1);
 assert.equal((html.match(/id="route-coast"/g)||[]).length,1);
 assert.equal((html.match(/id="route-signal-ultra"/g)||[]).length,1);
 assert.match(html,/id="route-special-options"|class="route-special-options"/);
 assert.match(html,/OSMの実際の海岸線近くにある道路を探し/);
 assert.match(app,/\$\('route-backroad'\)\.checked=p\.backroad/);
 assert.match(app,/\$\('route-coast'\)\.checked=p\.coast/);
 assert.match(app,/coast:\$\('route-coast'\)\.checked/);
 assert.match(app,/backroad:\$\('route-backroad'\)\.checked/);
 assert.match(app,/routePreferences:currentPreferences\(\)/);
 assert.match(app,/backroad:x\?\.backroad===true,coast:x\?\.coast===true,signalUltra:x\?\.signalUltra===true/);
 assert.match(app,/signalUltra:\$\('route-signal-ultra'\)\.checked/);
 assert.match(app,/\|\|p\.signalUltra/);
 assert.match(app,/const nonDefaultOptions=[^\n]*\|\|p\.coast/);
 assert.match(css,/\.route-special-options\{display:grid/);
 assert.match(sw,/bnavi-pc-pwa-20261208-coast-outage-choice-v33/);
});
test('BRouter receives two different complete profiles for coastline proxy ON/OFF and does not accidentally share one',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 let uploads=0;const bodies=[];
 const fetcher=async(url,options={})=>{
  const s=String(url);
  if(s.endsWith('.brf'))return{ok:true,text:async()=>read('profiles/bn_125_general.brf')};
  if(s.endsWith('/profile')){uploads++;bodies.push(options.body);return{ok:true,text:async()=>JSON.stringify({profileId:'custom_coast_test_'+uploads})};}
  if(s.startsWith('https://brouter.de/brouter?'))return{ok:true,json:async()=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:[[132.45,34.4],[132.46,34.41]]},properties:{voicehints:[]}}]})};
  throw Error(s);
 };
 const points=[[34.4,132.45],[34.41,132.46]];
 const a={preferences:{view:'distance',ride:'cruise',backroad:true,coast:false}};
 const b={preferences:{view:'distance',ride:'cruise',backroad:true,coast:true}};
 await client.query(points,1,1,fetcher,null,a);
 await client.query(points,1,1,fetcher,null,b);
 await client.query(points,1,1,fetcher,null,a);
 assert.equal(uploads,2);
 assert.notEqual(bodies[0],bodies[1]);
 assert.doesNotMatch(bodies[0],/additive_coastal_water_bias/);
 assert.doesNotMatch(bodies[1],/additive_coastal_water_bias/);
});

test('smart routing is default and ultra is explicit for all vehicle classes',()=>{
 for(let v=0;v<3;v++){
  const base=read('profiles/bn_'+vehicles[v]+'_beginner.brf');
  for(const view of ['normal','distance','scenic']){
   for(const ride of ['normal','efficient']){
    const coast=tune.tuneProfile(base,{preferences:{view,ride,coast:true}},v,0);
    const inland=tune.tuneProfile(base,{preferences:{view,ride,coast:false}},v,0);
    assert.match(coast,/switch highway=traffic_signals 120\.000/);
    assert.match(inland,/switch highway=traffic_signals 120\.000/);
    const ultra=tune.tuneProfile(base,{preferences:{view,ride,coast:true,signalUltra:true}},v,0);
    assert.match(ultra,/switch highway=traffic_signals 850\.000/);
    assert.match(coast,/switch motorcycle=no\|private 10000/);
    assert.match(coast,/switch motorroad=yes 10000/);
   }
  }
 }
});
