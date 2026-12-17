const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const F=require('../regional-ferry.js'),U=require('../regional-ferry-choice.js'),S=require('../regional-shikoku.js'),B=require('../regional-crossing-choice.js');
const cat=F.createCatalogue(require('../data/ferry_catalogue.json')),deps={seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json'),e76:require('../data/e76_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77],E=[34.69,135.5],N=[34.07,134.55],A=[34.35,134.85];
const prepare=(points,vehicle=1,journey='guide',style=journey==='dig'?'luxury':'general')=>U.prepare({points,vehicle,journey,style},cat,B,deps,S);
test('west small-bike Dig can choose outbound bridge and return ferry independently',()=>{
 const p=prepare([H,M,H],1,'dig');assert.equal(p.legs.length,2);assert.equal(p.canContinueRoad,true);
 const c=p.legs[1].candidates.find(c=>c.legs[0].routeId==='hiroshima-matsuyama');
 const r=U.choose(p,['road',c.id]);assert.equal(r.kind,'ferry-pending');assert.equal(r.choices[1].candidate.legs[0].from.id,'matsuyama');assert.equal(r.navigable,false);
 assert.equal(U.choose(p,['road','road']).kind,'road');
 assert.throws(()=>U.choose(p,['road']));assert.throws(()=>U.choose(p,['road','invented']));
});
test('east small bikes cannot bypass ferry via ordinary road or forced Shimanami detour',()=>{
 for(const v of [0,1]){const p=prepare([E,N],v);assert.equal(p.canContinueRoad,false);assert.throws(()=>U.choose(p,['road']));assert.ok(p.legs[0].candidates.some(c=>c.legs[0].routeId==='kobe-takamatsu'));}
 assert.equal(prepare([E,N],2).canContinueRoad,true);
});
test('Awaji eligible vessel only, no cross-strait highway and no popup on local journey',()=>{
 const p=prepare([E,A],1);assert.equal(p.legs[0].candidates.length,1);assert.equal(p.canContinueRoad,false);
 assert.equal(p.legs[0].candidates[0].legs[0].vessel,'まりん・あわじ');assert.throws(()=>U.choose(p,['road']));
 assert.equal(prepare([E,A],2),null);assert.equal(prepare([A,N],1),null);assert.equal(prepare([H,[34.45,132.5]],1),null);
});
test('fare and timetable descriptions distinguish reference base, live unknown and unverified connection',()=>{
 const p=prepare([E,A]),l=p.legs[0].candidates[0].legs[0],d=U.describe(l,1);
 assert.ok(d.details.some(s=>s.includes('1,330円')));assert.ok(d.details.some(s=>s.includes('未確認')));assert.ok(d.details.some(s=>s.includes('まりん・あわじ')));assert.equal(d.links[0].url,l.source);
 const west=prepare([H,M]);const k=west.legs[0].candidates.find(c=>c.legs[0].routeId==='hiroshima-matsuyama').legs[0];assert.ok(U.describe(k,1).details.some(s=>s.includes('公式料金表で確認')));
});
class El{
 constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.value='';this.open=false;this.hidden=false;this.disabled=false;this.textContent='';}
 append(...nodes){this.children.push(...nodes)}replaceChildren(){this.children=[]}setAttribute(){}
 addEventListener(n,f){(this.listeners[n]??=[]).push(f)}emit(n){for(const f of this.listeners[n]||[])f({preventDefault(){}})}
 showModal(){this.open=true}close(){this.open=false;this.emit('close')}
}
function dom(){const ids=Object.fromEntries(['dialog','list','accept','normal','close','status','vehicle'].map(k=>['ferry-confirm-'+k,new El(k)]));return {ids,doc:{getElementById:k=>ids[k],createElement:t=>new El(t)}}}
test('modal accept, cancel and normal action actually resolve, no hidden road bypass',async()=>{
 const {ids,doc}=dom(),u=U.bind(doc),p=prepare([E,A]),d=ids['ferry-confirm-dialog'];
 let pending=u.ask(p);assert.equal(d.open,true);assert.equal(ids['ferry-confirm-normal'].hidden,true);assert.equal(ids['ferry-confirm-accept'].disabled,false);
 ids['ferry-confirm-normal'].emit('click');assert.equal(d.open,true);
 ids['ferry-confirm-accept'].emit('click');assert.equal((await pending).kind,'ferry-pending');assert.equal(d.open,false);
 pending=u.ask(prepare([H,M]));assert.equal(ids['ferry-confirm-accept'].disabled,false);ids['ferry-confirm-normal'].emit('click');assert.equal((await pending).kind,'road');
 pending=u.ask(p);d.emit('cancel');assert.equal(await pending,null);assert.equal(d.open,false);
});
test('guide and Dig call modal before regional calculation and stop pending ferry, PWA assets present',()=>{
 const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
 assert.equal((app.match(/await BNaviFerryChoice.request\(/g)||[]).length,2);assert.equal((app.match(/if\(f.kind==='ferry-pending'\)/g)||[]).length,2);
 for(const f of ['regional-ferry.js','regional-ferry-choice.js']){assert.ok(html.includes(f));assert.ok(sw.includes(f))}
 assert.ok(sw.includes('data/ferry_catalogue.json'));assert.ok(html.includes('id="ferry-confirm-dialog"'));
});
