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
async function prepare({points,vehicle,journey,mode,style,custom,request}){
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
 const useHighway=vehicle===2&&root.confirm('関門橋の高速本線だけを試験計算しますか？\nOK：高速本線の診断のみ（IC・一般道・走行案内・GPXは対象外）\nキャンセル：関門トンネル車道の候補確認へ');
 const id=vehicle===0?'kanmon-walk':useHighway?'kanmon-highway':'kanmon-road';
 for(const leg of plan.legs){
  if(leg.type==='road')continue;
  const index=leg.candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===id);
  if(index<0)throw Error('関門以外の横断は工程3の対象外');
  selection[leg.index]=index;
 }
 if(!useHighway&&!root.confirm((vehicle===0?'関門人道（押し歩き）':'関門トンネル車道')+'を経由する有料横断の試験計算を行いますか？ 走行案内・GPX採用はしません。'))throw Error('横断計算を中止しました');
 approvals.push(id);
 if(useHighway)return {diagnosticOnly:true,plan,selection,approvals};
 const compiled=runner.compile({...spec,selection,approvals,catalogue,profileRevision:'phase3-20261217',adapterRevision:'phase3-preview-v1'});
 if(!compiled.executable)throw Error(compiled.unresolved.map(x=>x.reason).join('／'));
 return compiled;
}
async function preview(spec,{onProgress=()=>{},isCurrent=()=>true}={}){
 const compiled=await prepare(spec);if(!compiled)return null;
 if(!isCurrent())throw Error('計算条件が変更されました');
 let cancelled=false;
 const handlers={onProgress:s=>{if(!isCurrent()){if(!cancelled){cancelled=true;session.cancel()}return}onProgress((compiled.diagnosticOnly?'関門橋本線診断（全旅程ではない） ':'関門試験計算 ')+s.completed+'/'+s.total+' 区間 '+s.status);}};
 const session=compiled.diagnosticOnly?root.BNaviRegionalKanmon.createHighwayDiagnostic(compiled.plan,compiled.selection,compiled.approvals,handlers):root.BNaviRegionalKanmon.create(compiled,handlers);
 const result=await session.resume();
 if(!isCurrent())throw Error('計算条件が変更されました');
 if(result.status!=='complete')throw Error('関門試験計算 '+result.completed+'/'+result.total+' 区間保持：'+(result.failure?.message||result.status));
 return result;
}
root.BNaviRegionalPreview={preview,enabled:()=>new URLSearchParams(root.location.search).get('regionalPhase3')==='1'};
})(window);
