'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const refresh=fs.readFileSync(path.join(root,'refresh.html'),'utf8');
const corridor=require('../coast-corridor.js');
const data=require('../data/japan_coast_reference.json');
const build=html.match(/src="\.\/app\.js\?v=([^"]+)"/)[1];
const coastBuild=html.match(/src="\.\/coast-corridor\.js\?v=([^"]+)"/)[1];

function coastBranch(){
 const first=app.indexOf('   else if(p.coast){');
 const last=app.indexOf('   else await calculatePublicRoute(points,version);',first);
 assert.ok(first>0&&last>first);
 return app.slice(first,last).replace('   else if(p.coast){','   if(p.coast){');
}
async function runWith({offlineCoast=false}={}){
 const road=[[34.39,132.45],[34.2,132.22],[34.13,132.18],[34.05,132.15],[33.97,132.11],[33.92,132.07]];
 const calls={brouter:0,overpass:0,shown:0,precomputed:null};
 const points=[road[0],road.at(-1)];
 const c={...corridor,load:async()=>{if(offlineCoast)throw Error('static reference unavailable');return data}};
 const brouter={query:async()=>{calls.brouter++;return {track:{points:road,cues:[]},profile:'test',gpx:'mock',elapsedMs:10}}};
 const fn=new Function('p','points','BNaviCoastCorridor','BNaviPublicBrouter',
 'BNaviCoastRoute','BNaviRideLogic','state','fetch','setMessage','version','routePlanVersion',
 'calculatePublicRoute','$','return (async()=>{'+coastBranch()+'})()');
 await fn({coast:true},points,c,brouter,{bundledPlan:()=>null},{distanceToPolyline:()=>0},
 {activeRoutingMode:1,activeRouteTuning:null},async()=>{calls.overpass++;throw Error('Overpass was queried')},
 ()=>{},1,1,async(...args)=>{calls.shown++;calls.precomputed=args[3]},()=>({value:'2'}));
 return calls;
}
test('running build is distinguishable from old app and the new app has a safe refresh button',()=>{
 assert.match(html,/id="bnavi-runtime-build"/);
 assert.match(html,/id="bnavi-refresh-app"/);
 assert.match(app,/BNAVI_RUNNING_VERSION='v\d+(?:-dev\d+(?:\.\d+)*)?'/);
 assert.match(app,/bnavi_runtime_build|bnavi-runtime-build/);
 assert.match(app,/caches\.keys\(\)/);
 assert.match(app,/startsWith\('bnavi-pc-pwa-'\)/);
 assert.doesNotMatch(app,/caches\.delete\('bnavi-gpx-inbox'/);
 assert.ok(html.indexOf('coast-corridor.js?v='+coastBuild)<html.indexOf('app.js?v='+build));
 assert.ok(sw.includes('bnavi-pc-pwa-'+build));assert.ok(sw.includes('coast-corridor.js?v='+coastBuild));assert.ok(sw.includes('app.js?v='+build));
});
test('standalone refresh URL is independent of previous app and leaves user data intact',()=>{
 assert.match(refresh,/bnavi_build/);
 assert.match(refresh,/bnavi-pc-pwa-/);
 assert.match(refresh,/getRegistration\('\.\/'\)/);
 assert.doesNotMatch(refresh,/indexedDB\.deleteDatabase|localStorage\.clear\(/);
 assert.doesNotMatch(refresh,/bnavi-gpx-inbox.*delete/);
});
test('coast route starts from BRouter and does not require public Overpass or an outage confirm',async()=>{
 const branch=coastBranch();
 assert.match(branch,/const baseline=await BNaviPublicBrouter\.query\(points/);
 assert.doesNotMatch(branch,/BNaviCoastRoute\.plan\(|window\.confirm\(/);
 const calls=await runWith();
 assert.equal(calls.brouter,1);
 assert.equal(calls.overpass,0);
 assert.equal(calls.shown,1);
 assert.equal(calls.precomputed.profile,'test');
});
test('when local coastline file fails, BRouter route is still displayed',async()=>{
 const calls=await runWith({offlineCoast:true});
 assert.equal(calls.brouter,1);
 assert.equal(calls.shown,1);
 assert.equal(calls.overpass,0);
});
test('coastal scoring is a coarse estimate, never promises a sea view',()=>{
 const result=corridor.scoreTrack([[34.39,132.45],[34.2,132.22],[34.13,132.18],[34.05,132.15]],data);
 assert.ok(result.coastalKm>0);
 assert.ok(result.fraction<=1);
 assert.equal(corridor.preferAlternate(result,result),false);
});

test('runtime updater is initialized after the version constant, before preferences bind',()=>{
 const versionAt=app.indexOf("const BNAVI_RUNNING_VERSION=");
 const updaterAt=app.indexOf('function bindAppUpdater(){');
 const callAt=app.lastIndexOf('bindAppUpdater();');
 const bindPrefAt=app.lastIndexOf('bindRoutePreferenceToggle();');
 assert.ok(versionAt>=0&&updaterAt>versionAt&&callAt>updaterAt&&bindPrefAt>callAt,
  'build constant must exist before executing updater and before binding option controls');
 assert.equal((app.match(/bindAppUpdater\(\);/g)||[]).length,1);
 assert.match(html,/id="route-preference-toggle"/);
 assert.match(html,/id="route-preference-body"/);
});

test('confirmed full route clear resets active preferences, current tuning and stored default',()=>{
 const start=app.indexOf('async function clearFullRoutePlan(){');
 const end=app.indexOf('function bindFullRouteClear(){',start);
 assert.ok(start>=0&&end>start);
 const body=app.slice(start,end);
 for(const needle of [
  "routePreferences=BNaviRouteTuning.normalizePreferences(null)",
  "biwakoBridgeSelected=false",
  "customEnabled=false",
  "tuningByVehicle[vehicle]=BNaviRouteTuning.normalize(null,vehicle)",
  "storeTuning()",
  "updateTuningUI()",
  "updateCustomRouteUI()",
  "updatePolicy()",
  "persist()"
 ])assert.ok(body.includes(needle),'missing option reset: '+needle);
 assert.match(body,/const optionBody=\$\('route-preference-body'\)/);
 assert.match(app,/function hasSelectedRouteOptions\(\)/);
 assert.match(html,/id="clear-route-plan"/);
 assert.match(html,/追加オプションを初期化/);
 assert.match(html,/名前付き設定/);
 assert.ok(!body.includes('persistPresets('));
 assert.ok(!body.includes('BNaviMyRouteLibrary.drop('));
});
