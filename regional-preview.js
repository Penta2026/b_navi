/* Phase 3 browser entry: experimental calculations only, never navigation adoption. */
(function(root){'use strict';
const styles=['beginner','general','explore','fasttravel_priority'];
let dataPromise=null,phase4Promise=null;
const phase4Enabled=()=>!!root.BNaviRegionalCrossingChoice&&new URLSearchParams(root.location.search).get('regionalPhase4')!=='0';
const phase4Potential=points=>phase4Enabled()&&Array.isArray(points)&&points.slice(1).some((p,i)=>root.BNaviRegionalShikoku.pair(points[i],p));
async function phase4Data(){
 if(!phase4Promise)phase4Promise=Promise.all(['seto','akashi','e76'].map(async id=>{const r=await fetch('./data/'+id+'_ic_reference.json');if(!r.ok)throw Error('四国横断資料取得失敗 HTTP '+r.status);return r.json()})).then(([seto,akashi,e76])=>({seto,akashi,e76})).catch(e=>{phase4Promise=null;throw e});
 return phase4Promise;
}
async function recordData(){const d=await data();return phase4Enabled()?{...d,...await phase4Data()}:d;}
function phase4Adapter(compiled){const rev=compiled.context.adapterRevision;return rev==='phase4-seto-dev1'?['seto',root.BNaviRegionalSeto]:rev==='phase4-akashi-dev1'?['akashi',root.BNaviRegionalAkashiNaruto]:rev==='phase4-e76-dev1'?['e76',root.BNaviRegionalE76]:null;}
async function data(){
 if(!dataPromise)dataPromise=Promise.all(['japan_coast_reference.json','regional_gateways.json'].map(async name=>{
  const r=await fetch('./data/'+name);if(!r.ok)throw Error('広域資料取得失敗 HTTP '+r.status);return r.json();
 })).then(([coast,gates])=>({hint:(()=>{const policy=root.BNaviRegionalRoutePlan,base=policy.makeLandHints(coast);return p=>policy.kanmonLandHint(base,p)})(),catalogue:root.BNaviRegionalGateways.createCatalogue(gates)})).catch(e=>{dataPromise=null;throw e});
 return dataPromise;
}
async function prepare({points,vehicle,journey,mode,style,custom,request,requiredCrossing}){
 const {hint,catalogue}=await data();
 const regions=points.map(p=>hint(p).region);
 if(phase4Enabled()&&vehicle<2&&root.BNaviRegionalShikoku.awajiCrossing(points)){
  const shikoku=points.some(p=>root.BNaviRegionalShikoku.mainland(p)==='shikoku');
  throw Error(shikoku?'125cc以下は大鳴門橋を通行できません。淡路島は明石～岩屋の対応船で本州から渡る必要があります。四国との接続は別航路で計画してください（工程5）。':'淡路島：明石～岩屋（淡路ジェノバライン）の125cc以下対応船が候補です。港・便の接続案内は工程5。明石海峡大橋は通行できません。');
 }
 if(phase4Potential(points)){
  const deps=await phase4Data(),geo=points.map((p,i)=>root.BNaviRegionalShikoku.mainland(p)||regions[i]);
  const spec={points,regions:geo,vehicle,journey,style:journey==='guide'?styles[mode]:style,options:{custom:custom??null,request:request??{}},ferryPolicy:'alternative',highwayPolicy:vehicle===2?'ask':'avoid'};
  const next=root.BNaviRegionalCrossingChoice.prepare(spec,deps);
  if(requiredCrossing!==undefined&&(journey!=='dig'||next.selection.dispatch!==requiredCrossing))throw Error('追加候補の横断条件が異なります');
  if(next.kind==='regional-runner')return next.compiled;
  if(next.kind==='legacy-shimanami'){
   if(next.selection.dispatch==='shimanami-moped')return null;
   // Only the existing island-local E76 adapter is supported at this point.
   if(root.BNaviShimanamiBigRouter?.potential(points,2))return null;
   throw Error('しまなみ高速を選択しました。広域IC接続の統合確認待ちです（工程4.5）');
  }
  if(next.kind==='pending'){
   const text=next.selection.legs.filter(l=>l.kind!=='road').map(l=>'区間'+l.index+'：'+(l.name||l.reason||l.id||'未解決')+(l.kind==='ferry-pending'?'（航路・港接続は工程5で確認。しまなみへの自動迂回なし）':'')).join('／');
   throw Error(text+'／'+(next.selection.dispatch==='mixed'?'複数横断の統合確認待ち':'横断条件の確認が必要です'));
  }
 }
 // Existing wide-area heuristic is supplementary, not a precise land classifier.
 const potential=points.slice(1).some((p,i)=>root.BNaviPublicBrouter.kanmon125Potential([points[i],p]));
 const crossing=regions.slice(1).some((r,i)=>[r,regions[i]].includes('honshu')&&[r,regions[i]].includes('kyushu'));
 if(!crossing&&!potential)return null;
 if(regions.some(r=>!r))throw Error('関門横断の島判定が不確実です。精密判定待ち');
 const policy=root.BNaviRegionalRoutePlan,runner=root.BNaviRegionalStageRunner;
 const spec={points,regions,vehicle,journey,style:journey==='guide'?styles[mode]:style,options:{custom:custom??null,request:request??{}},ferryPolicy:'avoid',highwayPolicy:vehicle===2?'ask':'avoid'};
 const plan=policy.plan(spec),selection={},approvals=[];
 if(requiredCrossing!==undefined&&(journey!=='dig'||requiredCrossing!==(vehicle===0?'kanmon-walk':'kanmon-road')))throw Error('横断条件不一致');
 const useHighway=vehicle===2&&journey==='guide'&&Number(mode)===3;
 const id=vehicle===0?'kanmon-walk':useHighway?'kanmon-highway':'kanmon-road';
 if(requiredCrossing!==undefined&&id!==requiredCrossing)throw Error('追加候補の横断計算を中止しました');
 for(const leg of plan.legs){
  if(leg.type==='road')continue;
  const index=leg.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===id);
  if(index<0)throw Error('関門以外の横断は工程3の対象外');
  selection[leg.index]=index;
 }
 approvals.push(id);
 const compiled=runner.compile({...spec,selection,approvals,catalogue,enableKanmonIC:useHighway,profileRevision:journey==='dig'?'phase6-20261217-v1':'phase3-20261217',adapterRevision:useHighway?'phase3-ic-preview-v5':'phase3-ic-preview-v3'});
 if(!compiled.executable)throw Error(compiled.unresolved.map(x=>x.reason).join('／'));
 return compiled;
}
// One short-lived local checkpoint per journey. No server upload, no auto-resume.
const STORE='bnavi.regional-preview.checkpoint.v1.',TTL=30*60*1000,MAX=1500000,MAX_RAW=16000000;
const ZIP='gzip:';
async function unpack(raw){
 if(typeof raw!=='string'||raw.length>MAX)throw Error('途中保存容量超過');
 if(!raw.startsWith(ZIP))return JSON.parse(raw);
 const bytes=Uint8Array.from(atob(raw.slice(ZIP.length)),c=>c.charCodeAt(0));
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),decoder=new TextDecoder();
 let size=0,out='';
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RAW)throw Error('途中保存展開容量超過');out+=decoder.decode(value,{stream:true});}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(out+decoder.decode());
}
async function saveLargeCheckpoint(journey,c){
 try{
  const raw=JSON.stringify(c);if(typeof CompressionStream!=='function')return false;
  const blob=new Blob([raw]);if(blob.size>MAX_RAW)return false;
  const bytes=new Uint8Array(await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  const packed=ZIP+btoa(binary);if(packed.length>MAX)return false;
  root.localStorage.setItem(STORE+journey,packed);return true;
 }catch{return false}
}
async function readCheckpoint(journey,compiled){
 try{
  const key=STORE+journey,raw=root.localStorage.getItem(key);
  if(!raw)return null;
  if(raw.length>MAX){root.localStorage.removeItem(key);return null}
  const c=await unpack(raw);
  if(c.version!==1||!Number.isFinite(c.createdAt)||Date.now()<c.createdAt||Date.now()-c.createdAt>=TTL||!Array.isArray(c.results)||!c.results.length||c.planKey!==root.BNaviRegionalStageRunner.planKey(compiled)||c.results.length>=compiled.stages.length){root.localStorage.removeItem(key);return null}
  return c;
 }catch{try{root.localStorage.removeItem(STORE+journey)}catch{}return null}
}
function saveCheckpoint(journey,c){
 try{const raw=JSON.stringify(c);if(raw.length>MAX)return false;root.localStorage.setItem(STORE+journey,raw);return true}catch{return false}
}
async function clearCheckpoint(journey,compiled){
 try{const key=STORE+journey,raw=root.localStorage.getItem(key);if(raw&&(await unpack(raw)).planKey===root.BNaviRegionalStageRunner.planKey(compiled)&&root.localStorage.getItem(key)===raw)root.localStorage.removeItem(key)}catch{}
}
async function preview(spec,{onProgress=()=>{},onBaseReady=()=>{},isCurrent=()=>true,preflight=null,endpointBindings=null,endpointRepair=false,forcePreflight=false}={}){
 let compiled=await prepare(spec);if(!compiled)return null;
 if(!isCurrent())throw Error('計算条件が変更されました');
 const journey=compiled.context.journey,phase4=phase4Adapter(compiled),connectorData=phase4?(await phase4Data())[phase4[0]]:null;
 const title=phase4?(phase4[0]==='seto'?'瀬戸大橋':phase4[0]==='e76'?'しまなみ高速':'明石・鳴門'):'関門';
 const runner=root.BNaviRegionalStageRunner,{hint}=await data();
 const canBind=journey==='dig'&&(typeof preflight==='function'||!!endpointBindings?.length);
 const region=p=>phase4?(root.BNaviRegionalShikoku?.mainland?.(p)||hint(p).region):hint(p).region;
 const sameRegion=(a,b)=>!!region(a)&&region(a)===region(b);
 const original=compiled;
 // Recover only a matching, unexpired binding from the same checkpoint.
 // A different plan or vehicle cannot silently reuse it.
 let recovered=false;
 if(canBind&&!endpointBindings){
  try{
   const raw=root.localStorage.getItem(STORE+journey);
   if(raw&&raw.length<=MAX){const c=await unpack(raw);
    if(c.originalPlanKey===runner.planKey(original)&&c.createdAt<=Date.now()&&Date.now()-c.createdAt<TTL&&Array.isArray(c.endpointBindings)){endpointBindings=c.endpointBindings;recovered=true;}
   }
  }catch{}
 }
 if(endpointBindings?.length){
  if(!canBind)throw Error('この横断では共通接続未対応');
  compiled=runner.bindEndpoints(original,endpointBindings,sameRegion);
 }
 let checkpoint=await readCheckpoint(journey,compiled);
 if(recovered&&!checkpoint){compiled=original;endpointBindings=null;}
 if(!isCurrent())throw Error('計算条件が変更されました');
 if((!checkpoint||forcePreflight)&&journey==='dig'&&typeof preflight==='function'&&!compiled.endpointBindings){
  const bindings=await preflight(compiled,{isCurrent,onProgress,sameRegion,collectBindings:canBind});
  if(!isCurrent())throw Error('計算条件が変更されました');
  if(canBind&&bindings?.length){compiled=runner.bindEndpoints(original,bindings,sameRegion);checkpoint=await readCheckpoint(journey,compiled);}
 }
 const adapter=root.BNaviRegionalKanmon;
 let stableBase=null,basePlan=null;
 if(journey==='dig'&&!phase4&&typeof adapter.stableBaselinePlan==='function'){
  basePlan=adapter.stableBaselinePlan(compiled);
  const baseKey='dig-stable-base',baseCheckpoint=await readCheckpoint(baseKey,basePlan);
  let baseSession,baseSaved=!!baseCheckpoint,baseLast=baseCheckpoint?.results.length??0,baseCancelled=false;
  const cancelBase=()=>{if(!baseCancelled){baseCancelled=true;baseSession?.cancel()}};
  const baseHandlers={stableBaseline:true,directBasic:true,onRepairProgress:msg=>{if(isCurrent())onProgress(msg);else cancelBase()},onProgress:s=>{
   if(!isCurrent()){cancelBase();return}
   if(s.completed>baseLast&&s.completed<s.total){baseSaved=saveCheckpoint(baseKey,baseSession.checkpoint());baseLast=s.completed;}
   onProgress('基本経路を確保 '+s.completed+'/'+s.total+' 区間'+(baseSaved?'（途中保存）':''));
  }};
  try{baseSession=adapter.create(basePlan,{...baseHandlers,checkpoint:baseCheckpoint})}
  catch(e){if(!baseCheckpoint)throw e;await clearCheckpoint(baseKey,basePlan);baseSaved=false;baseLast=0;if(!isCurrent())throw Error('計算条件が変更されました');baseSession=adapter.create(basePlan,baseHandlers)}
  stableBase=await baseSession.resume();
  if(!isCurrent())throw Error('計算条件が変更されました');
  if(stableBase.status!=='complete'){
   if(stableBase.completed){const c=baseSession.checkpoint();baseSaved=saveCheckpoint(baseKey,c)||await saveLargeCheckpoint(baseKey,c);}
   else if(baseCheckpoint&&stableBase.status==='needs-verification')await clearCheckpoint(baseKey,basePlan);
   throw Error('基本経路 '+stableBase.completed+'/'+stableBase.total+' 区間：'+(stableBase.failure?.stageId??'')+' '+(stableBase.failure?.message||stableBase.status)+(baseSaved?'／30分以内に同じ条件で再開できます':''));
  }
  // Verify complete return closure before any optional exploration.
  const basic=adapter.composeStable(compiled,stableBase,{status:'ready',results:[]});
  await clearCheckpoint(baseKey,basePlan);
  if(!isCurrent())throw Error('計算条件が変更されました');
  await onBaseReady({...basic,regionalPlan:compiled});
  if(!isCurrent())throw Error('計算条件が変更されました');
  onProgress('基本周遊を確保済み／ディグ経路を探索（失敗時は一般道路を保持）');
 }
 const checkpointWithBindings=()=>({...session.checkpoint(),...(compiled.endpointBindings?{originalPlanKey:runner.planKey(original),endpointBindings:compiled.endpointBindings}:{})});
 let cancelled=false,stored=!!checkpoint,lastSaved=checkpoint?.results.length??0,session;
 const handlers={checkpoint,onProgress:s=>{
  if(!isCurrent()){if(!cancelled){cancelled=true;session.cancel()}return}
  if(s.completed>lastSaved&&s.completed<s.total){
   stored=saveCheckpoint(journey,checkpointWithBindings());lastSaved=s.completed;
  }
  onProgress(title+'区間計算 '+s.completed+'/'+s.total+' 区間 '+s.status+(stored?'（端末に途中保存）':''));
 }};
 try{session=phase4?phase4[1].create(compiled,connectorData,handlers):root.BNaviRegionalKanmon.create(compiled,{...handlers,endpointRepair:endpointRepair||typeof preflight==='function',splitLongRoad:journey==='dig',stableBase,directBasic:true,onRepairProgress:msg=>{if(isCurrent())onProgress(msg);else session.cancel()}})}catch(e){
  if(checkpoint)await clearCheckpoint(journey,compiled);
  if(stableBase&&isCurrent())return {...adapter.composeStable(compiled,stableBase,{status:'failed',results:[]}),regionalPlan:compiled};
  throw e
 }
 const result=await session.resume();
 if(!isCurrent())throw Error('計算条件が変更されました');
 if(stableBase){
  const chosen=adapter.composeStable(compiled,stableBase,result);
  await clearCheckpoint(journey,compiled);
  return {...chosen,regionalPlan:compiled};
 }
 if(result.status==='complete'){await clearCheckpoint(journey,compiled);return {...result,regionalPlan:compiled}}
 if(result.status==='needs-verification'&&checkpoint&&result.completed===0){await clearCheckpoint(journey,compiled);throw Error('保存区間の再監査に失敗しました。再計算してください：'+(result.failure?.message||''))}
 if(result.completed>0){const c=checkpointWithBindings();stored=saveCheckpoint(journey,c)||await saveLargeCheckpoint(journey,c);}
 const error=Error(title+'区間計算 '+result.completed+'/'+result.total+' 区間保持：'+(result.failure?.stageId?'停止 '+result.failure.stageId+'／':'')+(result.failure?.message||result.status)+(stored?'／30分以内に同じ条件で再計算すると途中から再開できます':result.completed===0?'／完了済みの親区間なし。同じページでは成功した小区間を再利用できる場合があります':'／端末保存不可または上限超過。同じページの区間キャッシュのみ'));
 if(result.failure?.endpointCandidate)error.endpointCandidate=result.failure.endpointCandidate;
 throw error;
}
// Planning export keeps every audited road as a separate track and marks
// the pedestrian crossing as a reference-only walking track. Never join gaps.
function planningGpx(snapshot){
 const p=snapshot?.regionalPlan;
 if(snapshot?.status!=='complete'||snapshot.diagnosticOnly||!p?.executable||snapshot.completed!==p.stages.length||snapshot.total!==p.stages.length||snapshot.results?.length!==p.stages.length)throw Error('全区間の計算完了後にGPX保存できます');
 const names={road:'一般道','road-tunnel':'関門トンネル車道',highway:'関門橋・IC','push-walk':'関門人道（押し歩き・参考線）'};
 const runner=root.BNaviRegionalStageRunner;
 if(p.endpointBindings)runner.sharedPoints(p,snapshot.results,{complete:true});
 return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="B_Navi" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>区間別計画。押し歩きは参考線・エンジン停止。区間の隙間は接続しない。現地規制を確認。</desc></metadata>'+snapshot.results.map(({stage,result:r},i)=>{
  if(runner.planKey(stage)!==runner.planKey(p.stages[i])||!Object.hasOwn(names,stage.kind))throw Error('GPX区間不一致');
  runner.checkResult(stage,r,p.context);
  if(root.BNaviRegionalEndpointRepair?.isComposite(r.evidence))root.BNaviRegionalEndpointRepair.track(p,stage,r);
  const walk=stage.kind==='push-walk';
  if(walk&&(p.context.vehicle!==0||r.meters!==780||runner.planKey(r.points)!==runner.planKey([stage.from,stage.to])))throw Error('押し歩き区間不一致');
  return '<trk><name>'+stage.id+' '+(stage.kind==='highway'&&stage.crossingId==='seto-highway'?'瀬戸大橋・IC':stage.kind==='highway'&&stage.crossingId==='akashi-naruto'?'明石・鳴門・IC':stage.kind==='highway'&&stage.crossingId==='shimanami-highway'?'しまなみ高速・IC':stage.kind==='road'&&p.context.vehicle===2&&p.context.style==='fasttravel_priority'&&stage.crossingId==='kanmon-highway'?'高速優先道路':names[stage.kind])+'</name><desc>'+(walk?'押し歩き参考線・走行禁止':r.evidence?.kind==='regional-general-fallback-v1'&&stage.kind==='road'?'一般BRF補完・ディグ条件未反映':'監査済み道路区間')+'</desc><type>'+(walk?'walking-reference':'motorcycle')+'</type><trkseg>'+r.points.map(q=>'<trkpt lat="'+q[0]+'" lon="'+q[1]+'"/>').join('')+'</trkseg></trk>';
 }).join('')+'</gpx>';
}
root.BNaviRegionalPreview={preview,planningGpx,recordData,phase4Potential,enabled:()=>new URLSearchParams(root.location.search).get('regionalPhase3')!=='0'};
})(window);
