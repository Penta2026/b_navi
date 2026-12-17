/* Phase 3 experimental Kanmon adapter. Computation only; never auto-adopt. */
(function(root){'use strict';
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const repair=root.BNaviRegionalEndpointRepair||(typeof require==='function'?require('./regional-endpoint-repair.js'):null);
const modes=['beginner','general','explore','fasttravel_priority'];
const cache=runner.createCache();
function create(compiled,{netFetch=fetch,onProgress=()=>{},onRequest=()=>{},query=client.query,checkpoint=null,clock=()=>Date.now(),endpointRepair=false,splitLongRoad=false,onRepairProgress=()=>{}}={}){
 const ctx=compiled.context;
 if(!compiled.executable||compiled.stages.some(s=>s.crossingId&&!['kanmon-walk','kanmon-road','kanmon-highway'].includes(s.crossingId)))throw Error('関門以外の未監査横断は対象外');
 if(ctx.vehicle===0&&compiled.stages.some(s=>s.kind==='road-tunnel')||ctx.vehicle!==0&&compiled.stages.some(s=>s.kind==='push-walk'))throw Error('車種と横断条件が不一致');
 const ic=root.BNaviRegionalIC||(typeof require==='function'?require('./regional-ic.js'):null);
 if(compiled.stages.some(s=>s.crossingId==='kanmon-highway')&&(ctx.vehicle!==2||!ic||ctx.icRevision!==ic.revision))throw Error('関門IC資料または車種不一致');
 const mode=ctx.journey==='dig'?1:modes.indexOf(ctx.style);
 const custom=ctx.options.custom??null;
 const request=ctx.options.request??{};
 const alt=request.regionalDigAlternative??0,altLeg=request.regionalDigAlternativeLeg;
 if(alt!==0&&(![1,2].includes(alt)||ctx.journey!=='dig'||altLeg!==compiled.points.length-1||request.alternativeIndex!==undefined))throw Error('ディグ代替条件不正');
 const expected=ctx.journey==='dig'?client.digProfileName(ctx.vehicle,ctx.style):client.profileName(ctx.vehicle,mode);
 if(expected!==ctx.profile)throw Error('BRF不一致');
 const verifiedSeeds=new Map(),seedKey=(a,b)=>JSON.stringify([a,b]);
 const execute=async(stage,context,{signal})=>{
  if(signal.aborted)throw Error('CANCELLED');
  if(stage.kind==='push-walk')return {kind:stage.kind,points:[stage.from,stage.to],meters:780,cues:[],gpx:null,referenceOnly:true};
  const push=context.vehicle===0&&stage.kind==='road';
  const tunnel=stage.kind==='road-tunnel';
  const opts={...request,allowCarFallback:false,reviewArrival:false,allowLongGeneral:false,allowLongDig:false,regionalPushLeg:false,regionalRoad:stage.kind==='road',regionalTunnel:tunnel};
  delete opts.regionalDigAlternative;delete opts.regionalDigAlternativeLeg;
  if(alt)opts.alternativeIndex=stage.kind==='road'&&stage.leg===altLeg?alt:0;
  if(context.journey==='dig')opts.digStyle=context.style;else delete opts.digStyle;
  let points=[stage.from,stage.to];
  if(stage.kind==='highway'&&stage.crossingId==='kanmon-highway'){const ref=ic.reference(stage.direction);if(JSON.stringify(points)!==JSON.stringify([ref.entry,ref.exit])||stage.referenceRevision!==ic.revision)throw Error('関門IC区間不一致');points=[ref.entry,ref.mid,ref.exit];opts.regionalIC=stage.direction;}
  const repairEnabled=endpointRepair&&context.journey==='dig'&&stage.kind==='road'&&!!repair;
  if(repairEnabled)opts.captureEndpointEvidence=true;
  if(splitLongRoad&&repair?.shouldSplit(compiled,stage))return repair.split(compiled,stage,{query,netFetch,onRequest,custom,opts,reverseSeed:context.vehicle===1?verifiedSeeds.get(seedKey(stage.to,stage.from))??null:null,isCurrent:()=>!signal.aborted,onProgress:onRepairProgress});
  let r;
  try{r=await query(points,context.vehicle,mode,netFetch,onRequest,custom,opts)}
  catch(e){
   if(signal.aborted)throw Object.assign(Error('計算中止'),{code:'CANCELLED'});
   if(!repairEnabled||e?.code!=='BROUTER_ENDPOINT_MISMATCH')throw e;
   return repair.repair(compiled,stage,e,{query,netFetch,onRequest,isCurrent:()=>!signal.aborted,onProgress:onRepairProgress});
  }
  if(signal.aborted)throw Error('CANCELLED');
  if(r.baseProfile!==expected||!r.track)throw Error('BRF識別不一致');
  return {kind:stage.kind,profile:expected,points:r.track.points,meters:r.track.meters,cues:r.track.cues,gpx:r.gpx,pushRoadAudited:r.pushRoadAudited===true,kanmonAudit:r.kanmonAudit||null,requestedProfile:r.profile,...(r.connectorProfile?{connectorProfile:r.connectorProfile}:{}),evidence:r.regionalEvidence};
 };
 // Client flags establish only that existing audits ran, not independent legality.
 // Keep this session non-navigable; road messages and gate connections require
 // independent verification before UI adoption.
 const verify=(stage,result)=>{
  if(stage.kind==='push-walk')return result.referenceOnly===true&&result.gpx===null&&result.meters===780&&JSON.stringify(result.points)===JSON.stringify([stage.from,stage.to]);
  if(repair?.isComposite(result.evidence)){
   repair.track(compiled,stage,result);
   if(result.evidence.kind===repair.SPLIT&&!result.evidence.seedDirection)verifiedSeeds.set(seedKey(stage.from,stage.to),result.evidence.seed);
   return true;
  }
  const track=client.trackFromGeoJSON(result.evidence);
  if(JSON.stringify(track.points)!==JSON.stringify(result.points)||track.meters!==result.meters||JSON.stringify(track.cues)!==JSON.stringify(result.cues))return false;
  if(stage.kind==='highway'&&stage.crossingId==='kanmon-highway')return ic.audit(result.evidence,track,stage.direction).revision===ctx.icRevision;
  if(stage.kind==='road-tunnel')return client.auditKanmon125(result.evidence,track,[stage.from,stage.to]).tunnelRows===1;
  return client.auditRegionalRoad(result.evidence,track,ctx.vehicle).roadOnly===true;
 };
 return runner.createSession(compiled,{execute,verify,cache,onProgress,checkpoint,clock});
}
// A diagnostic is a separate session, never a partial ride itinerary.
// Only an explicitly selected, approved Kanmon highway candidate can create it.
function createHighwayDiagnostic(plan,selection,approvals,{netFetch=fetch,onProgress=()=>{},onRequest=()=>{},query=client.queryKanmonHighwayPreview}={}){
 if(plan?.vehicle!==2||!Array.isArray(plan.legs)||!Array.isArray(approvals)||!approvals.includes('kanmon-highway'))throw Error('関門橋試験の車種・利用確認が不正です');
 const stages=[];
 for(const leg of plan.legs){
  if(leg.type==='road')continue;
  const choice=leg.candidates?.[selection[leg.index]],edge=choice?.crossings?.[0];
  if(leg.type!=='crossing'||choice?.crossings?.length!==1||edge?.id!=='kanmon-highway'||!['honshu','kyushu'].includes(edge.from)||edge.to!==(edge.from==='honshu'?'kyushu':'honshu'))throw Error('未対応の横断候補');
  const direction=edge.from==='honshu'?'honshu-to-kyushu':'kyushu-to-honshu',line=client.highwayReference(direction);
  stages.push({id:'diagnostic-'+leg.index,leg:leg.index,kind:'highway-diagnostic',crossingId:edge.id,direction,from:line[0],to:line.at(-1),referenceOnly:true});
 }
 if(!stages.length)throw Error('関門橋の横断候補なし');
 const compiled={version:1,context:{vehicle:2,journey:plan.journey,style:plan.style,requestedProfile:plan.profile,profile:'bn_big_general',options:plan.options,diagnosticOnly:true,adapterRevision:'kanmon-highway-diagnostic-v1',profileRevision:'phase3-20261217',catalogueRevision:'osm-20261216T235016Z'},stages,unresolved:[],executable:true,navigable:false};
 const execute=async(stage,context,{signal})=>{
  if(signal.aborted)throw Object.assign(Error('計算中止'),{code:'CANCELLED'});
  const r=await query(stage.direction,netFetch,onRequest);
  if(signal.aborted)throw Object.assign(Error('計算中止'),{code:'CANCELLED'});
  if(r.baseProfile!==context.profile||r.direction!==stage.direction||r.navigable!==false)throw Error('試験BRF・方向の不一致');
  return {kind:stage.kind,points:r.points,meters:r.meters,evidence:r.evidence,profile:r.baseProfile,cues:[],gpx:null,referenceOnly:true};
 };
 const verify=(stage,result,context)=>{
  if(context.vehicle!==2||context.diagnosticOnly!==true||result.profile!==context.profile)return false;
  const track=client.trackFromGeoJSON(result.evidence);
  return JSON.stringify(track.points)===JSON.stringify(result.points)&&track.meters===result.meters&&client.auditKanmonHighway(result.evidence,track,stage.direction).direction===stage.direction;
 };
 return runner.createSession(compiled,{execute,verify,cache,onProgress});
}
const api={create,createHighwayDiagnostic};root.BNaviRegionalKanmon=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
