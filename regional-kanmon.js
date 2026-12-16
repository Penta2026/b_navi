/* Phase 3 experimental Kanmon adapter. Computation only; never auto-adopt. */
(function(root){'use strict';
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const modes=['beginner','general','explore','fasttravel_priority'];
const cache=runner.createCache();
function create(compiled,{netFetch=fetch,onProgress=()=>{},onRequest=()=>{},query=client.query}={}){
 const ctx=compiled.context;
 if(!compiled.executable||compiled.stages.some(s=>s.crossingId&&!['kanmon-walk','kanmon-road'].includes(s.crossingId)))throw Error('関門以外の未監査横断は対象外');
 if(ctx.vehicle===0&&compiled.stages.some(s=>s.kind==='road-tunnel')||ctx.vehicle!==0&&compiled.stages.some(s=>s.kind==='push-walk'))throw Error('車種と横断条件が不一致');
 const mode=ctx.journey==='dig'?1:modes.indexOf(ctx.style);
 const custom=ctx.options.custom??null;
 const request=ctx.options.request??{};
 const expected=ctx.journey==='dig'?client.digProfileName(ctx.vehicle,ctx.style):client.profileName(ctx.vehicle,mode);
 if(expected!==ctx.profile)throw Error('BRF不一致');
 const execute=async(stage,context,{signal})=>{
  if(signal.aborted)throw Error('CANCELLED');
  if(stage.kind==='push-walk')return {kind:stage.kind,points:[stage.from,stage.to],meters:780,cues:[],gpx:null,referenceOnly:true};
  const push=context.vehicle===0&&stage.kind==='road';
  const tunnel=stage.kind==='road-tunnel';
  const opts={...request,allowCarFallback:false,reviewArrival:false,allowLongGeneral:false,allowLongDig:false,regionalPushLeg:false,regionalRoad:stage.kind==='road',regionalTunnel:tunnel};
  if(context.journey==='dig')opts.digStyle=context.style;else delete opts.digStyle;
  const r=await query([stage.from,stage.to],context.vehicle,mode,netFetch,onRequest,custom,opts);
  if(signal.aborted)throw Error('CANCELLED');
  if(r.baseProfile!==expected||!r.track)throw Error('BRF識別不一致');
  return {kind:stage.kind,profile:expected,points:r.track.points,meters:r.track.meters,cues:r.track.cues,gpx:r.gpx,pushRoadAudited:r.pushRoadAudited===true,kanmonAudit:r.kanmonAudit||null,requestedProfile:r.profile,evidence:r.regionalEvidence};
 };
 // Client flags establish only that existing audits ran, not independent legality.
 // Keep this session non-navigable; road messages and gate connections require
 // independent verification before UI adoption.
 const verify=(stage,result)=>{
  if(stage.kind==='push-walk')return result.referenceOnly===true&&result.gpx===null;
  const track=client.trackFromGeoJSON(result.evidence);
  if(JSON.stringify(track.points)!==JSON.stringify(result.points)||track.meters!==result.meters||JSON.stringify(track.cues)!==JSON.stringify(result.cues))return false;
  if(stage.kind==='road-tunnel')return client.auditKanmon125(result.evidence,track,[stage.from,stage.to]).tunnelRows===1;
  return client.auditRegionalRoad(result.evidence,track,ctx.vehicle).roadOnly===true;
 };
 return runner.createSession(compiled,{execute,verify,cache,onProgress});
}
const api={create};root.BNaviRegionalKanmon=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
