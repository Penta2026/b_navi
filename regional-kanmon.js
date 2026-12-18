/* Phase 3 experimental Kanmon adapter. Computation only; never auto-adopt. */
(function(root){'use strict';
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const repair=root.BNaviRegionalEndpointRepair||(typeof require==='function'?require('./regional-endpoint-repair.js'):null);
const loop=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const modes=['beginner','general','explore','fasttravel_priority'];
const cache=runner.createCache(),stableBaseCache=runner.createCache(),stableDigCache=runner.createCache();
// Remember only an unsuccessful direct search, for an explicit later retry.
// No additional network call after a public service rejection.
const directFailures=new Map(),DIRECT_TTL=30*60*1000,DIRECT_KEY='bnavi.basic-direct-failure.v1';
function directFailed(key,clock){
 let when=directFailures.get(key);
 try{const disk=JSON.parse(root.localStorage?.getItem(DIRECT_KEY)||'null');if(disk?.key===key&&Number.isFinite(disk.when))when=Math.max(when??0,disk.when)}catch{}
 return Number.isFinite(when)&&clock()>=when&&clock()-when<DIRECT_TTL;
}
function markDirect(key,clock){
 directFailures.clear();directFailures.set(key,clock());
 try{root.localStorage?.setItem(DIRECT_KEY,JSON.stringify({key,when:clock()}))}catch{}
}
function create(compiled,{netFetch=fetch,onProgress=()=>{},onRequest=()=>{},query=client.query,checkpoint=null,clock=()=>Date.now(),endpointRepair=false,splitLongRoad=false,stableBaseline=false,stableBase=null,directBasic=false,onRepairProgress=()=>{}}={}){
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
 const fastRoad=stage=>ctx.vehicle===2&&ctx.journey==='guide'&&ctx.style==='fasttravel_priority'&&stage.kind==='road'&&stage.crossingId==='kanmon-highway'&&['approach','departure'].includes(stage.gateRole)?stage.gateRole:null;
 const verifiedSeeds=new Map(),seedKey=(a,b)=>JSON.stringify([a,b]),baseRows=new Map((stableBase?.results??[]).map(x=>[x.stage.id,x.result]));
 const execute=async(stage,context,{signal})=>{
  if(signal.aborted)throw Error('CANCELLED');
  if(stage.kind==='push-walk')return {kind:stage.kind,points:[stage.from,stage.to],meters:780,cues:[],gpx:null,referenceOnly:true};
  const push=context.vehicle===0&&stage.kind==='road';
  const tunnel=stage.kind==='road-tunnel';
  const opts={...request,allowCarFallback:false,reviewArrival:false,allowLongGeneral:false,allowLongDig:false,regionalPushLeg:false,regionalRoad:stage.kind==='road',regionalTunnel:tunnel};
  delete opts.regionalDigAlternative;delete opts.regionalDigAlternativeLeg;delete opts.regionalFastRoad;
  if(fastRoad(stage))opts.regionalFastRoad=fastRoad(stage);
  if(alt)opts.alternativeIndex=stage.kind==='road'&&stage.leg===altLeg?alt:0;
  if(context.journey==='dig')opts.digStyle=context.style;else delete opts.digStyle;
  let points=[stage.from,stage.to];
  if(stage.kind==='highway'&&stage.crossingId==='kanmon-highway'){const ref=ic.reference(stage.direction);if(JSON.stringify(points)!==JSON.stringify([ref.entry,ref.exit])||stage.referenceRevision!==ic.revision)throw Error('関門IC区間不一致');points=[ref.entry,ref.mid,ref.exit];opts.regionalIC=stage.direction;}
  const repairEnabled=endpointRepair&&context.journey==='dig'&&stage.kind==='road'&&!!repair;
  if(repairEnabled)opts.captureEndpointEvidence=true;
  if(stableBaseline&&context.journey==='guide'&&stage.kind==='road')opts.stableBaseRoad=true;
  const corridor=stableBaseline&&repair?.corridorPlan(compiled,stage);
  const directKey=corridor&&directBasic?runner.planKey({stage,context,opts}):null;
  const direct=directKey&&!directFailed(directKey,clock);
  if(corridor&&!direct)return repair.baseCorridor(compiled,stage,{query,netFetch,onRequest,opts,isCurrent:()=>!signal.aborted,onProgress:onRepairProgress});
  const base=baseRows.get(stage.id);
  // A fixed audited crossing needs no scenery search. Preserve its raw
  // directional general evidence rather than issuing the same query again.
  if(directBasic&&context.journey==='dig'&&tunnel&&base)return repair.generalFallback(compiled,stage,base,'fixed-crossing');
  if(direct)onRepairProgress(stage.id+' 基本道路：軽量一括探索');
  const directDig=directBasic&&context.journey==='dig'&&stage.kind==='road'&&base&&base.evidence?.kind!==repair?.BASE_SPLIT;
  if(context.journey==='dig'&&stage.kind==='road'&&base?.evidence?.kind===repair?.BASE_SPLIT)return repair.refineCorridor(compiled,stage,base,{query,netFetch,onRequest,custom,opts,isCurrent:()=>!signal.aborted,onProgress:onRepairProgress});
  if(!directDig&&splitLongRoad&&repair?.shouldSplit(compiled,stage))return repair.split(compiled,stage,{query,netFetch,onRequest,custom,opts,reverseSeed:context.vehicle===1?verifiedSeeds.get(seedKey(stage.to,stage.from))??null:null,isCurrent:()=>!signal.aborted,onProgress:onRepairProgress});
  let r;
  try{r=await query(points,context.vehicle,mode,netFetch,onRequest,custom,opts)}
  catch(e){
   if(signal.aborted)throw Object.assign(Error('計算中止'),{code:'CANCELLED'});
   if(direct&&['BROUTER_WATCHDOG','BROUTER_ENDPOINT_MISMATCH'].includes(e?.code)){
    markDirect(directKey,clock);
    throw Object.assign(Error(String(e.message)+'／次回の同条件検索は短区間方式で再開します'),{code:e.code});
   }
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
  return client.auditRegionalRoad(result.evidence,track,ctx.vehicle,Boolean(fastRoad(stage))).roadOnly===true;
 };
 return runner.createSession(compiled,{execute,verify,cache:stableBaseline?stableBaseCache:stableBase?stableDigCache:cache,onProgress,checkpoint,clock});
}
// Stable Dig: obtain a directional general-road loop before optional Dig.
// No general result is inserted into the Dig session cache.
function stableBaselinePlan(p){
 const c=p.context;
 if(c.journey!=='dig'||p.stages.some(s=>!['road','road-tunnel','push-walk'].includes(s.kind)))throw Error('安定周遊の対象外');
 const {regionalDigAlternative,regionalDigAlternativeLeg,...request}=c.options.request??{};
 return {...p,context:{...c,journey:'guide',style:'general',profile:client.profileName(c.vehicle,1),options:{custom:null,request}}};
}
function composeStable(p,base,dig){
 const bp=stableBaselinePlan(p),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const gap=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
 if(base.status!=='complete'||base.results.length!==p.stages.length||base.navigable!==false)throw Error('一般道路の全周遊が未確保です');
 const complete=dig.status==='complete'&&dig.results.length===p.stages.length;
 const baseMeters=base.results.reduce((n,x)=>n+x.result.meters,0);
 const validLoop=xs=>{
  if(xs.length!==p.stages.length)return false;
  if(gap(xs[0].result.points[0],xs.at(-1).result.points.at(-1))>30)return false;
  for(let i=1;i<xs.length;i++)if(gap(xs[i-1].result.points.at(-1),xs[i].result.points[0])>(xs[i-1].stage.referenceOnly||xs[i].stage.referenceOnly?120:30))return false;
  try{if(p.endpointBindings)runner.sharedPoints(p,xs,{complete:true})}catch{return false}
  return true;
 };
 for(const [i,x] of base.results.entries()){
  const st=p.stages[i];if(!eq(st,x.stage))throw Error('一般基準区間不一致');
  runner.checkResult(st,x.result,bp.context);
 }
 if(!validLoop(base.results))throw Error('一般道路の周遊接続が未確認です');
 const baseRows=base.results.map(({stage,result})=>({stage,result:stage.kind==='push-walk'?result:repair.generalFallback(p,stage,result,dig.status==='service-paused'?'service-paused':'dig-incomplete')}));
 const total=xs=>xs.reduce((n,x)=>n+x.result.meters,0);
 const finish=results=>({status:'complete',total:p.stages.length,completed:p.stages.length,nextStage:null,failure:null,results,navigable:false,diagnosticOnly:false});
 if(complete&&validLoop(dig.results)&&total(dig.results)<=baseMeters*loop.DISTANCE_POLICY.max)return finish(dig.results);
 // A partial optimization is retained only at the SAME actual endpoints as
 // the general route. Otherwise keep the complete, independently audited base.
 let rows=baseRows.map((x,i)=>{
  const d=dig.results[i];if(!d||!eq(d.stage,x.stage))return x;
  const t=d.result,b=x.result;
  if(!eq(t.points[0],b.points[0])||!eq(t.points.at(-1),b.points.at(-1)))return x.stage.kind==='road'?{stage:x.stage,result:repair.generalFallback(p,x.stage,base.results[i].result,'endpoint-join')}:x;
  return d;
 });
 if(!validLoop(rows)||total(rows)>baseMeters*loop.DISTANCE_POLICY.max)rows=baseRows.map((x,i)=>x.stage.kind==='road'?{stage:x.stage,result:repair.generalFallback(p,x.stage,base.results[i].result,'distance-budget')}:x);
 if(!validLoop(rows))throw Error('周遊の接続監査に失敗しました');
 return finish(rows);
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
const api={create,createHighwayDiagnostic,stableBaselinePlan,composeStable};root.BNaviRegionalKanmon=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
