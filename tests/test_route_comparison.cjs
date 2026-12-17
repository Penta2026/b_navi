'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const C=require('../route-comparison.js');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
function sample(i=0,{start='34.40000,132.45000',goal='33.92000,132.07000',vehicle=1}={}){
 return {id:'compare-'+i,type:'normal',start,goal,vehicle,mode:i%3,preferences:{coast:i%2===0},
  customEnabled:false,via:[],tuning:null,biwakoBridge:false,
  sections:[{type:'road',points:[[34.4,132.45],[34.2-i*.001,132.24],[33.92,132.07]],gpx:'<?xml version="1.0"?><gpx/>'}],
  distanceKm:80+i,color:C.COLORS[i%C.COLORS.length]};
}
test('compare keeps up to five recent road results with the same S/G and vehicle',()=>{
 let list=[];
 for(let i=0;i<8;i++)list=C.insert(list,sample(i)).entries;
 assert.equal(list.length,5);
 assert.equal(list[0].id,'compare-3');
 assert.equal(list.at(-1).id,'compare-7');
 list=C.insert(list,sample(8,{goal:'34.00000,133.20000'})).entries;
 assert.equal(list.length,1);
 assert.equal(list[0].id,'compare-8');
});
test('compare does not overwrite a repeated identical option and path',()=>{
 const x=sample(1),y={...sample(1),id:'new-result'};
 let list=C.insert([],x).entries;
 list=C.insert(list,y).entries;
 assert.equal(list.length,1);
 assert.equal(list[0].id,'new-result');
 list=C.insert(list,sample(2)).entries;
 assert.equal(list.length,2);
});
test('comparison visualization strips guidance and excludes walk or bridge reference lines',()=>{
 const x=sample(1),y=sample(2);
 x.sections.push({type:'bridge',points:[[34.3,132.2],[34.4,132.3]],gpx:'NEVER_RIDE'});
 const copied=JSON.stringify([x,y]);
 const paths=C.previewPaths([x,y],y.id,true);
 assert.equal(paths.length,1);
 assert.equal(paths[0].type,'compare');
 assert.ok(paths[0].dash);
 assert.equal('gpx' in paths[0],false);
 assert.equal('cues' in paths[0],false);
 assert.equal(JSON.stringify([x,y]),copied);
 assert.equal(C.previewPaths([x,y],null,false).length,2);
});
test('comparing non-road reference-only routes is refused',()=>{
 const x=sample(1);x.type='shimanami';
 assert.equal(C.insert([],x).entries.length,0);
 const y=sample(1);y.sections=[{type:'walk',points:[[34,132],[34.1,132.1]]}];
 assert.equal(C.insert([],y).entries.length,0);
});
test('distance comparison uses real route distances, not network calculation time',()=>{
 assert.equal(C.distanceDifference(78,78),'最短候補');
 assert.equal(C.distanceDifference(82,80),'+2.0 km（+3%）');
});
test('app records only successful calculated normal routes, not reroutes or imported GPX',()=>{
 assert.match(app,/if\(state\.routeType==='normal'&&state\.currentGpx&&state\.routes\.length\)rememberComparedRoute\(version\)/);
 assert.match(app,/if\(version===routePlanVersion\)rememberComparedRoute\(version\)/);
 assert.match(app,/function selectComparedRoute\(id\)/);
 assert.match(app,/routeView\('normal',selected\.sections,selected\.mainGpx,/);
 assert.match(app,/\{keepView:true\}\);\s*state\.biwakoBridgeActive=/);
 assert.match(app,/function clearRouteComparison\(\)/);
 assert.match(app,/routeComparisonActiveId=null;routeComparisonRecordedVersion=-1;/);
 assert.match(app,/Keep comparison history across full route clears/);
 assert.match(app,/document\.body\.classList\.contains\('free-ride-active'\)\?\[\]:window\.BNaviJourneyMode\?\.isDig\(\)\?[^\n]+:routeComparisonMapPaths\(\)/);
});
test('PWA loads comparison module before application and caches same build',()=>{
 const ver=html.match(/src="\.\/route-comparison\.js\?v=([^"]+)"/)[1],appVer=html.match(/src="\.\/app\.js\?v=([^"]+)"/)[1];
 assert.match(app,/BNAVI_RUNNING_VERSION='v\d+(?:-dev\d+(?:\.\d+)*)?'/);
 assert.ok(html.indexOf('route-comparison.js?v='+ver)<html.indexOf('app.js?v='+appVer));
 assert.match(sw,new RegExp('route-comparison\\.js\\?v='+ver));
 assert.ok(sw.includes('bnavi-pc-pwa-'+appVer));assert.ok(sw.includes('app.js?v='+appVer));
 assert.match(html,/id="route-compare-list"/);
 assert.match(html,/id="route-compare-overlay"/);
 assert.match(html,/id="route-compare-clear"/);
 assert.match(html,/id="route-compare-status"/);
 assert.match(html,/<details id="route-compare-panel" class="route-compare-panel">/);
 assert.match(html,/<summary class="route-compare-title">/);
 assert.match(html,/<span id="route-compare-count"/);
 assert.doesNotMatch(html,/<details id="route-compare-panel"[^>]+ open/);
 assert.doesNotMatch(html,/<div id="route-compare-panel" class="route-compare-panel" hidden>/);
});

test('large alternative previews are simplified without changing stored guidance geometry',()=>{
 const road=sample(1);
 road.sections[0].points=Array.from({length:9000},(_,i)=>[34.4-i*.00003,132.45-i*.00002]);
 const source=road.sections[0].points;
 const preview=C.previewPaths([road],'not-active',true);
 assert.equal(preview.length,1);
 assert.ok(preview[0].points.length<=1401,preview[0].points.length);
 assert.equal(source.length,9000);
 assert.deepEqual(preview[0].points[0],source[0]);
 assert.deepEqual(preview[0].points.at(-1),source.at(-1));
 assert.match(app,/sections\[0\]=\{\.\.\.sections\[0\],points:state\.gpsPoints\.map\(p=>p\.slice\(\)\)\}/);
});

test('touring purpose is clear without claiming shortest mode is absent',()=>{
 const purpose='バイクで走る道の景色や走り心地を楽しむために作られたツーリング向けナビ';
 assert.match(html,new RegExp(purpose));
 assert.match(html,/最短距離・最短時間での到着を保証するものではありません/);
 assert.match(html,/Google マップのナビ機能や市販のナビ/);
 for(const id of ['bnavi-purpose-short','bnavi-purpose-help','bnavi-purpose-details'])
  assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/id="route-compare-panel"/);
});
