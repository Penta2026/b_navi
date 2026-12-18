/* Reverse touring: request a new legal route, never reverse raw voice hints. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function turns(cues){let left=0,right=0;for(const c of cues||[]){if(/^(left|slight left|sharp left)$/.test(c.desc))left++;if(/^(right|slight right|sharp right)$/.test(c.desc))right++;}return {left,right}}
function direction(points){if(!points?.length||C.meters(points[0],points.at(-1))>50)return 'unknown';let area=0;const p=points[0];for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];area+=(a[1]-p[1])*(b[0]-p[0])-(b[1]-p[1])*(a[0]-p[0])}return Math.abs(area)<1e-8?'unknown':area>0?'left':'right'}
function rank(candidates){if(candidates.length<2)return candidates;const best=candidates[0],score=c=>{const t=turns(c.track?.cues||c.guidance?.flatMap(g=>g.turnCues)||c.sections?.flatMap(s=>s.cues||[]));const points=c.track?.points||c.sections?.flatMap(s=>s.points);return t.right-t.left+(direction(points)==='right'?1:0)};const eligible=candidates.filter(c=>c.overlap.ratio<=best.overlap.ratio+.02&&c.meters<=best.meters*1.05&&score(c)<score(best)).sort((a,b)=>score(a)-score(b));return eligible.length?[eligible[0],...candidates.filter(c=>c!==eligible[0])]:candidates}
function anchors(points,stops=[],limit=52){const reversed=points.slice().reverse(),required=stops.slice().reverse(),cum=[0];for(let i=1;i<reversed.length;i++)cum.push(cum[i-1]+C.meters(reversed[i-1],reversed[i]));const slots=Math.max(0,limit-required.length);const marked=required.map((p,i)=>{let j=0;if(i===required.length-1)j=reversed.length-1;else if(i){let min=Infinity;for(let k=0;k<reversed.length;k++){const d=C.meters(p,reversed[k]);if(d<min){min=d;j=k}}}return {p,j,mandatory:true}});for(let i=1;i<marked.length;i++)if(marked[i].j<marked[i-1].j)throw Error('逆方向の経由順序を確認できません');for(let i=1;i<=slots;i++){const target=cum.at(-1)*i/(slots+1);let j=cum.findIndex(x=>x>=target);if(j>0&&j<reversed.length-1&&!marked.some(m=>m.j===j))marked.push({p:reversed[j],j})}return marked.sort((a,b)=>a.j-b.j||Number(b.mandatory)-Number(a.mandatory)).map(x=>x.p)}
async function rebuild(record,query,access){if(record.version!==1)throw Error('島渡りの往復逆転は次工程で対応します');const stops=record.stops.slice().reverse(),requested=anchors(record.track.points,record.stops);const r=await query(requested,record);const meters=C.verifyTrack(r.track,requested);if(meters>record.baselineMeters*C.DISTANCE_POLICY.max)throw Error('逆方向の経路が距離上限を超えました');if(typeof access==='function'){access(stops,record.vehicle,false);access(r.track.points,record.vehicle,true)}return {...record,stops,track:r.track,meters}}
// Pair each reversed planned stage with its original counterpart. Reject a changed
// stage structure rather than silently dropping a bridge or switching ICs.
function pairStages(stages,sections){if(stages.length!==sections.length)throw Error('逆方向の区間構成が一致しません');return stages.map((s,i)=>{const old=sections[sections.length-1-i];if(s.type!==old.type||C.meters(s.from,old.points.at(-1))>300||C.meters(s.to,old.points[0])>300||s.type==='bridge'&&s.bridgeIndex!==old.bridgeIndex)throw Error('逆方向の橋・道路接続が一致しません');return old})}
function roadAnchors(stage,old,limit=16){const p=anchors(old.points,[stage.to,stage.from],limit);if(stage.via?.length){for(const v of stage.via){if(!p.some(q=>C.meters(q,v)<5)){let j=1,best=Infinity;for(let i=1;i<p.length;i++){const gap=C.meters(p[i-1],v)+C.meters(v,p[i])-C.meters(p[i-1],p[i]);if(gap<best){best=gap;j=i}}p.splice(j,0,v)}}}return p}
function checkAnchors(track,requested){let from=0;for(const p of requested){let found=false;for(let i=from;i<track.points.length;i++){if(C.meters(p,track.points[i])<=100){found=true;from=i;break}}if(!found)throw Error('逆方向の道路経由点を確認できません')}}
async function rebuildIsland(record,{router,geometry,refs,big,large,island,query,bridgePreview,isCurrent=()=>true,onProgress=()=>{}}){
const stops=record.stops.slice().reverse(),check=()=>{if(!isCurrent())throw Error('逆転処理を中止しました')};check();
if(record.version===2){const stages=router.plan(stops,record.vehicle,geometry,refs),pairs=pairStages(stages,record.sections);const byKey=new Map(stages.map((s,i)=>[JSON.stringify([s.type,s.checkpoint,s.from,s.to]),pairs[i]]));const result=await router.compose(stops,record.vehicle,1,{geometry,refs,bridgePreview,onProgress,query:async(p,v,m,s)=>{check();const old=byKey.get(JSON.stringify([s.type,s.checkpoint,s.from,s.to]));if(!old)throw Error('島内逆方向区間未確認');const requested=roadAnchors(s,old);const r=await query(requested,record,s);check();checkAnchors(r.track,requested);return r}});check();return island.validate(island.fromCandidate(result,{...record,stops}),router,geometry,refs)}
if(record.version===3){const stages=large.plan(stops,router,big,record.gates),pairs=pairStages(stages,record.sections),sections=[];for(let i=0;i<stages.length;i++){check();const s=stages[i];onProgress({index:i+1,total:stages.length});const requested=s.type==='highway'?[s.from,s.to]:roadAnchors(s,pairs[i]);const track=s.type==='road'&&C.meters(s.from,s.to)<2?{points:[s.from,s.to],cues:[]}:(await query(requested,record,s)).track;check();const verified=large.checkTrack(s,track,big,refs);if(s.type==='road')checkAnchors(verified,requested);sections.push({...s,...verified})}return large.validate({...record,stops,sections},router,big,refs)}
throw Error('島渡りの保存形式が不正です')}
function spliceTrack(prefix,suffix){if(C.meters(prefix.points.at(-1),suffix.points[0])>25)throw Error('元の道路への接続が確認できません');const n=prefix.points.length;return {points:[...prefix.points,...suffix.points],cues:[...(prefix.cues||[]).filter(c=>c.desc!=='destination'),...(suffix.cues||[]).filter(c=>c.desc!=='start').map(c=>({...c,offset:c.offset+n}))]}}
function tail(track,index){return {points:track.points.slice(index),cues:(track.cues||[]).filter(c=>c.offset>=index).map(c=>({...c,offset:c.offset-index}))}}
async function localDetour({track,progress,limit,origin,targets,query,manual}){if(!Number.isInteger(progress)||!Number.isInteger(limit)||limit>=track.points.length||limit<=progress)throw Error('復帰区間を確認できません');const forward=track.points.slice(Math.max(0,progress-1),limit+1);const avoid=manual.plan(origin,forward,targets);let dist=0,join=-1;for(let i=progress+1;i<=limit;i++){dist+=C.meters(track.points[i-1],track.points[i]);if(dist>=650&&C.meters(track.points[i],avoid.point)>avoid.radius+65){join=i;break}}if(join<0)throw Error('次の経由地までに復帰できる道路がありません');const r=await query([origin,track.points[join]],avoid);manual.verify(r.track.points,avoid);if(C.meters(r.track.points[0],origin)>35||C.meters(r.track.points.at(-1),track.points[join])>25||C.length(r.track.points)>Math.max(2500,dist*3))throw Error('迂回経路が長すぎるか接続できません');return {track:spliceTrack(r.track,tail(track,join)),connector:r.track,join,avoid}}
// Mid-trip rotation: never force a return via the original outbound arm.
// Join the reverse order at the last outstanding checkpoint; retain reverse
// geometry between outstanding checkpoints. If none remain, keep the original
// return arm. A connector is a new legal road, not an invented reversed line.
function orderedStopIndices(points,stops){
 let from=0;return stops.map((p,i)=>{if(i===0)return 0;if(i===stops.length-1)return points.length-1;let best=-1,min=Infinity;for(let j=from;j<points.length;j++){const d=C.meters(p,points[j]);if(d<min){min=d;best=j}if(min<=100&&d>min+120)break}if(best<0||min>100)throw Error('経由地の経路位置を確認できません');from=best;return best});
}
function midPlan({track,progress,origin,stops,targetIndex}){
 const p=track?.points;if(!Array.isArray(p)||p.length<3||!Number.isInteger(progress)||progress<0||progress>=p.length-1||C.meters(origin,p[progress])>35)throw Error('現在の周遊位置を確認できません');
 if(!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>=stops.length-1)throw Error('経由地の通過状態が不正です');
 const ids=orderedStopIndices(p,stops),base=stops[0],pending=stops.slice(targetIndex+1,-1).reverse();
 if(!pending.length)return {targets:[base],requested:[origin,base],keepReturn:true,referenceMeters:C.length(p.slice(progress))};
 const blocks=[{type:'connector',requested:[origin,pending[0]]}];
 for(let i=stops.length-2;i>targetIndex+1;i--){const pts=p.slice(ids[i-1],ids[i]+1);if(pts.length<2)throw Error('逆方向ブロックが不正です');blocks.push({type:'reverse',requested:anchors(pts,[stops[i-1],stops[i]],16)})}
 blocks.push({type:'connector',requested:[pending.at(-1),base]});
 return {targets:[...pending,base],blocks,requested:[...blocks[0].requested,...blocks.slice(1).flatMap(b=>b.requested.slice(1))]};
}
async function midReverse({track,progress,origin,stops,targetIndex,baselineMeters,query,access,isCurrent=()=>true}){
 const plan=midPlan({track,progress,origin,stops,targetIndex});if(plan.keepReturn)return {keepReturn:true,targets:plan.targets};
 let t=null;for(const b of plan.blocks){if(!isCurrent())throw Error('走行状態が変わりました');const r=await query(b.requested,b);if(!isCurrent())throw Error('走行状態が変わりました');verifySessionTrack(r.track,b.requested[0],b.requested.at(-1),25);checkAnchors(r.track,b.requested);if(access)access(r.track.points);t=t?spliceTrack(t,r.track):r.track;}
 const meters=C.length(t.points);if(meters<=0||meters>baselineMeters*C.DISTANCE_POLICY.max)throw Error('逆方向の残り距離が上限を超えています');return {track:t,targets:plan.targets,meters};
}
/* Session-only island reverse. Split planning from installation; no mutation of the saved loop. */
function islandMidPlan(record,{origin,targetIndex,track,progress,sectionIndex,router,stages}){
 if(![2,3].includes(record.version)||!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>=record.stops.length-1)throw Error('島渡りの進行状態が不正です');
 const s=stages[sectionIndex],p=track?.points;
 if(!s||s.type!=='road'||s.wide||s.mainlandCrossing||!Number.isInteger(s.island)||s.island<0||s.island>5)throw Error('島内一般道でのみ逆転できます');
 if(!Number.isInteger(progress)||!p?.[progress]||C.meters(origin,p[progress])>35)throw Error('案内経路上の現在位置を確認できません（35m以内）');
 // The active validated road section determines island identity, not nearest island centre.
 const original=record.sections[sectionIndex];if(!original||original.type!=='road'||!original.points?.length||!router.inArea?.(origin)&&router.journeyRegion(origin)!==s.island)throw Error('島内一般道区間を確認できません');
 if(C.meters(origin,record.sections[sectionIndex].points[0])<100||C.meters(origin,record.sections[sectionIndex].points.at(-1))<100)throw Error('橋・IC・区間端の近くでは逆転できません');
 const base=record.stops[0],pending=record.stops.slice(targetIndex+1,-1).reverse();
 const targets=[...pending,base],points=[origin,...targets];
 if(points.length>52)throw Error('経由地が多すぎます');
 return {points,targets,sectionIndex,originRegion:s.island,keepReturn:!pending.length};
}
function verifySessionTrack(track,from,to,maxEnd=100){
 if(!Array.isArray(track?.points)||track.points.length<2||track.points.length>100000||!track.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))||C.meters(track.points[0],from)>35||C.meters(track.points.at(-1),to)>maxEnd)throw Error('逆方向の接続が不正です');
 if(!Array.isArray(track.cues)||track.cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=track.points.length||typeof c.desc!=='string'))throw Error('逆方向の案内指示が不正です');
}
async function islandMidReverse(record,o){
 const {router,geometry,refs,big,large,query,bridgePreview,isCurrent=()=>true,onProgress=()=>{}}=o;
 const check=()=>{if(!isCurrent())throw Error('走行状態が変わりました')};
 const oldStages=record.version===2?router.plan(record.stops,record.vehicle,geometry,refs):large.plan(record.stops,router,big,record.gates);
 const plan=islandMidPlan(record,{...o,stages:oldStages});check();if(plan.keepReturn)return plan;
 // For each reversed checkpoint-to-checkpoint block, pair the original stages
 // by occurrence, not merely bridge ID (outbound and inbound can share a bridge).
 const pairs=new Map();const n=record.stops.length-2;
 for(let cp=2;cp<plan.points.length-1;cp++){const originalCheckpoint=n-cp+2;const old=oldStages.map((s,i)=>({...s,original:record.sections[i]})).filter(s=>s.checkpoint===originalCheckpoint).reverse();pairs.set(cp,old);}
 const stageKey=s=>JSON.stringify([s.type,s.checkpoint,s.from,s.to]);const matched=new Map();
 function pairBlock(stages){for(const [cp,old] of pairs){const fresh=stages.filter(s=>s.checkpoint===cp);if(fresh.length!==old.length)throw Error('逆方向の橋・IC区間構成が一致しません');fresh.forEach((s,i)=>{const o=old[i];if(s.type!==o.type||C.meters(s.from,o.to)>30||C.meters(s.to,o.from)>30||s.type==='bridge'&&s.bridgeIndex!==o.bridgeIndex)throw Error('逆方向の疑似拠点が一致しません');matched.set(stageKey(s),o.original)})}}
 function requestedFor(s,p){let old=matched.get(stageKey(s));if(!old&&s.type==='road'){const candidates=oldStages.map((o,i)=>({o,i})).filter(({o})=>o.type==='road'&&C.meters(s.from,o.to)<=25&&C.meters(s.to,o.from)<=25);if(candidates.length===1){old=record.sections[candidates[0].i];matched.set(stageKey(s),old)}}return old&&s.type==='road'?roadAnchors(s,old):p;}
 // Reverse the actual outstanding destination order using fresh legal roads.
 // A same-island first target is valid; do not require crossing a bridge unnecessarily.
 const guarded=async(p,s)=>{check();const requested=requestedFor(s,p);const r=await query(requested,record,s);check();verifySessionTrack(r.track,requested[0],requested.at(-1),s.toRole==='bridge'?25:100);if(matched.has(stageKey(s))&&s.type==='road')checkAnchors(r.track,requested);return r};
 let sections,guidance=null;
 if(record.version===2){
  const regionOptions={originRegion:plan.originRegion};
  pairBlock(router.plan(plan.points,record.vehicle,geometry,refs,regionOptions));
  const r=await router.compose(plan.points,record.vehicle,1,{geometry,refs,bridgePreview,onProgress,originRegion:plan.originRegion,query:(p,v,m,s)=>guarded(p,s)});
  const report=router.verifyPlan(r,plan.points);if(!report.ok)throw Error(report.errors.join('／'));
  sections=r.sections;guidance=r.guidance;
 }else{
  // large.plan expects a closed loop. Build each open leg with a temporary
  // closed pair, retain only its outbound checkpoint, then renumber.
  const stages=[];
  for(let i=1;i<plan.points.length;i++){
   const a=plan.points[i-1],b=plan.points[i];
   const region=i===1?plan.originRegion:router.journeyRegion(a);if(region===router.journeyRegion(b)){stages.push({type:'road',from:a,to:b,checkpoint:i,checkpointEnd:true,island:region,wide:false});continue}
   const pair=large.plan([a,b,a],router,big,record.gates,i===1?{originRegion:region}:undefined);
   stages.push(...pair.filter(s=>s.checkpoint===1).map(s=>({...s,checkpoint:i})));
  }
  if(!stages.length||stages.length>36)throw Error('逆転区間数が不正です');pairBlock(stages);
  sections=[];
  for(let i=0;i<stages.length;i++){
   const s=stages[i];check();onProgress({index:i+1,total:stages.length});
   const t=s.type==='road'&&C.meters(s.from,s.to)<2?{points:[s.from,s.to],cues:[]}:(await guarded([s.from,s.to],s)).track;
   const verified=large.checkTrack(s,t,big,refs);
   if(sections.length&&C.meters(sections.at(-1).points.at(-1),verified.points[0])>30)throw Error('逆転区間の接続が不正です');
   sections.push({...s,...verified,label:s.type==='highway'?'しまなみ高速接続':'逆方向一般道',color:s.type==='highway'?'#287a9c':'#7957b5',width:5});
  }
 }
 check();const meters=sections.reduce((n,s)=>n+C.length(s.points),0);
 if(!Number.isFinite(meters)||meters<=0||meters>record.baselineMeters*C.DISTANCE_POLICY.max)throw Error('逆方向の残り距離が上限を超えています');
 if(C.meters(sections[0].points[0],o.origin)>35)throw Error('現在地との接続が不正です');
 return {...plan,sections,guidance,meters};
}

const api={islandMidPlan,islandMidReverse,turns,direction,rank,anchors,rebuild,pairStages,roadAnchors,checkAnchors,rebuildIsland,spliceTrack,tail,localDetour,midPlan,midReverse};root.BNaviDigReverse=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
