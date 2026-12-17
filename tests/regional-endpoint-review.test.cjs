'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const runner=require('../regional-stage-runner.js');
const H=[34.397,132.459],K=[33.59,130.40],gate=[33.92,130.96],road=[33.593606,130.40];
const plan={context:{journey:'dig'},points:[H,K,H]};
const stage={kind:'road',from:gate,to:K,gateRole:'departure'};
const offset={side:'to',requested:K,road,meters:401};
test('401m destination mismatch offers only a user-stop proposal, not a route',()=>{
 assert.deepEqual(runner.endpointCandidate(plan,stage,[offset]),{index:1,...offset});
 assert.deepEqual(plan.points,[H,K,H]);
});
test('no crossing seams, forged coordinates, extreme offsets, or non-dig proposals',()=>{
 assert.equal(runner.endpointCandidate(plan,{...stage,gateRole:'approach'},[offset]),null);
 assert.equal(runner.endpointCandidate(plan,{...stage,portTo:'port'},[offset]),null);
 assert.equal(runner.endpointCandidate(plan,{...stage,bridgeTo:'bridge'},[offset]),null);
 assert.equal(runner.endpointCandidate(plan,{...stage,kind:'road-tunnel'},[offset]),null);
 assert.equal(runner.endpointCandidate(plan,stage,[{...offset,meters:400}]),null);
 assert.equal(runner.endpointCandidate(plan,stage,[{...offset,road:[34,130.4],meters:45590}]),null);
 assert.equal(runner.endpointCandidate({...plan,context:{journey:'guide'}},stage,[offset]),null);
 assert.equal(runner.endpointCandidate({...plan,points:[H,K,K,H]},stage,[offset]),null);
});
test('base pin is a single logical stop shared by departure and return',()=>{
 const x={side:'from',requested:H,road:[34.400606,132.459],meters:401};
 assert.equal(runner.endpointCandidate(plan,{kind:'road',from:H,to:gate,gateRole:'approach'},[x]).index,0);
});

test('rejected road candidate is not a completed or cached stage',async()=>{
 const p={...plan,version:1,executable:true,navigable:false,unresolved:[],context:{...plan.context,vehicle:2,profile:'bn_big_smart'},stages:[{...stage,id:'s1',leg:1}]};
 const cache=runner.createCache();
 const session=runner.createSession(p,{cache,execute:async()=>{const e=Error('endpoint mismatch');e.code='BROUTER_ENDPOINT_MISMATCH';e.endpointOffsets=[offset];throw e},verify:()=>{throw Error('must not verify a rejected route')}});
 const result=await session.resume();
 assert.equal(result.status,'failed');
 assert.equal(result.completed,0);
 assert.equal(cache.size(),0);
 assert.equal(result.failure.endpointCandidate.index,1);
 assert.deepEqual(p.points,[H,K,H]);
});
