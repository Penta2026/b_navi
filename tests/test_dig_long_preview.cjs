const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const c=require('../public-brouter-client.js'),t=require('../route-tuning.js'),loop=require('../dig-loop-core.js'),access=require('../dig-access.js'),small=require('../shimanami-web-router.js'),big=require('../shimanami-big-router.js'),{uiQuery}=require('../tools/dig_ui_query.cjs');
const a=[34.397,132.459],b=[34.408,131.399],points=[a,b,a],opts={...t.normalizePreferences(null),terrain:'none'};
const freshClient=()=>{delete require.cache[require.resolve('../public-brouter-client.js')];return require('../public-brouter-client.js');};
const fixture=p=>({type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:p.map(x=>[x[1],x[0]])},properties:{'track-length':'240000',voicehints:[[1,2,0,0,0]]}}]});
function mock(calls){
 return async(u,o)=>{const s=String(u);calls.push([s,o]);if(s.endsWith('.brf'))return new Response(fs.readFileSync(path.join(__dirname,'../profiles',s.split('/').at(-1)),'utf8'));if(s.endsWith('/profile'))return new Response('{"id":"custom_dig_long_ui"}');return Response.json(fixture(new URL(u).searchParams.get('lonlats').split('|').map(x=>x.split(',').map(Number).reverse())))};
}
test('actual DIG UI baseline and all nine profiles preserve compiled road costs, original stops and alternative indices',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 for(const v of [0,1,2])for(const style of ['smart','adventure','luxury']){
  for(const [kind,alt] of [['baseline',0],['dig',1]]){
   const calls=[],q=uiQuery(opts,mock(calls),freshClient(),access,small,big);
   const r=await q(points,v,style,kind,alt);
   const base=fs.readFileSync(path.join(__dirname,'../profiles',kind==='baseline'?c.profileName(v,1)+'.brf':c.digProfileName(v,style)+'.brf'),'utf8');
   const compiled=kind==='baseline'?base:t.tuneDigPreferences(base,opts,v,style);
   assert.equal(calls[1][1].body,c.longGeneralProfile(compiled));
   assert.equal(new URL(calls[2][0]).searchParams.get('alternativeidx'),String(alt));
   assert.deepEqual(r.track.points,points);assert.match(r.profile,/ディグ長距離/);
  }
 }
});
test('short loops and non-preview requests retain original BRF; special-region blocks remain',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const calls=[],q=uiQuery(opts,mock(calls),c,access,small,big);
 await q([a,[34.5,132.5],a],1,'smart','dig',0);
 assert.doesNotMatch(calls[1][1].body,/assign pass1coefficient/);
 await assert.rejects(q([a,[33.95,130.95],a],1,'smart','baseline',0),/関門/);
 const ordinary=[];await freshClient().query(points,1,1,mock(ordinary),null,{preferences:opts},{digStyle:'smart'});
 assert.doesNotMatch(ordinary[1][1].body,/assign pass1coefficient/);
});
test('watchdog stops further DIG candidate requests, keeps successful prior candidates',async()=>{
 let n=0;const r=await loop.generate({points,vehicle:1,style:'smart',query:async()=>{n++;if(n===3)throw Error('HTTP 400 watchdog');return {track:c.trackFromGeoJSON(fixture(points))}}});
 assert.equal(n,3);assert.equal(r.candidates.length,1);assert.equal(r.errors.length,1);
});
