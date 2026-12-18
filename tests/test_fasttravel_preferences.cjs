'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const tuning=require('../route-tuning.js'),client=require('../public-brouter-client.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const fast=read('profiles/bn_big_fasttravel_priority.brf'),general=read('profiles/bn_big_general.brf');
const prefs=(opt)=>({preferences:{view:'normal',ride:'normal',backroad:false,coast:false,...opt}});
const numberFor=(src,name)=>{
 const needle='  switch highway='+name+' ';
 const start=src.indexOf('assign fasttravel_road_penalty =');
 const end=src.indexOf('assign costfactor =',start);
 assert.ok(start>=0&&end>start,'fasttravel road penalty section');
 const row=src.slice(start,end).split('\n').find(x=>x.startsWith(needle));
 assert.ok(row,'missing penalty '+name);
 return Number(row.slice(needle.length).trim());
};
test('No extra preference preserves byte-exact original fasttravel BRouter BRF and profile name',()=>{
 assert.equal(tuning.tuneProfile(fast,null,2,3),fast);
 assert.equal(tuning.tuneProfile(fast,prefs({}),2,3),fast);
 assert.equal(client.profileName(2,3),'bn_big_fasttravel_priority');
});
test('coast plus backroad plus cruise are really combined in the FAST kinematic BRF',()=>{
 const compiled=tuning.tuneProfile(fast,prefs({coast:true,backroad:true,ride:'cruise'}),2,3);
 assert.match(compiled,/assign fasttravel_water_hint_bias =/);
 assert.match(compiled,/switch estimated_river_class=6 0/);
 assert.match(compiled,/add fasttravel_water_hint_bias\n  add town_penalty/);
 assert.ok(numberFor(compiled,'trunk|trunk_link')>numberFor(fast,'trunk|trunk_link'));
 assert.ok(numberFor(compiled,'unclassified')<numberFor(fast,'unclassified')+.12);
 assert.equal(compiled.includes('assign fasttravel_green_hint_bias'),false);
 assert.equal(compiled.includes('---model:btools.router.KinematicModel'),true);
});
test('view scenic and distance remain independent, both retaining original motorway/toll access conditions',()=>{
 const scenic=tuning.tuneProfile(fast,prefs({coast:true,view:'scenic'}),2,3);
 const distance=tuning.tuneProfile(fast,prefs({view:'distance'}),2,3);
 assert.match(scenic,/assign fasttravel_green_hint_bias =/);
 assert.match(scenic,/assign fasttravel_water_hint_bias =/);
 assert.doesNotMatch(distance,/fasttravel_green_hint_bias|fasttravel_water_hint_bias/);
 assert.ok(numberFor(distance,'unclassified')<numberFor(fast,'unclassified'));
 for(const x of [scenic,distance]){
  assert.match(x,/assign avoid_toll\s+= false/);
  assert.match(x,/assign avoid_motorways\s+= false/);
  assert.match(x,/switch highway=motorway\|motorway_link 0/);
  assert.match(x,/else if is_avoided_toll_road then 10000/);
  assert.match(x,/else if is_avoided_motorway then 10/);
  assert.match(x,/---context:node/);
  assert.match(x,/assign maxspeed =/);
 }
 assert.throws(()=>tuning.tuneProfile(general,prefs({coast:true}),2,3),/専用/);
 assert.throws(()=>tuning.tuneProfile(fast,prefs({coast:true}),1,3),/専用/);
});
test('Default fasttravel uses car-fast without upload; explicit fastwater uses existing custom profile',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const bodies=[],requests=[];
 const fetchMock=async (url,options={})=>{
  const s=String(url);
  if(s.endsWith('.brf'))return{ok:true,text:async()=>fast};
  if(s.endsWith('/profile')){bodies.push(options.body);return{ok:true,text:async()=>JSON.stringify({profileId:'custom_fast_opts_'+bodies.length})};}
  if(s.startsWith('https://brouter.de/brouter?')){requests.push(new URL(s));return{ok:true,json:async()=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:[[132.46,34.39],[132.47,34.40]]},properties:{voicehints:[]}}]})};}
  throw Error(s);
 };
 const points=[[34.39,132.46],[34.40,132.47]];
 await client.query(points,2,3,fetchMock);
 await client.query(points,2,3,fetchMock,null,prefs({coast:true,backroad:true,ride:'cruise'}));
 assert.equal(bodies.length,1);
 assert.match(bodies[0],/fasttravel_water_hint_bias/);
 assert.match(bodies[0],/---model:btools.router.KinematicModel/);
 assert.equal(requests.length,2);
 assert.equal(requests[0].searchParams.get('profile'),'car-fast');
 assert.match(requests[1].searchParams.get('profile'),/^custom_/);
});
test('Fasttravel UI forces defaults and bypasses extra tuning, preserving 125cc motorway protection',()=>{
 const app=read('app.js'),html=read('index.html'),sw=read('sw.js');
 assert.match(app,/function preferencesActive\(\)\{return !customEnabled&&selectedBaseMode\(\)<=2;\}/);
 assert.match(app,/const useExtraPreferences=wantsOptions&&usePublicBrouter\(\)&&!isFast;/);
 assert.match(app,/state\.activeRouteTuning=isFast\?null:useExtraPreferences/);
 assert.match(html,/126cc以上のファストトラベルでは追加オプションを自動で標準に戻し/);
 assert.match(html,/id="fasttravel-standard-note"[^>]+hidden/);
 assert.match(sw,/bnavi-pc-pwa-[^'\s]+/);
 const moped=tuning.tuneProfile(read('profiles/bn_125_general.brf'),prefs({coast:true,backroad:true}),1,1);
 assert.match(moped,/switch toll=yes 10000/);
 assert.match(moped,/switch highway=motorway 10000/);
});
test('Actual UI helpers clear every option, including persisted leftovers, only on FAST',()=>{
 const app=read('app.js');
 const els={mode:{value:'1'},vehicle:{value:'2'}};
 const $=id=>els[id]??(els[id]={});
 const defaults=tuning.normalizePreferences(null);
 const options={view:'scenic',ride:'cruise',cruiseWidth:'two',backroad:true,coast:true,signalUltra:true};
 const ctx={BNaviRouteTuning:tuning,$,document:{querySelectorAll:()=>[],getElementById:()=>null},MODES:[['a','b','c'],['a','b','c'],['a','b','c','fast']]};
 const code=app.slice(app.indexOf('function selectedBaseMode()'),app.indexOf('function preferenceSummary()'));
 vm.runInNewContext('let customEnabled=false,routePreferences=null,biwakoBridgeSelected=false;'+code+
  ';this.setPrefs=p=>routePreferences=p;this.raw=()=>routePreferences;this.current=currentPreferences;this.update=updateCustomRouteUI;this.active=preferencesActive;',ctx);
 ctx.setPrefs(options);ctx.update();
 assert.deepEqual(ctx.current(),options);assert.equal($('custom-route-panel').hidden,false);
 $('mode').value='3';
 assert.deepEqual(ctx.current(),defaults,'before UI refresh no stale preferences escape');
 ctx.update();
 assert.deepEqual(ctx.raw(),defaults);assert.equal(ctx.active(),false);
 assert.equal($('custom-route-panel').hidden,true);assert.equal($('fasttravel-standard-note').hidden,false);
 for(const id of ['route-backroad','route-coast','route-signal-ultra'])assert.equal($(id).checked,false);
 assert.equal($('cruise-width-select').value,'standard');
 $('mode').value='1';ctx.update();
 assert.deepEqual(ctx.raw(),defaults);assert.equal($('custom-route-panel').hidden,false);
 assert.equal($('fasttravel-standard-note').hidden,true);
 ctx.setPrefs(options);ctx.update();assert.deepEqual(ctx.current(),options);
});
