/* Isolated synthetic demo. Never imports app.js, routing, tracking or GPX. */
'use strict';
const $=id=>document.getElementById(id),J=BNaviLaneJunction,D=BNaviLaneData,P=BNaviLanePanel;
const o=[34.525,133.025],p=(n,e=0)=>[o[0]+n/111195,o[1]+e/(111320*Math.cos(o[0]*Math.PI/180))],key=D.key(o);
const arm=(id,n,e)=>({id,nodeId:'demo1',wayId:'w'+id,connected:true,highway:'primary',direction:'both',travelDirection:'forward',points:[o,p(n,e)],tags:{oneway:'yes',lanes:'4','turn:lanes':'left|through|through;right|right','change:lanes':'no|not_left|yes|yes'},hasLaneData:true});
const junction={id:'demo1',point:o,source:'OSM',topologyVerified:true,signal:true,arms:[arm('s',-100,0),arm('n',100,0),arm('e',0,100)],restrictionCoverage:'partial'};
const store=BNaviLaneLocalStore.createStore({getRoot:async()=> (await navigator.storage.getDirectory()).getDirectoryHandle('BNaviLaneSyntheticDemo',{create:true})});
let ctrl=null,snapshot=null,points=null,routeKey=0,pending=null,busy=false;
function controls(on){for(const id of ['distance','tick','stop'])$(id).disabled=!on;for(const id of ['install','start','vehicle','maneuver'])$(id).disabled=on;}
async function install(){
 $('install').disabled=true;$('start').disabled=true;
 try{
 const dataAt=new Date().toISOString().replace(/\.\d{3}Z$/,'Z'),version='demo-'+crypto.randomUUID();
 const m={schema:1,source:'osm',version,dataAt,attribution:'Synthetic demo only',datasetKind:'full-context',tiles:[key]};
 const t={schema:1,source:'osm',version,dataAt,key,records:[junction]};
 const blob=await new Response(new Blob([JSON.stringify(t)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
 const r=await store.install('shikoku',m,async()=>blob);
 $('status').textContent='保存済み '+r.bytes+' B（架空データ）';
 }catch(e){$('status').textContent='保存失敗: '+e.message}
 finally{$('install').disabled=false;$('start').disabled=false}
}
async function step(){
 if(!ctrl||busy)return;
 busy=true;
 try{
 const d=Number($('distance').value);$('distance-label').textContent=d+' m';
 const position=d>=0?p(-d):$('maneuver').value==='right'?p(0,-d):p(-d);
 snapshot={points,routeKey:String(routeKey),fixAt:Date.now(),vehicle:$('vehicle').value,voiceEnabled:true,turnMeters:$('busy').checked?100:Infinity,fix:{position,accuracy:5,heading:d<0&&$('maneuver').value==='right'?90:0,sectionType:'road'}};
 ctrl.tick();
 // The production controller starts its asynchronous read in a microtask.
 await Promise.resolve();if(pending)await pending.catch(()=>{});
 await new Promise(ok=>setTimeout(ok,0));
 $('status').textContent='デモ判定済み（架空データ・端末内読み込み）';
 }finally{busy=false}
}
async function start(){
 if(ctrl)return;
 const probe=await store.getTile('shikoku',key);
 if(probe.state!=='ready'){$('status').textContent='保存済み試験データなし';return}
 points=[p(-1200),o,$('maneuver').value==='right'?p(0,1200):p(1200)];routeKey++;
 $('distance').value=700;$('voice-log').replaceChildren();controls(true);
 const local=BNaviLaneOffline.createClient({store,region:'shikoku'});
 ctrl=P.create({client:{load(...args){pending=local.load(...args);return pending}},getSnapshot:()=>snapshot,display:v=>P.render($('lane-guidance-panel'),v),announce:text=>{const li=document.createElement('li');li.textContent=text;$('voice-log').append(li);return true}});
 await step();
}
function stop(){ctrl?.clear();ctrl=null;snapshot=null;pending=null;controls(false);$('status').textContent='デモ終了'}
$('install').onclick=install;$('start').onclick=start;$('distance').onchange=step;$('tick').onclick=step;$('stop').onclick=stop;
$('start').disabled=false;
