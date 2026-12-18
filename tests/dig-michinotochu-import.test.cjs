const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const core=require('../gpx-itinerary-core.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const app=read('app.js'),transfer=read('gpx-transfer.js'),html=read('index.html');
const point=(name,lat,lon)=>({name,coords:[lat,lon]});
const base=point('出発地',34.3,132.4),goal=point('目的地',34.6,132.7),a=point('経由A',34.4,132.5),b=point('経由B',34.5,132.6);
const itinerary={start:base,goal,via:[a,b],points:[base,a,b,goal]};
test('normal itinerary retains original order, DIG transforms original goal into via1 and leaves every original via in order',()=>{
 const converted=core.toDig(itinerary);
 assert.deepEqual(converted,{base,via:[goal,a,b]});
 assert.deepEqual(itinerary.points,[base,a,b,goal]);
 assert.deepEqual(core.toDig({...itinerary,via:[]}),{base,via:[goal]});
 assert.throws(()=>core.toDig({...itinerary,via:Array(50).fill(a)}),/50件/);
 assert.throws(()=>core.toDig({...itinerary,goal:base}),/拠点と同じ/);
 assert.throws(()=>core.toDig({...itinerary,goal:point('不正',0,0)}),/座標/);
});
function setup(){
 const nodes={},storage=new Map(),labels=new Map(),window={},state={navActive:false,demoTimer:null,via:['34.8,132.9'],routeType:'normal',currentGpx:'guide-gpx',routes:[{points:[[34.3,132.4],[34.6,132.7]]}]};
 const $=id=>nodes[id]||={value:'',textContent:'',dataset:{},hidden:false,disabled:false,setAttribute(){},replaceChildren(){},addEventListener(k,f){this[k]=f}};
 $('start').value='34.8,132.8';$('goal').value='34.9,132.9';
 let calc=0,free=false;
 const ctx={BNaviDigCompare:require('../dig-compare.js'),BNaviRouteTuning:require('../route-tuning.js'),$,state,window,document:{body:{classList:{toggle(){}}},querySelector:$},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},parsePoint:s=>s.split(',').map(Number),fmt:p=>p.map(n=>n.toFixed(6)).join(','),rememberPlaceLabel:(k,v)=>labels.set(k,v),freeRideInProgress:()=>free,restoringOffline:false,offlineSaveTimer:null,setMessage(){},persist(){},updatePointSummaries(){},renderVia(){},refreshMap(){},fitMarkers(){},syncNavigationButtons(){},setPick(){},calculate(){calc++}};
 window.BNaviGpxItinerary=core;
 vm.runInNewContext(app.slice(app.indexOf("let journeyMode='guide'"),app.indexOf('function bindAppUpdater()'))+';bindJourneyMode()',ctx);
 return {window,$,state,storage,labels,ctx,calc:()=>calc,free:x=>free=x};
}
test('DIG mode installs all points, returns to base, preserves profile and guide draft, persists without route search',()=>{
 const {window,$,state,storage,labels,calc}=setup(),api=window.BNaviJourneyMode;
 assert.throws(()=>api.applyMichiDigItinerary(itinerary),/ディグモード/);
 $('journey-mode-toggle').click();
 $('dig-vehicle').value='2';$('dig-style').value='luxury';
 assert.equal(api.applyMichiDigItinerary(itinerary),3);
 assert.equal($('start').value,'34.300000,132.400000');
 assert.equal($('goal').value,$('start').value);
 assert.equal(JSON.stringify(api.getPoints()),JSON.stringify([base.coords,goal.coords,a.coords,b.coords,base.coords]));
 assert.equal(labels.get('34.600000,132.700000'),'目的地');
 assert.equal(JSON.parse(storage.get('bnavi.dig-draft.v1')).via.length,3);
 assert.equal($('dig-vehicle').value,'2');assert.equal($('dig-style').value,'luxury');
 assert.equal(state.routeType,null);assert.equal(calc(),0);
 $('journey-mode-toggle').click();
 assert.equal($('start').value,'34.8,132.8');assert.equal($('goal').value,'34.9,132.9');assert.equal(state.currentGpx,'guide-gpx');
 $('journey-mode-toggle').click();assert.equal(JSON.stringify(api.getPoints()),JSON.stringify([base.coords,goal.coords,a.coords,b.coords,base.coords]));
});
test('invalid or active import cannot replace the current DIG points',()=>{
 const {window,$,state,free}=setup(),api=window.BNaviJourneyMode;
 $('journey-mode-toggle').click();api.applyMichiDigItinerary(itinerary);
 const before=JSON.stringify(api.getPoints());
 for(const key of ['navActive','navPaused','finishing','rerouting','demoTimer','digDemo']){
  state[key]=true;assert.throws(()=>api.applyMichiDigItinerary({...itinerary,via:[]}),/終了して/);state[key]=false;
 }
 free(true);assert.throws(()=>api.applyMichiDigItinerary(itinerary),/終了して/);free(false);
 assert.throws(()=>api.applyMichiDigItinerary({...itinerary,goal:base}),/拠点と同じ/);
 assert.equal(JSON.stringify(api.getPoints()),before);
});
test('DIG clipboard entry and fallback live in the visible DIG panel, use designated GPX only and do not calculate',()=>{
 const digUI=html.slice(html.indexOf('id="dig-candidate-panel"'),html.indexOf('id="guide-result-panel"'));
 for(const id of ['dig-import-michinotochu','dig-gpx-paste-panel','dig-gpx-paste-import','dig-gpx-paste-text'])assert.ok(digUI.includes('id="'+id+'"'));
 assert.match(transfer,/ingestFile\(file,true,true\)/);
 assert.match(transfer,/creator'\)==='MichiNoTochu'/);
 assert.match(transfer,/return window\.BNaviJourneyMode\.applyMichiDigItinerary\(itinerary\)/);
 assert.match(transfer,/if\(itinerary\)\{applyItinerary\(itinerary,file\.name\|\|'GPX'\);return;\}/);
});
test('clipboard and manual fallback actually import the same GPX via DIG and never invoke guide routing',async()=>{
 const {window,$,ctx}=setup(),api=window.BNaviJourneyMode;
 $('journey-mode-toggle').click();
 const raw='<?xml version="1.0"?><gpx creator="MichiNoTochu"><rte><name>BNAV-ITINERARY-1</name></rte></gpx>';
 const children=itinerary.points.map(p=>({localName:'rtept',children:[{localName:'name',textContent:p.name}],getAttribute:k=>String(p.coords[k==='lat'?0:1]),getElementsByTagNameNS:()=>[]}));
 const route={children:[{localName:'name',textContent:'BNAV-ITINERARY-1'},...children]};
 const doc={documentElement:{localName:'gpx',getAttribute:()=> 'MichiNoTochu'},getElementsByTagName:()=>[],getElementsByTagNameNS:(_ns,tag)=>tag==='rte'?[route]:[]};
 class File{constructor(parts,name){this.raw=parts.join('');this.name=name;this.size=this.raw.length}async text(){return this.raw}}
 class DOMParser{parseFromString(){return doc}}
 let denied=false;
 Object.assign(ctx,{File,DOMParser,URLSearchParams,location:{search:''},navigator:{clipboard:{readText:async()=>{if(denied)throw Error('blocked');return raw}}},BNaviGpxItinerary:core});
 ctx.document.getElementById=$;
 // Input events and click callbacks are the actual gpx-transfer.js handlers.
 vm.runInNewContext(transfer,ctx);
 await $('dig-import-michinotochu').click();
 assert.equal(JSON.stringify(api.getPoints()),JSON.stringify([base.coords,goal.coords,a.coords,b.coords,base.coords]));
 assert.match($('dig-gpx-import-status').textContent,/経由地3件/);
 denied=true;await $('dig-import-michinotochu').click();assert.equal($('dig-gpx-paste-panel').open,true);
 $('dig-gpx-paste-text').value=raw;await $('dig-gpx-paste-import').click();
 assert.equal($('dig-gpx-paste-panel').open,false);
 assert.equal($('dig-gpx-paste-text').value,'');
 assert.equal(JSON.stringify(api.getPoints()),JSON.stringify([base.coords,goal.coords,a.coords,b.coords,base.coords]));
});
