'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const c=require('../public-brouter-client.js');
const points=[[34.4,132.45],[34.65,134],[34.68,135.8]];
const data={type:'FeatureCollection',features:[{geometry:{type:'LineString',coordinates:points.map(p=>[p[1],p[0]])},properties:{voicehints:[[1,5,0,10,90]]}}]};
test('standard car-fast request preserves order, options and original voice cues without upload',async()=>{
 let calls=[];const mock=async u=>{calls.push(new URL(u));return Response.json(data)};
 const r=await c.query(points,'2',3,mock,null,null,{alternativeIndex:1,nogos:[{point:[34.55,133.2],radius:100}]});
 assert.equal(calls.length,1);assert.equal(calls[0].searchParams.get('profile'),'car-fast');
 assert.equal(calls[0].searchParams.get('lonlats'),'132.45,34.4|134,34.65|135.8,34.68');
 assert.equal(calls[0].searchParams.get('alternativeidx'),'1');assert.equal(calls[0].searchParams.get('timode'),'3');
 assert.ok(calls[0].searchParams.has('nogos'));assert.equal(r.profile,'car-fast（標準自動車）');
 assert.deepEqual(r.track.points,points);assert.match(r.gpx,/<desc>right<\/desc>/);
});
test('built-in errors are not treated as custom profile expiry',async()=>{
 for(const status of [400,404,429,503]){
  let n=0;await assert.rejects(c.query(points,2,3,async()=>{n++;return new Response('no track found',{status})}),new RegExp('HTTP '+status));
  assert.equal(n,1);
 }
});
test('no lower displacement mode may request car-fast',async()=>{
 for(const vehicle of [0,1]){let n=0;await assert.rejects(c.query(points,vehicle,3,async()=>{n++;throw Error('unexpected')}),/車種/);assert.equal(n,0)}
});
