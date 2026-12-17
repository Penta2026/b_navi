/* Phase 6.1c: bounded general BRF endpoint connectors, planning only. */
(function(root){'use strict';
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const KIND='regional-endpoint-composite-v1',MAX_LOCAL=2500,PIN_LIMIT=30;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dist=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
const isComposite=e=>e?.kind===KIND;
function eligible(plan,stage,side,road){
 if(stage[side==='from'?'sharedFrom':'sharedTo']!==undefined)return false;
 const requested=stage[side],meters=Math.round(dist(requested,road));
 return meters>300&&meters<=1500&&!!runner.endpointCandidate(plan,stage,[{side,requested,road,meters}]);
}
function rawTrack(raw,vehicle){
 const t=client.trackFromGeoJSON(raw);client.auditRegionalRoad(raw,t,vehicle);return t;
}
function validate(plan,stage,evidence){
 const c=plan.context;
 if(c.journey!=='dig'||stage.kind!=='road'||!isComposite(evidence)||!Array.isArray(evidence.parts)||evidence.parts.length<2||evidence.parts.length>3)throw Error('端点補正資料が不正です');
 const parts=evidence.parts,roles=parts.map(x=>x.role).join(',');
 if(!['from,core','core,to','from,core,to'].includes(roles))throw Error('端点補正の区間順序不正');
 const general=client.profileName(c.vehicle,1),coreIndex=parts.findIndex(x=>x.role==='core');
 const tracks=parts.map(p=>{
  if(p.profile!==(p.role==='core'?c.profile:general))throw Error('端点補正BRF不一致');
  const t=rawTrack(p.raw,c.vehicle);
  if(p.role!=='core'&&t.meters>MAX_LOCAL)throw Error('端点補正距離超過');
  return t;
 });
 const core=tracks[coreIndex];
 for(const side of ['from','to']){
  const at=side==='from'?core.points[0]:core.points.at(-1),gap=Math.round(dist(stage[side],at)),has=parts.some(x=>x.role===side);
  if(has!==(gap>300)||has&&!eligible(plan,stage,side,at))throw Error('固定接続点または端点補正条件不一致');
 }
 if(parts[0].role==='from'&&dist(tracks[0].points[0],stage.from)>PIN_LIMIT||parts.at(-1).role==='to'&&dist(tracks.at(-1).points.at(-1),stage.to)>PIN_LIMIT)throw Error('指定地点への一般道路接続を確認できません');
 const points=[],cues=[];let meters=0;
 for(const [i,t] of tracks.entries()){
  if(i&&!eq(points.at(-1),t.points[0]))throw Error('端点補正の道路接続が一致しません。直線補完しません');
  if(i&&eq(points.at(-2),t.points[1]))throw Error('端点補正で折返しが発生します');
  const offset=points.length-(i?1:0);
  for(const cue of t.cues){
   if(i&&cue.offset===0||i<tracks.length-1&&cue.offset===t.points.length-1)continue;
   cues.push({...cue,offset:cue.offset+offset});
  }
  for(const p of (i?t.points.slice(1):t.points))points.push(p);
  meters+=t.meters;
 }
 if(points.length>100000)throw Error('端点補正経路が大きすぎます');
 return {points,cues,meters};
}
function track(plan,stage,result){
 const t=validate(plan,stage,result.evidence);
 if(!eq(t.points,result.points)||!eq(t.cues,result.cues)||t.meters!==result.meters||result.profile!==plan.context.profile||result.gpx!==client.gpxFromTrack(t,'regional endpoint repair (planning only)'))throw Error('端点補正経路と原典が一致しません');
 return t;
}
async function repair(plan,stage,error,{query=client.query,netFetch=fetch,onRequest=()=>{},isCurrent=()=>true,onProgress=()=>{}}={}){
 const c=plan.context,raw=error?.endpointEvidence;
 if(error?.code!=='BROUTER_ENDPOINT_MISMATCH'||!raw||c.journey!=='dig'||stage.kind!=='road')throw error;
 const guard=()=>{if(!isCurrent())throw Object.assign(Error('計算条件が変更されました'),{code:'CANCELLED'})};
 guard();
 const core=rawTrack(raw,c.vehicle),sides=[];
 for(const side of ['from','to']){
  const at=side==='from'?core.points[0]:core.points.at(-1);
  if(Math.round(dist(stage[side],at))>300){
   if(!eligible(plan,stage,side,at))throw error;
   sides.push({side,at});
  }
 }
 if(!sides.length)throw error;
 const parts=[{role:'core',profile:c.profile,raw}],general=client.profileName(c.vehicle,1);
 for(const {side,at} of sides){
  guard();onProgress('一般BRFで'+(side==='from'?'出発':'到着')+'側の短距離道路接続を照合中…');guard();
  const pair=side==='from'?[stage.from,at]:[at,stage.to];
  let r;
  try{r=await query(pair,c.vehicle,1,netFetch,onRequest,null,{regionalRoad:true,allowCarFallback:false,reviewArrival:false,alternativeIndex:0})}
  catch(e){guard();if(runner.errorKind(e)==='service-paused')throw e;throw error}
  guard();
  if(r?.baseProfile!==general||!r.regionalEvidence)throw error;
  const part={role:side,profile:general,raw:r.regionalEvidence};
  if(side==='from')parts.unshift(part);else parts.push(part);
 }
 const evidence={kind:KIND,parts};let t;
 try{t=validate(plan,stage,evidence)}catch{throw error}
 return {kind:stage.kind,profile:c.profile,points:t.points,meters:t.meters,cues:t.cues,gpx:client.gpxFromTrack(t,'regional endpoint repair (planning only)'),evidence};
}
const api={KIND,isComposite,validate,track,repair};root.BNaviRegionalEndpointRepair=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
