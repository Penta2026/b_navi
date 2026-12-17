'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const base=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(base,'app.js'),'utf8');
test('manual update removes only older application shells, preserves current/new shells and user caches, and forces network navigation',async()=>{
 const source=app.slice(app.indexOf('function bindAppUpdater(){'),app.indexOf('\nbindAppUpdater();'));
 const names=['bnavi-pc-pwa-20261217-56-dev15.8.18-route-first','bnavi-pc-pwa-20261217-56-dev15.8.19-route-first','bnavi-pc-pwa-20261218-56-dev15.8.20-mobile-update','bnavi-pc-pwa-20261219-56-dev15.8.21-route-first','bnavi-gpx-inbox','bnavimap-libs-v1','offline-map-tiles'];
 let handler,replaced,updated=0;const removed=[];
 const button={addEventListener:(name,fn)=>{if(name==='click')handler=fn;},textContent:'更新',disabled:false};
 const registration={update:async()=>{updated++}};
 const context={BNAVI_RUNNING_VERSION:'v56-dev15.8.20',URL,Date,Promise,state:{navActive:false},$:id=>id==='bnavi-refresh-app'?button:null,document:{querySelectorAll:()=>[],getElementById:()=>null},window:{confirm:()=>true},navigator:{onLine:true,serviceWorker:{getRegistration:async()=>registration,register:async()=>registration,addEventListener:()=>{}}},caches:{keys:async()=>names,delete:async(name)=>{removed.push(name);return true}},location:{href:'https://penta2026.github.io/b_navi/?sample=1',replace:url=>{replaced=url}},setMessage:message=>{throw Error(message)}};
 vm.runInNewContext(source+'\nbindAppUpdater();',context);
 await handler();
 assert.deepEqual(removed.sort(),names.slice(0,2).sort());
 assert.ok(updated>=1);
 const url=new URL(replaced);assert.equal(url.searchParams.get('sample'),'1');assert.equal(url.searchParams.get('shell_recovery'),'v56-dev15.8.20');assert.ok(url.searchParams.get('refresh'));
});
test('mobile header avoids duplicating the settings update control',()=>{
 const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
 const style=html.match(/<style id="dig-header-critical">([\s\S]*?)<\/style>/)[1];
 assert.match(style,/@media\(max-width:800px\)\{[\s\S]*?#bnavi-refresh-app\s*\{[^}]*display\s*:\s*none\s*!important/);
});
test('new program creates an update button inside an older settings dialog and works even without the header button',async()=>{
 const source=app.slice(app.indexOf('function bindAppUpdater(){'),app.indexOf('\nbindAppUpdater();'));
 const nodes=new Map();let attached=null,replaced=null,controllerChange=null;
 const makeButton=()=>({textContent:'',disabled:false,addEventListener(name,fn){if(name==='click')this.click=fn;}});
 const install=section=>{attached=section;for(const [,id] of section.innerHTML.matchAll(/id="([^"]+)"/g))nodes.set(id,makeButton());};
 const dialog={querySelector:selector=>selector==='.dialog-head'?{after:install}:null,prepend:install};
 nodes.set('settings-dialog',dialog);
 const reg={update:async()=>{}};
 const context={BNAVI_RUNNING_VERSION:'v56-dev15.8.21',URL,Date,Promise,state:{navActive:false},$:id=>nodes.get(id)||null,document:{createElement:()=>({innerHTML:'',style:{}}),querySelectorAll:()=>[],getElementById:id=>nodes.get(id)||null},window:{confirm:()=>true},navigator:{onLine:true,serviceWorker:{getRegistration:async()=>reg,register:async()=>reg,addEventListener:(name,fn)=>{if(name==='controllerchange')controllerChange=fn}}},caches:{keys:async()=>[],delete:async()=>true},location:{href:'https://penta2026.github.io/b_navi/',replace:url=>{replaced=url}},setMessage:message=>{throw Error(message)}};
 vm.runInNewContext(source+'\nbindAppUpdater();',context);
 assert.ok(attached,'settings update section was not created');
 const button=nodes.get('bnavi-settings-refresh-app');assert.ok(button?.click,'settings update is not wired');
 assert.match(nodes.get('bnavi-settings-current-version').textContent,/v56-dev15\.8\.21/);
 controllerChange();assert.match(button.textContent,/新版あり/);
 await button.click();assert.equal(new URL(replaced).searchParams.get('shell_recovery'),'v56-dev15.8.21');
});
