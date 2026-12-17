/* Stage 2: memory-only resumable computation core. NO network or guidance.
 * A trusted future adapter must independently verify route legality, crossing
 * gates, and BRF identity. A success flag from a remote server is insufficient.
 */
(function(root){'use strict';
const policy=root.BNaviRegionalRoutePlan||(typeof require==='function'?require('./regional-route-plan.js'):null);
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
const clone=x=>JSON.parse(JSON.stringify(x));
function canonical(x,depth=0){
 if(depth>30)throw Error('設定階層が深すぎます');
 if(x===null||typeof x==='boolean'||typeof x==='string')return JSON.stringify(x);
 if(typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);
 if(Array.isArray(x))return '['+x.map(v=>canonical(v,depth+1)).join(',')+']';
 if(x&&typeof x==='object'&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}';
 throw Error('設定値が不正です');
}
function meters(a,b){const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)));}
function eq(a,b){return valid(a)&&valid(b)&&a[0]===b[0]&&a[1]===b[1]}
const ERROR_TYPES={BROUTER_WATCHDOG:'service-paused',BROUTER_BACKOFF:'service-paused',CANCELLED:'cancelled',UNVERIFIED:'needs-verification'};
function errorKind(e){return ERROR_TYPES[e?.code]||(/watchdog|HTTP (403|429|502|503)|通信エラー|network|timeout|Failed to fetch/i.test(String(e?.message||e))?'service-paused':'failed')}
function issue(code,message){const e=Error(message);e.code=code;return e}
function compile({points,regions,vehicle,journey,style,options={},ferryPolicy='alternative',highwayPolicy='ask',excluded=[],selection={},approvals=[],profileRevision,adapterRevision,catalogue,enableKanmonIC=false}){
 if(typeof profileRevision!=='string'||!profileRevision||typeof adapterRevision!=='string'||!adapterRevision||!catalogue?.crossing||!Array.isArray(approvals))throw Error('BRF・アダプター・資料の識別が必要です');
 canonical(options); // reject lossy/non-JSON options before cloning
 const plan=policy.plan({points,regions,vehicle,journey,style,options,ferryPolicy,highwayPolicy,excluded});
 const stages=[],unresolved=[];
 const add=(kind,from,to,leg,extra={})=>stages.push({id:'s'+(stages.length+1),kind,from:[...from],to:[...to],leg,...extra});
 for(const leg of plan.legs){
  if(leg.type==='unresolved'){unresolved.push({leg:leg.index,reason:leg.reason});continue}
  if(leg.type==='road'){if(!eq(leg.from,leg.to))add('road',leg.from,leg.to,leg.index);continue}
  // Never silently pick a paid crossing, even if it is the only candidate.
  const chosen=selection[leg.index];
  const candidate=Number.isInteger(chosen)?leg.candidates[chosen]:null;
  if(!candidate){unresolved.push({leg:leg.index,reason:'横断候補の明示選択が必要'});continue}
  const edges=candidate.crossings;
  let previous=leg.from;
  const next=[];
  for(const edge of edges){
   if(!approvals.includes(edge.id)){unresolved.push({leg:leg.index,reason:edge.id+'の利用確認が必要'});break}
   if(edge.id==='kanmon-highway'&&enableKanmonIC===true&&vehicle===2){
    const ic=root.BNaviRegionalIC||(typeof require==='function'?require('./regional-ic.js'):null);
    if(!ic){unresolved.push({leg:leg.index,reason:'関門IC資料未読込'});break}
    const direction=edge.from==='honshu'?'honshu-to-kyushu':'kyushu-to-honshu',ref=ic.reference(direction);
    if(!eq(previous,ref.entry))next.push({kind:'road',from:previous,to:ref.entry,gateRole:'approach',crossingId:edge.id,referenceOnly:true});
    next.push({kind:'highway',from:ref.entry,to:ref.exit,crossingId:edge.id,direction,referenceOnly:true,referenceRevision:ic.revision});
    previous=ref.exit;continue;
   }
   const refs=catalogue.crossing(edge.id,edge.from,edge.to,vehicle);
   // Stage 2 can split known Kanmon reference gates. No other location
   // gets fabricated coordinates, and no crossing has an operational adapter.
   if(!['kanmon-walk','kanmon-road'].includes(edge.id)||!valid(refs.entry?.point)||!valid(refs.exit?.point)){
    unresolved.push({leg:leg.index,reason:edge.id+'：車両接続点または専用アダプターの照合待ち'});break;
   }
   if(!eq(previous,refs.entry.point))next.push({kind:'road',from:previous,to:refs.entry.point,gateRole:'approach',crossingId:edge.id,referenceOnly:true});
   next.push({kind:edge.kind,from:refs.entry.point,to:refs.exit.point,crossingId:edge.id,referenceOnly:true});
   previous=refs.exit.point;
  }
  if(unresolved.some(x=>x.leg===leg.index))continue;
  if(!eq(previous,leg.to))next.push({kind:'road',from:previous,to:leg.to,gateRole:'departure',crossingId:edges.at(-1).id,referenceOnly:true});
  for(const x of next){const {kind,from,to,...extra}=x;add(kind,from,to,leg.index,extra)}
 }
 // A plan with unresolved legs is not executable, even if some are roads.
 const context={vehicle,journey,style,profile:plan.profile,options:plan.options,profileRevision,adapterRevision,catalogueRevision:catalogue.revision,ferryPolicy,highwayPolicy,...(stages.some(s=>s.kind==='highway'&&s.crossingId==='kanmon-highway')?{icRevision:stages.find(s=>s.kind==='highway').referenceRevision}:{})};
 return {version:1,context,stages,unresolved,points:clone(points),executable:!unresolved.length&&stages.length>0,navigable:false};
}
const nonGeometry=s=>['ferry','moped-bridge-reference'].includes(s.kind);
function checkResult(stage,result,context){
 // Non-road transfer events carry endpoints only in the plan, never geometry.
 if(nonGeometry(stage)){
  if(context.adapterRevision!=='phase5-ferry-dev1'||!valid(stage.from)||!valid(stage.to)||!result||result.kind!==stage.kind||!Array.isArray(result.points)||result.points.length||result.meters!==0||result.gpx!==null||!Array.isArray(result.cues)||result.cues.length||result.referenceOnly!==true||result.profile!==null||result.eventId!==stage.eventId)throw Error('非走行区間に道路形状・案内を混入できません');
  return;
 }
 if(!result||result.kind!==stage.kind||!Array.isArray(result.points)||result.points.length<2||result.points.length>100000||!result.points.every(valid)||!Number.isFinite(result.meters)||result.meters<=0)throw Error('区間結果の形状・距離が不正です');
 if(stage.kind==='highway-diagnostic'&&(context.diagnosticOnly!==true||context.vehicle!==2||stage.referenceOnly!==true||result.profile!==context.profile))throw Error('高速道路試験条件不一致');
 const road=stage.kind==='road'||stage.kind==='road-tunnel'||stage.kind==='highway';
 const limit=stage.kind==='highway'&&stage.crossingId==='kanmon-highway'?12:stage.kind==='highway'&&['seto-highway','akashi-naruto','shimanami-highway'].includes(stage.crossingId)?15:['seto-highway','akashi-naruto','shimanami-highway'].includes(stage.crossingId)?30:stage.referenceOnly?120:300;
 // IC seams remain 30m, but original user pins use the ordinary road
 // tolerance. Never connect the gap with synthetic geometry; loop closure
 // and stage joins retain their existing 30m limit.
 const icRoad=stage.kind==='road'&&['seto-highway','akashi-naruto','shimanami-highway'].includes(stage.crossingId);
 const startLimit=stage.portFrom?15:stage.bridgeFrom?25:icRoad&&stage.gateRole==='approach'?300:limit,endLimit=stage.portTo?15:stage.bridgeTo?25:icRoad&&stage.gateRole==='departure'?300:limit;
 const startGap=meters(result.points[0],stage.from),endGap=meters(result.points.at(-1),stage.to);
 if(stage.sharedFrom!==undefined&&startGap>SHARED_LIMIT||stage.sharedTo!==undefined&&endGap>SHARED_LIMIT)throw issue('UNVERIFIED','共通道路接続点から30mを超えています');
 if(startGap>startLimit||endGap>endLimit)throw Error('指定区間の端点と経路が一致しません（始点 '+Math.round(startGap)+'m／'+startLimit+'m、終点 '+Math.round(endGap)+'m／'+endLimit+'m）');
 if(road){
  if(result.profile!==context.profile||typeof result.gpx!=='string'||!result.gpx||!Array.isArray(result.cues)||result.cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=result.points.length||!eq(c.point,result.points[c.offset])))throw Error('道路BRF・GPX・案内指示の整合性が不正です');
 }else if(result.gpx!=null||!Array.isArray(result.cues)||result.cues.length||result.referenceOnly!==true)throw Error('非走行区間を走行GPX・案内指示に混入できません');
}
function createCache({maxEntries=60,maxPoints=300000,ttlMs=30*60*1000,clock=()=>Date.now()}={}){
 if(!Number.isInteger(maxEntries)||maxEntries<1||!Number.isInteger(maxPoints)||maxPoints<2||!Number.isFinite(ttlMs)||ttlMs<=0)throw Error('キャッシュ条件が不正です');
 const map=new Map();let total=0;
 function remove(k){const old=map.get(k);if(old){total-=old.points;map.delete(k)}}
 return {get(k){const item=map.get(k);if(!item)return null;if(clock()-item.time>=ttlMs){remove(k);return null}map.delete(k);map.set(k,item);return clone(item.result)},
  put(k,result,time=clock()){const n=result.points.length,now=clock();if(n>maxPoints||!Number.isFinite(time)||time>now||now-time>=ttlMs||map.get(k)?.time>time)return;remove(k);map.set(k,{result:clone(result),time,points:n});total+=n;while(map.size>maxEntries||total>maxPoints)remove(map.keys().next().value)},
  clear(){map.clear();total=0},size:()=>map.size};
}
function key(context,stage){
 // Exact ordered points (not rounded), direction, crossing role, and every
 // setting. No leg index/id so repeated identical road requests can share.
 const {id,leg,...rest}=stage;
 // Regional Dig alternatives only change ordinary roads in the final leg.
 // The full plan identity remains distinct for checkpoint restoration.
 const req=context.options?.request;
 if(req?.regionalDigAlternative&&!(stage.kind==='road'&&stage.leg===req.regionalDigAlternativeLeg)){
  const {regionalDigAlternative,regionalDigAlternativeLeg,...request}=req;
  context={...context,options:{...context.options,request}};
 }
 return canonical({context,stage:rest});
}
function planKey(compiled){return canonical(compiled)}
// 6.1d. Original pins remain in plan.points; only eligible user road ends change.
// Same coordinate request in both directions; actual returned points must match.
const SHARED_LIMIT=30, BIND_LIMIT=600;
function fixedEnd(s,side){return s.kind!=='road'||(side==='from'?s.portFrom||s.bridgeFrom||s.gateRole==='departure':s.portTo||s.bridgeTo||s.gateRole==='approach');}
function bindEndpoints(plan,bindings,sameRegion){
 if(!Array.isArray(bindings)||!bindings.length)return plan;
 if(!plan?.executable||!['dig','guide'].includes(plan.context?.journey)||!Array.isArray(plan.points)||plan.points.length<3||!eq(plan.points[0],plan.points.at(-1))||plan.endpointBindings||typeof sameRegion!=='function'||bindings.length>plan.points.length-1)throw Error('共通道路接続の計画条件不正');
 const p=clone(plan),map=new Map(),fixed=p.stages.flatMap(s=>[...['from','to'].filter(side=>fixedEnd(s,side)).map(side=>s[side]),...(s.mopedStage?.via??[])]);
 for(const b of bindings){
  if(!b||!Number.isInteger(b.index)||b.index<0||b.index>=p.points.length-1||map.has(b.index)||!valid(b.requested)||!valid(b.road)||!eq(b.requested,p.points[b.index])||!Number.isSafeInteger(b.wayId)||b.wayId<=0||!sameRegion(b.requested,b.road)||meters(b.requested,b.road)>BIND_LIMIT||Math.round(meters(b.requested,b.road))!==b.meters)throw Error('共通道路接続の座標・距離不正');
  if(fixed.some(q=>eq(q,b.requested)||eq(q,b.road))||p.points.some((q,i)=>i!==b.index&&!(b.index===0&&i===p.points.length-1)&& (eq(q,b.requested)||meters(q,b.road)<1)))throw Error('固定接続・重複地点は共通化できません');
  if([...map.values()].some(x=>meters(x.road,b.road)<1))throw Error('共通道路接続の重複');
  map.set(b.index,{index:b.index,requested:b.requested.slice(),road:b.road.slice(),meters:b.meters,wayId:b.wayId});
 }
 const counts=new Map();
 for(const s of p.stages)for(const side of ['from','to']){
  if(fixedEnd(s,side))continue;
  const index=p.points.findIndex(q=>eq(q,s[side])),b=map.get(index);
  if(!b)continue;
  if(s.mopedStage){
   if(s.mopedStage[side+'Role']!=='user'||!eq(s.mopedStage[side],s[side]))throw Error('原付橋接続の固定点は変更できません');
   s.mopedStage[side]=b.road.slice();
  }
  s[side]=b.road.slice();s[side==='from'?'sharedFrom':'sharedTo']=index;
  const n=counts.get(index)||{from:0,to:0};n[side]++;counts.set(index,n);
 }
 for(const [i] of map){const n=counts.get(i);if(!n||n.from!==1||n.to!==1)throw Error('往復の道路接続点を共通化できません');}
 if(p.stages.some(s=>eq(s.from,s.to)))throw Error('共通道路接続で区間が消失します');
 p.endpointBindings=[...map.values()].sort((a,b)=>a.index-b.index);
 return p;
}
function sharedPoints(plan,results,{complete=false}={}){
 const found=new Map(),counts=new Map();
 for(const x of results){
  const s=x.stage,r=x.result;
  for(const side of ['from','to']){
   const id=s[side==='from'?'sharedFrom':'sharedTo'];if(id===undefined)continue;
   const b=plan.endpointBindings?.find(x=>x.index===id),point=side==='from'?r.points[0]:r.points.at(-1);
   if(!b||!eq(s[side],b.road)||!valid(point)||meters(point,b.road)>SHARED_LIMIT)throw issue('UNVERIFIED','共通道路接続点から30mを超えています');
   if(found.has(id)&&!eq(found.get(id),point))throw issue('UNVERIFIED','往路・復路の道路接続点が一致しません。別道路への吸着を拒否しました');
   found.set(id,point.slice());counts.set(id,(counts.get(id)||0)+1);
  }
 }
 if(complete)for(const b of plan.endpointBindings||[])if(counts.get(b.index)!==2)throw issue('UNVERIFIED','共通道路接続の往復監査が未完了');
 return [...found].sort((a,b)=>a[0]-b[0]).map(([index,road])=>({index,road}));
}
// Offer a user-stop candidate only, never alter an audited crossing seam.
// This is a proposal, not a verified facility entrance or a route adoption.
function endpointCandidate(plan,stage,offsets){
 if(plan?.context?.journey!=='dig'||stage?.kind!=='road'||!Array.isArray(plan.points)||!Array.isArray(offsets))return null;
 for(const x of offsets){
  if(!x||!['from','to'].includes(x.side)||!valid(x.requested)||!valid(x.road)||!eq(stage[x.side],x.requested))continue;
  if(x.side==='from'&&(stage.portFrom||stage.bridgeFrom||stage.gateRole==='departure')||x.side==='to'&&(stage.portTo||stage.bridgeTo||stage.gateRole==='approach'))continue;
  const distance=Math.round(meters(x.requested,x.road));
  if(distance<=300||distance>1500||distance!==x.meters)continue;
  const indices=plan.points.map((p,i)=>eq(p,x.requested)?i:-1).filter(i=>i>=0);
  if(!indices.length||!(indices.length===1&&indices[0]>0&&indices[0]<plan.points.length-1||indices.length===2&&indices[0]===0&&indices[1]===plan.points.length-1))continue;
  const index=indices[0],road=x.road.map(v=>Number(v.toFixed(6)));
  if(plan.points.some((p,i)=>!indices.includes(i)&&meters(p,road)<1))continue;
  return {index,side:x.side,requested:x.requested.slice(),road,meters:distance};
 }
 return null;
}
const CHECKPOINT_TTL=30*60*1000;
function createSession(compiled,{execute,verify,cache=createCache(),onProgress=()=>{},checkpoint=null,clock=()=>Date.now()}={}){
 if(!compiled?.executable||compiled.unresolved?.length||!compiled.stages?.length||typeof execute!=='function'||typeof verify!=='function')throw Error('未解決の旅程・未検証アダプターでは実行できません');
 const p=clone(compiled),results=new Map();let status='ready',failure=null,busy=false,epoch=0,controller=null;
 const identity=planKey(p),createdAt=checkpoint?.createdAt??clock();
 let pending=null;
 if(checkpoint!==null){
  if(checkpoint.version!==1||checkpoint.planKey!==identity||!Number.isFinite(createdAt)||clock()<createdAt||clock()-createdAt>=CHECKPOINT_TTL||!Array.isArray(checkpoint.results)||checkpoint.results.length>=p.stages.length)throw Error('再開資料の条件・期限が一致しません');
  let count=0;
  for(const [i,x] of checkpoint.results.entries()){
   if(!x||canonical(x.stage)!==canonical(p.stages[i]))throw Error('再開資料の区間順序が不正です');
   checkResult(p.stages[i],x.result,p.context);count+=x.result.points.length;
   if(count>300000)throw Error('再開資料が大きすぎます');
  }
  pending=clone(checkpoint.results);
 }
 function join(previous,prev,stage,result){
  if(prev&&(nonGeometry(previous)||nonGeometry(stage))){const a=nonGeometry(previous)?previous.to:prev.points.at(-1),b=nonGeometry(stage)?stage.from:result.points[0],limit=previous.kind==='ferry'||stage.kind==='ferry'?15:25;if(meters(a,b)>limit)throw issue('UNVERIFIED','乗船・橋接続不一致。直線補完しません');return;}
  if(prev&&!(p.context.diagnosticOnly===true&&stage.kind==='highway-diagnostic'&&previous.kind==='highway-diagnostic')&&meters(prev.points.at(-1),result.points[0])>(stage.crossingId==='kanmon-highway'||previous.crossingId==='kanmon-highway'?15:['seto-highway','akashi-naruto','shimanami-highway'].includes(stage.crossingId)||['seto-highway','akashi-naruto','shimanami-highway'].includes(previous.crossingId)?30:stage.referenceOnly||previous.referenceOnly?120:30))throw issue('UNVERIFIED','区間接続を確認できません。直線補完しません');
 }
 const snapshot=()=>({status,total:p.stages.length,completed:results.size,nextStage:p.stages.find(s=>!results.has(s.id))?.id||null,failure:failure&&clone(failure),results:p.stages.filter(s=>results.has(s.id)).map(s=>({stage:clone(s),result:clone(results.get(s.id))})),navigable:false,diagnosticOnly:p.context.diagnosticOnly===true});
 const notify=()=>{try{onProgress(snapshot())}catch{/* display errors must not restart routing */}};
 function cancel(){epoch++;if(controller)controller.abort();status='cancelled';notify()}
 async function resume(){
  if(busy)throw Error('区間計算は実行中です');
  if(status==='complete')return snapshot();
  busy=true;status='running';failure=null;const token=++epoch;controller=new AbortController();
  const signal=controller.signal;
  const current=()=>token===epoch&&!signal.aborted;
  try{
   if(pending!==null){
    try{
     if(clock()-createdAt>=CHECKPOINT_TTL)throw Error('再開資料の期限切れ');
     for(const [i,x] of pending.entries()){
      if(!current())throw issue('CANCELLED','計算を中止しました');
      checkResult(x.stage,x.result,p.context);
      if(await verify(clone(x.stage),clone(x.result),clone(p.context),{signal,cached:true})!==true)throw Error('保存区間の再監査不合格');
      if(i)join(pending[i-1].stage,pending[i-1].result,x.stage,x.result);
     }
     if(!current())throw issue('CANCELLED','計算を中止しました');
     sharedPoints(p,pending);
     for(const x of pending){results.set(x.stage.id,clone(x.result));cache.put(key(p.context,x.stage),x.result,createdAt)}
     pending=null;notify();
    }catch(e){if(!current())throw issue('CANCELLED','計算を中止しました');throw issue('UNVERIFIED','保存区間を復元できません：'+String(e?.message||e));}
   }
   for(const stage of p.stages){
    if(!current())throw issue('CANCELLED','計算を中止しました');
    if(results.has(stage.id))continue;
    const k=key(p.context,stage);let result=cache.get(k),cached=!!result;
    try{
     notify();
     if(!current())throw issue('CANCELLED','計算を中止しました');
     if(!cached)result=await execute(clone(stage),clone(p.context),{signal});
     if(!current())throw issue('CANCELLED','計算を中止しました');
     checkResult(stage,result,p.context);
     // Re-run trusted independent verification even for cached responses.
     if(await verify(clone(stage),clone(result),clone(p.context),{signal,cached})!==true)throw issue('UNVERIFIED','区間監査に合格していません');
     if(!current())throw issue('CANCELLED','計算を中止しました');
     const previous=p.stages[p.stages.indexOf(stage)-1],prev=previous&&results.get(previous.id);
     join(previous,prev,stage,result);
     if(p.endpointBindings)sharedPoints(p,[...p.stages.filter(s=>results.has(s.id)).map(s=>({stage:s,result:results.get(s.id)})),{stage,result}]);
     // Never cache invalid or cancelled output.
     if(!cached)cache.put(k,result);
     results.set(stage.id,clone(result));notify();
    }catch(e){
     if(!current())throw issue('CANCELLED','計算を中止しました');
     status=errorKind(e);failure={stageId:stage.id,leg:stage.leg,kind:status,message:String(e?.message||e).slice(0,500)};
     if(e?.code==='BROUTER_ENDPOINT_MISMATCH'){
      const candidate=endpointCandidate(p,stage,e.endpointOffsets);
      if(candidate)failure.endpointCandidate=candidate;
     }
     notify();return snapshot();
    }
   }
   if(p.endpointBindings)sharedPoints(p,p.stages.map(stage=>({stage,result:results.get(stage.id)})),{complete:true});
   status='complete';notify();return snapshot();
  }catch(e){status=errorKind(e);failure={kind:status,message:String(e?.message||e)};notify();return snapshot()}
  finally{busy=false;controller=null}
 }
 return Object.freeze({resume,cancel,snapshot,checkpoint:()=>({version:1,planKey:identity,createdAt,results:snapshot().results})});
}
const api={compile,createCache,createSession,key,errorKind,checkResult,planKey,endpointCandidate,bindEndpoints,sharedPoints};root.BNaviRegionalStageRunner=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
