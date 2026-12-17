/* Phase 6.1c: bounded general BRF endpoint connectors, planning only. */
(function(root){'use strict';
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const KIND='regional-endpoint-composite-v1',MAX_LOCAL=2500,PIN_LIMIT=30;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dist=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
const SPLIT='regional-road-split-v1',GENERAL='regional-general-fallback-v1',isComposite=e=>[KIND,SPLIT,GENERAL].includes(e?.kind);
const generalReasons=['service-paused','dig-incomplete','endpoint-join','distance-budget','fixed-crossing'];
function generalTrack(plan,stage,e){
 const c=plan.context;
 if(c.journey!=='dig'||!['road','road-tunnel'].includes(stage.kind)||e?.kind!==GENERAL||e.sourceProfile!==client.profileName(c.vehicle,1)||!generalReasons.includes(e.reason)||(stage.kind==='road-tunnel')!==(e.reason==='fixed-crossing'))throw Error('一般道路補完の原典不一致');
 const t=client.trackFromGeoJSON(e.raw);
 if(stage.kind==='road-tunnel')client.auditKanmon125(e.raw,t,[stage.from,stage.to]);else client.auditRegionalRoad(e.raw,t,c.vehicle);
 return t;
}
function generalFallback(plan,stage,base,reason){
 const e={kind:GENERAL,sourceProfile:base.profile,reason:stage.kind==='road-tunnel'?'fixed-crossing':reason,raw:base.evidence};
 const t=generalTrack(plan,stage,e);
 if(!eq(t.points,base.points)||!eq(t.cues,base.cues)||t.meters!==base.meters)throw Error('一般道路補完の経路原典不一致');
 const r={kind:stage.kind,profile:plan.context.profile,...t,gpx:client.gpxFromTrack(t,'regional general fallback (planning only)'),evidence:e};
 runner.checkResult(stage,r,plan.context);return r;
}
const splitLimits=v=>[{trigger:75000,target:35000},{trigger:90000,target:45000},{trigger:110000,target:55000}][v];
function shouldSplit(plan,stage){
 const c=plan.context,limits=splitLimits(c.vehicle);
 return !!limits&&c.journey==='dig'&&stage.kind==='road'&&!stage.mopedStage&&!stage.portFrom&&!stage.portTo&&!stage.bridgeFrom&&!stage.bridgeTo&&!c.options?.request?.nogos?.length&&dist(stage.from,stage.to)>=limits.trigger;
}
// Only existing vertices of an audited general-road track can be anchors.
// No geometric interpolation, OSM server or off-road guessed points.
function splitAnchors(plan,stage,seed,reverseSeed=false){
 if(!shouldSplit(plan,stage))throw Error('長距離分割の対象外です');
 const t=rawTrack(seed,plan.context.vehicle),limit=splitLimits(plan.context.vehicle);
 // Reverse only anchor candidates, never a riding track.
 if(reverseSeed)t.points=t.points.slice().reverse();
 if(dist(t.points[0],stage.from)>120||dist(t.points.at(-1),stage.to)>120||t.points.length>100000)throw Error('分割用一般道路の端点不一致');
 const cumulative=[0];
 for(let i=1;i<t.points.length;i++)cumulative.push(cumulative.at(-1)+dist(t.points[i-1],t.points[i]));
 const total=cumulative.at(-1),count=Math.ceil(total/limit.target);
 if(count<2||count>8)throw Error('長距離分割の区間数上限（2～8区間）');
 const out=[stage.from.slice()];let cursor=1;
 for(let i=1;i<count;i++){
  const goal=total*i/count;
  while(cursor<t.points.length-2&&Math.abs(cumulative[cursor+1]-goal)<Math.abs(cumulative[cursor]-goal))cursor++;
  if(cursor>=t.points.length-1||Math.abs(cumulative[cursor]-goal)>limit.target*.25||dist(out.at(-1),t.points[cursor])<1000||dist(stage.to,t.points[cursor])<1000)throw Error('分割用の道路中継点を確保できません');
  out.push(t.points[cursor].slice());cursor++;
 }
 out.push(stage.to.slice());
 return out;
}
// A seed vertex is a search target, not necessarily the coordinate returned
// by the Dig profile. Bind the next request to the preceding audited endpoint.
// The 30m limit applies only to its offset from the seed, NEVER to a gap
// between two actual tracks. Do not insert straight-line geometry.
const SPLIT_ANCHOR_LIMIT=30,MAX_SPLIT_MERGES=2,MAX_SPLIT_RELOCATIONS=2;
// Choose a different existing general-track vertex a few km from the artificial
// boundary. Both adjacent Dig requests remain separate and directional.
function alternateAnchor(plan,seed,anchors,index,side){
 if(![1,-1].includes(side)||!Number.isInteger(index)||index<1||index>=anchors.length-1)throw Error('中継点変更条件不正');
 const pts=rawTrack(seed,plan.context.vehicle).points.slice().reverse();
 const k=pts.findIndex(q=>eq(q,anchors[index]));
 if(k<1||k>=pts.length-1)throw Error('中継点変更の原典不一致');
 const bound=pts.findIndex(q=>eq(q,anchors[index+side]));
 let length=0,best=null;
 for(let j=k+side;j>0&&j<pts.length-1&&(bound<0||(side>0?j<bound:j>bound));j+=side){
  length+=dist(pts[j-side],pts[j]);if(length>8000)break;
  const q=pts[j];
  if(length>=2000&&dist(q,anchors[index-1])>=1000&&dist(q,anchors[index+1])>=1000){best=q;if(length>=4000)break;}
 }
 if(!best)throw Error('短距離の代替中継点を確保できません');
 return best.slice();
}
function relocatedAnchors(plan,stage,e){
 const original=splitAnchors(plan,stage,e.seed,e.seedDirection==='reverse'),a=original.map(q=>q.slice());
 if(e.relocations===undefined)return a;
 if(plan.context.vehicle!==1||e.seedDirection!=='reverse'||!Array.isArray(e.relocations)||e.relocations.length>MAX_SPLIT_RELOCATIONS)throw Error('中継点変更資料不正');
 let last=0;
 for(const r of e.relocations){
  if(!r||!Number.isInteger(r.index)||r.index<=last||r.index>=a.length-1)throw Error('中継点変更順序不正');
  a[r.index]=alternateAnchor(plan,e.seed,original,r.index,r.side);last=r.index;
 }
 return a;
}
function checkSplitPart(plan,stage,anchors,i,t,previous,endIndex=i+1){
 const n=anchors.length-1,label='長距離分割の接続監査 '+stage.id+' '+(endIndex===i+1?i+1:(i+1)+'–'+endIndex)+'/'+n+'：';
 const start=t.points[0],end=t.points.at(-1);
 const fail=msg=>{throw Error(label+msg)};
 if(i){
  const seam=previous.points.at(-1);
  if(!eq(start,seam))fail('前区間と次区間の実道路端点不一致（'+dist(start,seam).toFixed(2)+'m、直線補完なし）');
  if(eq(previous.points.at(-2),t.points[1]))throw Object.assign(Error(label+'中継点で即時折返し'),{code:'SPLIT_REVERSAL'});
 }
 if(endIndex<n){
  const offset=dist(end,anchors[endIndex]);
  if(offset>SPLIT_ANCHOR_LIMIT)fail('道路中継候補からの終点誤差 '+offset.toFixed(1)+'m（上限30m）');
 }
 if(!i&&dist(start,stage.from)>120)fail('外側始点誤差 '+dist(start,stage.from).toFixed(1)+'m（上限120m）');
 if(endIndex===n&&dist(end,stage.to)>120)fail('外側終点誤差 '+dist(end,stage.to).toFixed(1)+'m（上限120m）');
 const cap=splitLimits(plan.context.vehicle).target*3;
 if(t.meters>cap)fail('小区間の迂回距離 '+Math.round(t.meters/1000)+'km（上限'+cap/1000+'km）');
}
function splitTrack(plan,stage,e){
 const c=plan.context;
 if(e.seedDirection!==undefined&&e.seedDirection!=='reverse')throw Error('分割原典の方向不正');
 const anchors=relocatedAnchors(plan,stage,e);
 const n=anchors.length-1;
 if(e.seedProfile!==client.profileName(c.vehicle,1)||!eq(anchors,e.anchors)||!Array.isArray(e.parts)||e.parts.length>n||e.parts.length<n-MAX_SPLIT_MERGES)throw Error('長距離分割の原典不一致');
 let cursor=0,merges=0;
 const tracks=e.parts.map((p,i)=>{
  if(p.profile!==c.profile)throw Error('分割BRF不一致');
  const span=p.span===undefined?1:p.span;
  if(![1,2].includes(span)||cursor+span>n||(span===2&&++merges>MAX_SPLIT_MERGES))throw Error('長距離分割の結合範囲不正');
  const t=rawTrack(p.raw,c.vehicle);
  cursor+=span;
  return t;
 });
 if(cursor!==n)throw Error('長距離分割の結合範囲不正');
 cursor=0;
 for(const [i,t] of tracks.entries()){
  const end=cursor+(e.parts[i].span??1);
  checkSplitPart(plan,stage,anchors,cursor,t,tracks[i-1],end);cursor=end;
 }
 const points=[],cues=[];let meters=0;
 for(const [i,t] of tracks.entries()){
  if(i&&(!eq(points.at(-1),t.points[0])||eq(points.at(-2),t.points[1])))throw Error('長距離分割の接続・折返し不一致');
  const offset=points.length-(i?1:0);
  for(const cue of t.cues){if(i&&cue.offset===0||i<tracks.length-1&&cue.offset===t.points.length-1)continue;cues.push({...cue,offset:cue.offset+offset});}
  for(const q of (i?t.points.slice(1):t.points))points.push(q);
  meters+=t.meters;
 }
 if(points.length>100000)throw Error('長距離分割経路の容量超過');
 return {points,cues,meters};
}
async function split(plan,stage,{query=client.query,netFetch=fetch,onRequest=()=>{},isCurrent=()=>true,onProgress=()=>{},custom=null,opts={},reverseSeed=null}={}){
 const c=plan.context,guard=()=>{if(!isCurrent())throw Object.assign(Error('計算条件が変更されました'),{code:'CANCELLED'})};
 guard();onProgress('長距離分割：一般道路の中継点を照合中…');guard();
 const general=client.profileName(c.vehicle,1);
 const annotate=(e,label)=>{if(e?.code==='CANCELLED')return e;return Object.assign(Error(label+'：'+String(e?.message||e)),{code:e?.code});};
 let seed,anchors;
 if(reverseSeed){
  anchors=splitAnchors(plan,stage,reverseSeed,true);seed=reverseSeed;
  onProgress('長距離分割：'+stage.id+' 往路の道路中継候補を再利用（帰路は新規計算）');
 }else{
  let r;
  try{r=await query([stage.from,stage.to],c.vehicle,1,netFetch,onRequest,null,{regionalRoad:true,allowCarFallback:false,reviewArrival:false,alternativeIndex:0});}
  catch(e){throw annotate(e,stage.id+' 分割用一般道路探索');}
  guard();if(r?.baseProfile!==general||!r.regionalEvidence)throw Error('分割用一般BRFの原典なし');
  seed=r.regionalEvidence;anchors=splitAnchors(plan,stage,seed);
 }
 const parts=[],relocations=[],originalAnchors=anchors.map(q=>q.slice());
 let previous=null,merges=0;
 const requestPart=async(from,to,label)=>{
  guard();
  let r;
  try{r=await query([from,to],c.vehicle,1,netFetch,onRequest,custom,{...opts,regionalRoad:true,allowCarFallback:false,reviewArrival:false,digStyle:c.style});}
  catch(e){throw annotate(e,stage.id+' '+label);}
  guard();if(r?.baseProfile!==c.profile||!r.regionalEvidence)throw Error('長距離分割BRFの原典なし');
  return {raw:r.regionalEvidence,t:rawTrack(r.regionalEvidence,c.vehicle)};
 };
 for(let i=0;i<anchors.length-1;i++){
  guard();onProgress('長距離分割：'+stage.id+' '+(i+1)+'/'+(anchors.length-1)+' 小区間（'+c.style+'）');guard();
  const from=previous?previous.points.at(-1).slice():anchors[i];
  const {raw,t}=await requestPart(from,anchors[i+1],(i+1)+'/'+(anchors.length-1)+' 小区間');
  try{checkSplitPart(plan,stage,anchors,i,t,previous);}
  catch(e){
   // Only remove an artificial split target, never a user stop or crossing.
   // Recompute both adjacent pieces as ONE continuous audited request.
   // No retry on service failures; no fabricated geometry or deleted road length.
   if(e.code!=='SPLIT_REVERSAL'||i===0||merges>=MAX_SPLIT_MERGES||(parts.at(-1)?.span??1)!==1)throw e;
   const before=parts.length>1?rawTrack(parts.at(-2).raw,c.vehicle):null;
   const start=before?before.points.at(-1).slice():anchors[i-1];
   if(c.vehicle===1&&reverseSeed){
    if(relocations.length>=MAX_SPLIT_RELOCATIONS)throw e;
    // Never merge long 125cc return searches. Try at most two nearby seed
    // vertices only for a geometry reversal, never retry a service failure.
    let recovered=null,lastError=e;
    for(const side of [1,-1]){
     let q;try{q=alternateAnchor(plan,seed,originalAnchors,i,side)}catch(err){lastError=err;continue}
     const trial=anchors.map(p=>p.slice());trial[i]=q;
     guard();onProgress('長距離分割：'+stage.id+' '+i+'–'+(i+1)+' 中継点変更・短区間再探索');guard();
     const left=await requestPart(start,q,i+'/'+(anchors.length-1)+' 中継点変更');
     try{checkSplitPart(plan,stage,trial,i-1,left.t,before,i);}
     catch(err){lastError=err;if(err.code==='SPLIT_REVERSAL')continue;throw err}
     const right=await requestPart(left.t.points.at(-1).slice(),anchors[i+1],(i+1)+'/'+(anchors.length-1)+' 中継点変更');
     try{checkSplitPart(plan,stage,trial,i,right.t,left.t);}
     catch(err){lastError=err;if(err.code==='SPLIT_REVERSAL')continue;throw err}
     recovered={q,side,left,right};break;
    }
    if(!recovered)throw lastError;
    anchors[i]=recovered.q;relocations.push({index:i,side:recovered.side});
    parts.pop();parts.push({profile:c.profile,raw:recovered.left.raw},{profile:c.profile,raw:recovered.right.raw});previous=recovered.right.t;
    continue;
   }
   merges++;
   guard();onProgress('長距離分割：'+stage.id+' '+i+'–'+(i+1)+' 中継点折返しのため2小区間を一体再探索（'+c.style+'）');guard();
   const joined=await requestPart(start,anchors[i+1],i+'–'+(i+1)+'/'+(anchors.length-1)+' 結合再探索');
   checkSplitPart(plan,stage,anchors,i-1,joined.t,before,i+1);
   parts.pop();parts.push({profile:c.profile,raw:joined.raw,span:2});previous=joined.t;
   continue;
  }
  parts.push({profile:c.profile,raw});previous=t;
 }
 const evidence={kind:SPLIT,seedProfile:general,seed,...(reverseSeed?{seedDirection:'reverse'}:{}),...(relocations.length?{relocations}:{}),anchors,parts},t=splitTrack(plan,stage,evidence);
 return {kind:stage.kind,profile:c.profile,...t,gpx:client.gpxFromTrack(t,'regional road split (planning only)'),evidence};
}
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
 const split=result.evidence?.kind===SPLIT,general=result.evidence?.kind===GENERAL,t=general?generalTrack(plan,stage,result.evidence):split?splitTrack(plan,stage,result.evidence):validate(plan,stage,result.evidence);
 if(!eq(t.points,result.points)||!eq(t.cues,result.cues)||t.meters!==result.meters||result.profile!==plan.context.profile||result.gpx!==client.gpxFromTrack(t,general?'regional general fallback (planning only)':split?'regional road split (planning only)':'regional endpoint repair (planning only)'))throw Error('端点補正経路と原典が一致しません');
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
const api={KIND,SPLIT,GENERAL,isComposite,validate,track,repair,shouldSplit,splitAnchors,split,generalFallback};root.BNaviRegionalEndpointRepair=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
