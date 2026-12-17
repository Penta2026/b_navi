/* Replay real archived responses; no network. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ic=require('../regional-ic.js'),client=require('../public-brouter-client.js'),t=require('../route-tuning.js'),policy=require('../regional-route-plan.js'),g=require('../regional-gateways.js'),r=require('../regional-stage-runner.js'),adapter=require('../regional-kanmon.js');
const catalogue=g.createCatalogue(require('../data/regional_gateways.json'));
global.location={href:'https://penta2026.github.io/b_navi/'};
const specs=[...['beginner','general','explore','fasttravel_priority'].map((style,mode)=>({journey:'guide',style,mode,name:'bn_big_'+style})),...['smart','adventure','luxury'].map(style=>({journey:'dig',style,mode:1,name:'bn_big_dig_'+style}))];
const directions=['honshu-to-kyushu','kyushu-to-honshu'];
const inputs=Object.fromEntries(directions.map((d,i)=>[d,JSON.parse(fs.readFileSync(path.join(process.argv[2+i],d+'-raw.json'),'utf8'))]));
const baseline=s=>fs.readFileSync(path.join('profiles',s.name+'.brf'),'utf8');
const custom={preferences:{view:'scenic',ride:'cruise',cruiseWidth:'onehalf',backroad:true,coast:true,signalUltra:true,terrain:'mountain'}};
function compile(s,points,regions,extra={}){
 const spec={points,regions,vehicle:2,journey:s.journey,style:s.style,options:{custom},ferryPolicy:'avoid',highwayPolicy:'ask',catalogue,profileRevision:'ic-test',adapterRevision:'ic-test',enableKanmonIC:true,...extra};
 const plan=policy.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id==='kanmon-highway')]));
 return r.compile({...spec,selection,approvals:['kanmon-highway'],...extra});
}
(async()=>{
 let matrix=0,queries=0,sessions=0;
 for(const s of specs){
  const base=baseline(s);
  for(const view of t.PREFERENCE_CHOICES.view)for(const ride of t.PREFERENCE_CHOICES.ride)for(const cruiseWidth of ride==='cruise'?t.PREFERENCE_CHOICES.cruiseWidth:['standard'])for(let mask=0;mask<8;mask++)for(const terrain of s.journey==='dig'?['auto','mountain','coast','river']:['auto']){
   const prefs={view,ride,cruiseWidth,backroad:!!(mask&1),coast:!!(mask&2),signalUltra:!!(mask&4),terrain};
   const tuned=s.journey==='dig'?t.tuneDigPreferences(base,prefs,2,s.style):t.tuneProfile(base,{preferences:prefs},2,s.mode);
   const derived=ic.profile(tuned,client.regionalFasttravelProfile);
   assert.match(derived,/motorcycle=no\|private/);assert.match(derived,/considerTurnRestrictions = true/);assert.match(derived,/not highway=motorway\|motorway_link/);
   if(s.mode!==3)assert.match(derived,/add againstOneway/);else assert.match(derived,/KinematicModel/);
   matrix++;
  }
  for(const dir of directions){
   const ref=ic.reference(dir),raw=inputs[dir],track=client.trackFromGeoJSON(raw);
   const a=ic.audit(raw,track,dir);assert.equal(a.direction,dir);assert.equal(a.navigable,false);
   assert.throws(()=>ic.audit(raw,track,directions.find(x=>x!==dir)));
   const altered=structuredClone(raw);const rows=altered.features.find(f=>f.geometry.type==='LineString').properties.messages;rows[1][rows[0].indexOf('WayTags')]+=' motorcycle=no';assert.throws(()=>ic.audit(altered,client.trackFromGeoJSON(altered),dir));
   const opts={regionalIC:dir,allowCarFallback:false,...(s.journey==='dig'?{digStyle:s.style}:{})};
   let posted=null,requested=null;
   const net=async(url,o={})=>{const u=new URL(url);if(u.pathname.endsWith('.brf')){assert.equal(u.pathname.split('/').at(-1),(s.mode===3?'bn_big_general':s.name)+'.brf');return new Response(s.mode===3?baseline({name:'bn_big_general'}):base)}if(o.method==='POST'){posted=o.body;return new Response(JSON.stringify({id:'custom_ic_fixture'}))}requested=u;return new Response(JSON.stringify(raw))};
   const result=await client.query([ref.entry,ref.mid,ref.exit],2,s.mode,net,null,custom,opts);
   assert.equal(result.baseProfile,s.name);assert.equal(result.regionalICAudit.direction,dir);assert.ok(result.gpx);assert.ok(result.regionalEvidence);
   const tuned=s.journey==='dig'?t.tuneDigPreferences(base,custom.preferences,2,s.style):t.tuneProfile(base,custom,2,s.mode);
   assert.equal(posted,ic.profile(s.mode===3?baseline({name:'bn_big_general'}):tuned,client.regionalFasttravelProfile));
   assert.equal(requested.searchParams.get('lonlats'),[ref.entry,ref.mid,ref.exit].map(p=>p[1]+','+p[0]).join('|'));queries++;
   await assert.rejects(client.query([ref.entry,ref.mid,ref.exit],1,1,net,null,null,{regionalIC:dir}));
   const regions=dir==='honshu-to-kyushu'?['honshu','kyushu']:['kyushu','honshu'];
   // The crossing alone is sufficient for replay; actual approach road tests
   // require additional real BRouter responses and are a separate live phase.
   const points=s.journey==='dig'?[ref.entry,ref.exit,ref.entry]:[ref.entry,ref.exit];
   const p=compile(s,points,s.journey==='dig'?[...regions,regions[0]]:regions);
   assert.equal(p.executable,true);assert.equal(p.context.profile,s.name);assert.equal(p.context.icRevision,ic.revision);assert.equal(p.navigable,false);
   assert.ok(p.stages.some(x=>x.kind==='highway'&&x.direction===dir));
   assert.equal(compile(s,points,s.journey==='dig'?[...regions,regions[0]]:regions,{approvals:[]}).executable,false);
   if(s.journey==='guide'){
    let calls=0;const session=adapter.create(p,{query:async(pts,v,m,f,on,cu,o)=>{calls++;assert.deepEqual(cu,custom);assert.equal(o.regionalIC,dir);assert.deepEqual(pts,[ref.entry,ref.mid,ref.exit]);return result}});
    const done=await session.resume();assert.equal(done.status,'complete',JSON.stringify(done.failure));assert.equal(done.completed,1);assert.equal(done.navigable,false);assert.equal(calls,1);sessions++;
   }
  }
 }
 const H=[34.397,132.459],K=[33.883,130.875],p=compile(specs[1],[H,K],['honshu','kyushu']);
 assert.deepEqual(p.stages.map(s=>s.kind),['road','highway','road']);
 assert.deepEqual(p.stages[0].to,p.stages[1].from);assert.deepEqual(p.stages[1].to,p.stages[2].from);
 console.log(JSON.stringify({matrix,queries,sessions,fullTripCompile:true,realArchivedResponses:2,navigable:false,networkRequests:0}));
})().catch(e=>{console.error(e);process.exitCode=1});
