const {test}=require('node:test'),assert=require('node:assert/strict');
const b=require('../biwako-bridge.js');
const W=[35.123,135.920], E=[35.118,135.950], w=[35.122,135.929], e=[35.119,135.942], c=b.CENTER;
const good=[W,w,c,e,E],reverse=[...good].reverse(),loop=[W,w,c,e,E,e,c,w,W,w,c,e,E];
test('single crossing both directions; reject three crossings and deck reversal',()=>{
 assert.equal(b.verify(good,[W,E]).crossing.from,'west');
 assert.equal(b.verify(reverse,[E,W]).crossing.from,'east');
 assert.throws(()=>b.verify(loop,[W,E]),/往復/);
 assert.throws(()=>b.verify(reverse,[W,E]),/逆方向/);
 assert.throws(()=>b.verify([W,w,c,w,c,e,E],[W,E]),/往復/);
});
test('direct road avoids centre pin and preserves returned GPX',async()=>{
 const result={track:{points:good},gpx:'real-gpx'};let calls=[];
 assert.equal(await b.querySingleCrossing([W,E],async(p,a)=>{calls.push([p,a]);return result}),result);
 assert.deepEqual(calls,[[[W,E],0]]);
});
test('reject repeated bridge; retry bounded alternatives, no geometry editing',async()=>{
 let calls=[];const result={track:{points:good},gpx:'actual-alternative'};
 assert.equal(await b.querySingleCrossing([W,E],async(p,a)=>{calls.push([p,a]);return a===1?result:{track:{points:loop},gpx:'bad'}}),result);
 assert.deepEqual(calls,[[[W,E],0],[[W,E],1]]);
 let n=0;await assert.rejects(b.querySingleCrossing([W,E],async()=>{n++;return {track:{points:loop}}}),/一度だけ/);assert.equal(n,3);
 n=0;await assert.rejects(b.querySingleCrossing([W,E],async()=>{n++;throw Error('HTTP 429')}),/429/);assert.equal(n,1);
});
test('do not force bridge behind rider',()=>{
 assert.equal(b.isAhead(W,good),true);assert.equal(b.isAhead(E,good),false);assert.equal(b.isAhead(c,good),false);
});

test('ordinary alternatives fail then use centre as last resort, preserving original via order',async()=>{
 const via=[35.124,135.919],points=[W,via,E],calls=[];
 const result={track:{points:good},gpx:'returned'};
 assert.equal(await b.querySingleCrossing(points,async(p,a)=>{calls.push([p,a]);return calls.length===3?result:{track:{points:loop}}}),result);
 assert.equal(calls.length,3);assert.deepEqual(calls[2][0].filter(p=>p!==undefined).filter(p=>JSON.stringify(p)!==JSON.stringify(b.CENTER)),points);
});
test('app routes special bridge and GPS reroute through validated helper, ordinary coast remains separate',()=>{
 const fs=require('node:fs'),path=require('node:path'),app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 assert.match(app,/return BNaviBiwakoBridge\.querySingleCrossing\(points/);
 assert.match(app,/else if\(biwakoBridgeSelected\)\{/);
 assert.match(app,/bridgePending\s*\?await queryBiwakoRoad\(points,rerouteVehicle/);
 assert.match(app,/else if\(p.coast\)\{[\s\S]*?const baseline=await BNaviPublicBrouter\.query\(points/);
 assert.match(app,/if\(biwakoBridgeSelected\)BNaviBiwakoBridge\.verify\(result\.track\.points\)/);
});
