'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const h=fs.readFileSync('index.html','utf8'),a=fs.readFileSync('app.js','utf8'),s=fs.readFileSync('style.css','utf8'),sw=fs.readFileSync('sw.js','utf8');
test('DIG details only inside an accessible help dialog; legacy long note absent',()=>{
 assert.doesNotMatch(h,/拠点へ帰着する周遊計画を準備できます/);
 assert.match(h,/<button[^>]*id="dig-development-note"[^>]*aria-controls="dig-help-dialog"[^>]*>ⓘ<\/button>/);
 const help=h.match(/<dialog id="dig-help-dialog"[\s\S]*?<\/dialog>/)[0];
 assert.match(help,/同じ拠点へ戻る/);assert.match(help,/最大2倍（100％増）/);assert.match(help,/走行案内に対応していません/);
 assert.doesNotMatch(h,/海沿い経由（試験）|信号回避コスト850|PC検証専用/);
 assert.match(s,/#dig-development-note\{flex:0 0 44px;width:44px;height:44px/);
 const revision=a.match(/const BNAVI_RUNNING_VERSION='([^']+)'/)[1].slice(1);
 assert.ok(h.includes('style.css?v='+revision));assert.ok(sw.includes('style.css?v='+revision));assert.ok(sw.includes(revision));
});
test('info opens and closes independently of routing; older shell without dialog does not throw',()=>{
 const source=a.slice(a.indexOf('function bindDigHelp(){'),a.indexOf('\nbindAppUpdater();'));
 const events={};let shown=false;
 const elements=Object.fromEntries(['dig-help-dialog','dig-development-note','dig-help-close'].map(id=>[id,{addEventListener:(k,fn)=>events[id+k]=fn}]));
 Object.assign(elements['dig-help-dialog'],{showModal(){shown=true;this.open=true},close(){shown=false;this.open=false},getBoundingClientRect:()=>({left:10,right:200,top:10,bottom:200})});
 const ctx={$:id=>elements[id]||null};vm.runInNewContext(source+'\nbindDigHelp();',ctx);
 events['dig-development-noteclick']();assert.equal(shown,true);
 events['dig-help-closeclick']();assert.equal(shown,false);
 events['dig-development-noteclick']();events['dig-help-dialogclick']({target:elements['dig-help-dialog'],clientX:0,clientY:0});assert.equal(shown,false);
 assert.doesNotThrow(()=>vm.runInNewContext(source+'\nbindDigHelp();',{$:()=>null}));
});
test('technical failures have actionable summaries and original detail; successful status clears detail',()=>{
 const source=a.slice(a.indexOf('function userRouteError('),a.indexOf('function setPick('));
 const nodes={};const ctx={$:id=>nodes[id]||=( {textContent:'',hidden:true,open:false,classList:{toggle(){}}} )};
 vm.runInNewContext(source,ctx);
 ctx.showRouteStatus('dig-candidate-status','基本経路 2/6 区間：s3 BRouterの計算起終点が指定位置と一致しません（出発地 16m／目的地 401m）。／30分以内に同じ条件で再開できます',true);
 assert.match(nodes['dig-candidate-status'].textContent,/道路上の地点を選び直してください/);
 assert.match(nodes['dig-candidate-status'].textContent,/30分以内/);
 assert.equal(nodes['dig-candidate-status-detail'].hidden,false);
 assert.match(nodes['dig-candidate-status-detail-text'].textContent,/401m/);
 ctx.showRouteStatus('dig-candidate-status','計算完了');
 assert.equal(nodes['dig-candidate-status-detail'].hidden,true);
 assert.match(ctx.userRouteError('公開BRouter watchdog HTTP 503'),/少し時間を空けて/);
});
