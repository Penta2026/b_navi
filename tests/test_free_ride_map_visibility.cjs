'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('free ride hides rendered guidance geometry without clearing planned routes or S/G',()=>{
 const a=read('app.js');
 const vm=require('node:vm'),body=a.slice(a.indexOf('function refreshMap(){'),a.indexOf('function persist(){'));
 const routes=[{type:'road',points:[[1,2],[3,4]]}],markers=[{symbol:'S'},{symbol:'G'}];let free=true,shown;
 const ctx={window:{BNaviJourneyMode:{isDig:()=>false}},document:{body:{classList:{contains:()=>free}}},state:{routes,location:null},routeComparisonMapPaths:()=>routes,getMarkers:()=>markers,map:{setData:(...args)=>shown=args}};
 vm.runInNewContext(body+';refreshMap()',ctx);assert.equal(shown[0].length,0);assert.equal(shown[1],markers);assert.equal(ctx.state.routes,routes);
 free=false;vm.runInNewContext('refreshMap()',ctx);assert.equal(shown[0],routes);
 const markerBody=a.slice(a.indexOf('function getMarkers(){'),a.indexOf('window.BNaviCanBrowseExploration='));
 const markerCtx={window:{BNaviJourneyMode:{isDig:()=>false}},state:{via:[]},inputPoint:id=>id==='start'?[34,132]:[35,133]};
 const actual=vm.runInNewContext(markerBody+';getMarkers()',markerCtx);
 assert.equal(actual.map(x=>x.symbol).join(','),'S,G');
});
test('free ride hides the line immediately and restores it on end, not on each GPS fix',()=>{
 const r=read('ride-radar.js');
 assert.match(r,/document\.body\.classList\.add\('free-ride-active'\);\s*refreshMap\(\)/);
 assert.match(r,/document\.body\.classList\.remove\('free-ride-active'\);mode='off';\s*if\(wasFree\)refreshMap\(\)/);
 assert.match(r,/if\(wasFree\)window\.BNaviTrack\?\.stop\(\)/);
 assert.doesNotMatch(r,/state\.routes\s*=\s*\[\]/);
});
