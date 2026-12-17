/* Phase 3 browser entry: experimental calculations only, never navigation adoption. */
(function(root){'use strict';
const styles=['beginner','general','explore','fasttravel_priority'];
let dataPromise=null;
async function data(){
 if(!dataPromise)dataPromise=Promise.all(['japan_coast_reference.json','regional_gateways.json'].map(async name=>{
  const r=await fetch('./data/'+name);if(!r.ok)throw Error('広域資料取得失敗 HTTP '+r.status);return r.json();
 })).then(([coast,gates])=>({hint:root.BNaviRegionalRoutePlan.makeLandHints(coast),catalogue:root.BNaviRegionalGateways.createCatalogue(gates)})).catch(e=>{dataPromise=null;throw e});
 return dataPromise;
}
async function prepare({points,vehicle,journey,mode,style,custom,request,requiredCrossing}){
 const {hint,catalogue}=await data();
 const regions=points.map(p=>hint(p).region);
 // Existing wide-area heuristic is supplementary, not a precise land classifier.
 const potential=points.slice(1).some((p,i)=>root.BNaviPublicBrouter.kanmon125Potential([points[i],p]));
 const crossing=regions.slice(1).some((r,i)=>[r,regions[i]].includes('honshu')&&[r,regions[i]].includes('kyushu'));
 if(!crossing&&!potential)return null;
 if(regions.some(r=>!r))throw Error('関門横断の島判定が不確実です。精密判定待ち');
 const policy=root.BNaviRegionalRoutePlan,runner=root.BNaviRegionalStageRunner;
 const spec={points,regions,vehicle,journey,style:journey==='guide'?styles[mode]:style,options:{custom:custom??null,request:request??{}},ferryPolicy:'avoid',highwayPolicy:vehicle===2?'ask':'avoid'};
 const plan=policy.plan(spec),selection={},approvals=[];
 if(requiredCrossing!==undefined&&(journey!=='dig'||!(vehicle===0?['kanmon-walk']:vehicle===1?['kanmon-road']:['kanmon-road','kanmon-highway']).includes(requiredCrossing)))throw Error('横断条件不一致');
 const useHighway=requiredCrossing!==undefined?requiredCrossing==='kanmon-highway'&&root.confirm('関門橋経由の追加候補を試験計算しますか？'):vehicle===2&&root.confirm('関門橋・IC経由の全区間を試験計算しますか？\nOK：関門橋経由（走行案内・GPX採用なし）\nキャンセル：関門トンネル車道の候補確認へ');
 const id=vehicle===0?'kanmon-walk':useHighway?'kanmon-highway':'kanmon-road';
 if(requiredCrossing!==undefined&&id!==requiredCrossing)throw Error('追加候補の横断計算を中止しました');
 for(const leg of plan.legs){
  if(leg.type==='road')continue;
  const index=leg.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===id);
  if(index<0)throw Error('関門以外の横断は工程3の対象外');
  selection[leg.index]=index;
 }
 if(!useHighway&&!root.confirm((vehicle===0?'関門人道（押し歩き）':'関門トンネル車道')+'を経由する有料横断の試験計算を行いますか？ 走行案内・GPX採用はしません。'))throw Error('横断計算を中止しました');
 approvals.push(id);
 const compiled=runner.compile({...spec,selection,approvals,catalogue,enableKanmonIC:useHighway,profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v1'});
 if(!compiled.executable)throw Error(compiled.unresolved.map(x=>x.reason).join('／'));
 return compiled;
}
// One short-lived local checkpoint per journey. No server upload, no auto-resume.
const STORE='bnavi.regional-preview.checkpoint.v1.',TTL=30*60*1000,MAX=1500000;
function readCheckpoint(journey,compiled){
 try{
  const key=STORE+journey,raw=root.localStorage.getItem(key);
  if(!raw)return null;
  if(raw.length>MAX){root.localStorage.removeItem(key);return null}
  const c=JSON.parse(raw);
  if(c.version!==1||!Number.isFinite(c.createdAt)||Date.now()<c.createdAt||Date.now()-c.createdAt>=TTL||!Array.isArray(c.results)||!c.results.length||c.planKey!==root.BNaviRegionalStageRunner.planKey(compiled)||c.results.length>=compiled.stages.length){root.localStorage.removeItem(key);return null}
  return c;
 }catch{try{root.localStorage.removeItem(STORE+journey)}catch{}return null}
}
function saveCheckpoint(journey,c){
 try{const raw=JSON.stringify(c);if(raw.length>MAX)return false;root.localStorage.setItem(STORE+journey,raw);return true}catch{return false}
}
function clearCheckpoint(journey,compiled){
 try{const key=STORE+journey,raw=root.localStorage.getItem(key);if(raw&&JSON.parse(raw).planKey===root.BNaviRegionalStageRunner.planKey(compiled))root.localStorage.removeItem(key)}catch{}
}
async function preview(spec,{onProgress=()=>{},isCurrent=()=>true}={}){
 const compiled=await prepare(spec);if(!compiled)return null;
 if(!isCurrent())throw Error('計算条件が変更されました');
 const journey=compiled.context.journey;
 let checkpoint=readCheckpoint(journey,compiled);
 if(checkpoint&&!root.confirm('保存済み '+checkpoint.results.length+'/'+compiled.stages.length+' 区間を再監査し、残りから再開しますか？')){clearCheckpoint(journey,compiled);throw Error('再開を中止しました。次の計算で新規計算できます');}
 if(!isCurrent())throw Error('計算条件が変更されました');
 let cancelled=false,stored=!!checkpoint,lastSaved=checkpoint?.results.length??0,session;
 const handlers={checkpoint,onProgress:s=>{
  if(!isCurrent()){if(!cancelled){cancelled=true;session.cancel()}return}
  if(s.completed>lastSaved&&s.completed<s.total){
   stored=saveCheckpoint(journey,session.checkpoint());lastSaved=s.completed;
  }
  onProgress('関門試験計算 '+s.completed+'/'+s.total+' 区間 '+s.status+(stored?'（端末に途中保存）':''));
 }};
 try{session=root.BNaviRegionalKanmon.create(compiled,handlers)}catch(e){if(checkpoint)clearCheckpoint(journey,compiled);throw e}
 const result=await session.resume();
 if(!isCurrent())throw Error('計算条件が変更されました');
 if(result.status==='complete'){clearCheckpoint(journey,compiled);return {...result,regionalPlan:compiled}}
 if(result.status==='needs-verification'&&checkpoint&&result.completed===0){clearCheckpoint(journey,compiled);throw Error('保存区間の再監査に失敗しました。再計算してください：'+(result.failure?.message||''))}
 if(result.completed>0){stored=saveCheckpoint(journey,session.checkpoint());}
 throw Error('関門試験計算 '+result.completed+'/'+result.total+' 区間保持：'+(result.failure?.message||result.status)+(stored?'／30分以内に同じ条件で再計算すると途中から再開できます':'／端末保存不可または上限超過。同じページの区間キャッシュのみ'));
}
root.BNaviRegionalPreview={preview,recordData:data,enabled:()=>new URLSearchParams(root.location.search).get('regionalPhase3')!=='0'};
})(window);
