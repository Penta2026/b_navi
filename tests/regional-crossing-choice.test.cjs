const {test}=require('node:test'),assert=require('node:assert/strict'),C=require('../regional-crossing-choice.js');
const S=require('../regional-shikoku.js'),deps={seto:require('../data/seto_ic_reference.json'),akashi:require('../data/akashi_ic_reference.json')};
const H=[34.397,132.459],M=[33.84,132.77],O=[34.665,133.93],T=[34.34,134.05],E=[34.69,135.5],N=[34.07,134.55];
const spec=(points,vehicle,journey='guide',style='general',opts={})=>({points,regions:points.map(S.mainland),vehicle,journey,style,...opts});
test('all large guide and Dig modes choose geographically appropriate bridge for west, central, east',()=>{
 for(const [a,b,id] of [[H,M,'shimanami-highway'],[O,T,'seto-highway'],[E,N,'akashi-naruto']]){
  for(const style of ['beginner','general','explore','fasttravel_priority'])for(const p of [[a,b],[b,a]]){const r=C.select(spec(p,2,'guide',style),deps);assert.equal(r.dispatch,id);assert.equal(r.legs[0].ranked[0].id,id);assert.equal(r.navigable,false)}
  for(const style of ['smart','adventure','luxury']){const r=C.select(spec([a,b,a],2,'dig',style),deps);assert.equal(r.dispatch,id);assert.deepEqual(r.legs.map(x=>x.id),[id,id]);assert.equal(r.navigable,false)}
 }
});
test('small bikes never enter prohibited motorways or silently detour west',()=>{
 for(const v of [0,1])for(const [a,b,id] of [[H,M,'shimanami-moped'],[O,T,'uno-miyanoura-takamatsu'],[E,N,'kobe-takamatsu']]){
  for(const style of ['beginner','general','explore']){const q=C.select(spec([a,b],v,'guide',style),deps);assert.equal(q.legs[0].id,id);assert.equal(q.legs[0].kind,id==='shimanami-moped'?'moped-bridge':'ferry-pending');}
  for(const style of ['smart','adventure','luxury']){const q=C.select(spec([a,b,a],v,'dig',style),deps);assert.deepEqual(q.legs.map(l=>l.id),[id,id]);}
  const q=C.select(spec([a,b],v,'guide','general',{ferryPolicy:'avoid'}),deps);assert.equal(q.legs[0].kind,id==='shimanami-moped'?'moped-bridge':'unresolved');
 }
});
test('same-land bypass, multi-bridge ordering, ferry preference and no motorway preference',()=>{
 assert.equal(C.select(spec([H,O],2),deps).dispatch,'ordinary');
 const mixed=C.select(spec([O,T,N,E],2),deps);assert.equal(mixed.dispatch,'mixed');assert.deepEqual(mixed.legs.map(l=>l.id),['seto-highway',null,'akashi-naruto']);assert.equal(mixed.executable,false);
 const q=C.select(spec([E,N],2,'guide','general',{ferryPolicy:'prefer'}),deps);assert.equal(q.dispatch,'pending');assert.equal(q.legs[0].id,'kobe-takamatsu');
 const a=C.select(spec([O,T],2,'guide','general',{highwayPolicy:'avoid'}),deps);assert.equal(a.legs[0].kind,'ferry-pending');
 const b=C.select(spec([E,N],2,'guide','general',{highwayPolicy:'avoid',ferryPolicy:'avoid'}),deps);assert.equal(b.legs[0].kind,'unresolved');
 assert.throws(()=>C.select(spec([O,T],1,'guide','fasttravel_priority'),deps));
});
test('actual directional references dispatched to matching audited runner, no network for pending ferry/mixed',()=>{
 for(const [a,b,id,key] of [[O,T,'seto-highway','seto'],[E,N,'akashi-naruto','akashi']]){
  const p=C.prepare(spec([a,b,a],2,'dig','luxury'),deps);assert.equal(p.kind,'regional-runner');assert.equal(p.selection.dispatch,id);assert.equal(p.compiled.context.catalogueRevision,deps[key].sourceSha256);
  assert.deepEqual(p.compiled.stages.filter(s=>s.kind==='highway').map(s=>s.direction),['honshu-to-shikoku','shikoku-to-honshu']);assert.equal(p.compiled.context.profile,'bn_big_dig_luxury');
 }
 assert.equal(C.prepare(spec([E,N],1),deps).kind,'pending');
 assert.equal(C.prepare(spec([O,T,N,E],2),deps).kind,'pending');
 assert.equal(C.prepare(spec([H,M],0),deps).kind,'legacy-shimanami');
});

test('verified E76 data activates mainland highway adapter while small bikes retain moped paths',()=>{
 const full={...deps,e76:require('../data/e76_ic_reference.json')};
 for(const style of ['smart','adventure','luxury']){const q=C.prepare(spec([H,M,H],2,'dig',style),full);assert.equal(q.kind,'regional-runner');assert.equal(q.selection.dispatch,'shimanami-highway');assert.equal(q.compiled.context.catalogueRevision,full.e76.sourceSha256);assert.equal(q.compiled.stages.filter(s=>s.kind==='highway').length,2);}
 for(const v of [0,1])assert.equal(C.prepare(spec([H,M],v),full).kind,'legacy-shimanami');
});
