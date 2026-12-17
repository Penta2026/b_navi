/* Phase 5.4: explicit ferry itinerary using the existing audited stage runner.
 * Ferry events contain NO geometry, road distance, GPX or voice cues.
 * Port handoffs are on land; last metres of boarding follow staff instructions.
 * Planning preview only, not a navigable route or a sailing guarantee. */
(function(root){'use strict';
const get=(n,p)=>root[n]||(typeof require==='function'?require(p):null);
const F=get('BNaviFerryCatalogue','./regional-ferry.js'),U=get('BNaviFerryChoice','./regional-ferry-choice.js'),P=get('BNaviRegionalRoutePlan','./regional-route-plan.js'),C=get('BNaviRegionalCrossingChoice','./regional-crossing-choice.js'),S=get('BNaviRegionalShikoku','./regional-shikoku.js'),Port=get('BNaviFerryPortRoad','./regional-ferry-port-road.js'),R=get('BNaviRegionalStageRunner','./regional-stage-runner.js'),client=get('BNaviPublicBrouter','./public-brouter-client.js'),D=get('BNaviRegionalDig','./regional-dig.js'),L=get('BNaviDigLoop','./dig-loop-core.js'),moped=get('BNaviShimanamiWebRouter','./shimanami-web-router.js');
const copy=x=>JSON.parse(JSON.stringify(x)),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),fail=m=>{throw Error('フェリー旅程：'+m)};
const highways={'seto-highway':['seto','BNaviRegionalSeto','./regional-seto.js','querySetoCrossing'],'akashi-naruto':['akashi','BNaviRegionalAkashiNaruto','./regional-akashi.js','queryAkashiNarutoCrossing'],'shimanami-highway':['e76','BNaviRegionalE76','./regional-e76.js','queryE76Crossing']};
const marker=s=>['ferry','moped-bridge-reference'].includes(s.kind);
function highway(id,deps){const h=highways[id];if(!h||!deps[h[0]])fail('高速接続資料なし');return {api:get(h[1],h[2]),data:deps[h[0]],query:h[3]};}
function compile(spec,selected,deps){
 const {points,vehicle,journey,style,options={}}=spec;
 const national=!!deps.nationalFerry&&selected?.catalogueRevision===deps.nationalFerry.revision;
 const ferry=national?deps.nationalFerry:deps.ferry,ports=national?(deps.nationalPorts??deps.ports):deps.ports,audits=national?(deps.nationalAudits??deps.audits):deps.audits;
 const regions=U.classify(points,S);if(regions.some(x=>!x))fail('陸地判定不確実');
 const plan=F.plan(ferry,{points,regions,vehicle,journey,style});
 if(selected?.catalogueRevision!==ferry.revision||!Array.isArray(selected.choices))fail('選択資料が一致しません');
 const cross=plan.legs.filter(l=>l.kind==='crossing');
 if(selected.choices.length!==cross.length||new Set(selected.choices.map(c=>c.index)).size!==cross.length||!selected.choices.some(c=>c.kind==='ferry'))fail('横断選択不一致');
 const stages=[],add=(kind,from,to,leg,extra={})=>{if(kind==='road'&&eq(from,to))return;stages.push({id:'s'+(stages.length+1),kind,from:copy(from),to:copy(to),leg,...extra});};
 const gate=id=>{const p=ports.port(id);if(!p||!p.vehicleClasses.includes(vehicle))fail('車種・港接続未確認 '+id);
 // Require a real two-direction 125cc handoff smoke test before using any
 // port reference. Other classes are independently road-audited on request.
 if(Port.readiness(ports,audits,id,1).status!=='road-handoff-tested')fail('港の実道路接続未検証 '+id);
 return p;};
 for(const l of plan.legs){
  if(l.kind==='road'){add('road',l.from,l.to,l.index);continue;}
  const chosen=selected.choices.find(x=>x.index===l.index);if(!chosen)fail('選択なし');
  if(chosen.kind==='ferry'){
   const c=l.candidates.find(x=>x.id===chosen.id);
   if(!c||!eq(c,chosen.candidate))fail('航路選択不一致');
   const first=gate(c.legs[0].from.id),last=gate(c.legs.at(-1).to.id);
   add('road',l.from,first.gate.point,l.index,{portTo:first.id,referenceRevision:first.sourceSha256});
   for(const [i,v] of c.legs.entries()){
    const a=gate(v.from.id),b=gate(v.to.id);
    if(i&&c.legs[i-1].to.id!==v.from.id)fail('異なる港での乗継');
    add('ferry',a.gate.point,b.gate.point,l.index,{eventId:l.index+':'+i+':'+v.routeId,routeId:v.routeId,portFrom:a.id,portTo:b.id,fromName:v.from.name,toName:v.to.name,source:v.source,vessel:v.vessel,minutes:v.minutes,boarding:v.boarding,notes:v.notes,referenceOnly:true});
   }
   add('road',last.gate.point,l.to,l.index,{portFrom:last.id,referenceRevision:last.sourceSha256});
  }else if(chosen.kind==='road'){
   if([l.fromRegion,l.toRegion].includes('kyushu')){
    if(![l.fromRegion,l.toRegion].every(r=>r==='honshu'||r==='kyushu')||!deps.catalogue)fail('関門道路接続資料なし');
    const name=vehicle===0?'関門トンネル人道（押し歩き）':'関門の既存道路案内';
    if(chosen.name!==name)fail('関門道路横断選択不一致');
    const id=vehicle===0?'kanmon-walk':'kanmon-road',spec={points:[l.from,l.to],regions:[l.fromRegion,l.toRegion],vehicle,journey:'guide',style:'general',ferryPolicy:'avoid',highwayPolicy:'avoid',options:{}};
    const policy=P.plan(spec),idx=policy.legs[0].candidates.findIndex(c=>c.crossings.length===1&&c.crossings[0].id===id);
    const sub=R.compile({...spec,selection:{1:idx},approvals:[id],catalogue:deps.catalogue,profileRevision:'phase3-20261217',adapterRevision:'phase3-ic-preview-v3'});
    if(!sub.executable)fail('関門道路横断が未確認');
    for(const st of sub.stages){const {id,leg,kind,from,to,...extra}=st;add(kind,from,to,l.index,extra)}
    continue;
   }
   const c=C.chooseLeg({from:l.from,to:l.to,fromRegion:l.fromRegion,toRegion:l.toRegion,vehicle,ferryPolicy:'avoid',highwayPolicy:vehicle===2?'ask':'avoid'},deps);
   if(!['highway','moped-bridge'].includes(c.kind)||c.name!==chosen.name)fail('道路横断選択不一致');
   if(c.kind==='highway'){
    const h=highway(c.id,deps),v=h.api.reference(h.data,c.direction);
    add('road',l.from,v.entry,l.index,{crossingId:c.id,gateRole:'approach',referenceOnly:true});
    add('highway',v.entry,v.exit,l.index,{crossingId:c.id,direction:c.direction,referenceRevision:h.data.sourceSha256,referenceOnly:true});
    add('road',v.exit,l.to,l.index,{crossingId:c.id,gateRole:'departure',referenceOnly:true});
   }else{
    if(!deps.geometry||!deps.refs)fail('しまなみ原付参考資料なし');
    for(const [i,s] of moped.plan([l.from,l.to],vehicle,deps.geometry,deps.refs).entries()){
     if(s.type==='bridge')add('moped-bridge-reference',s.from,s.to,l.index,{eventId:l.index+':bridge:'+i,bridgeIndex:s.bridgeIndex,name:s.name,forward:s.forward,referenceOnly:true});
     else add('road',s.from,s.to,l.index,{bridgeFrom:s.fromRole==='bridge',bridgeTo:s.toRole==='bridge',mopedStage:copy(s)});
    }
   }
  }else fail('横断種類不正');
 }
 if(!stages.length||!stages.some(s=>s.kind==='ferry'))fail('船区間なし');
 return {version:1,points:copy(points),stages,unresolved:[],executable:true,navigable:false,context:{vehicle,journey,style,profile:P.profileFor(vehicle,journey,style),options:copy(options),profileRevision:'phase3-20261217',adapterRevision:'phase5-ferry-dev1',catalogueRevision:ferry.revision,portRevision:ports.revision,auditRevision:audits.revision,selection:copy(selected)}};
}
function regionMatch(a,b){const [x,y]=U.classify([a,b],S);return !!x&&x===y;}
function bind(plan,bindings){
 if(!bindings?.length)return plan;
 // Preserve the original selected ferry/bridge itinerary and all port references.
 const bound=R.bindEndpoints(plan,bindings,regionMatch);
 for(const st of bound.stages){
  if(!st.mopedStage)continue;
  for(const side of ['from','to']){
   const id=st[side==='from'?'sharedFrom':'sharedTo'];if(id===undefined)continue;
   const b=bound.endpointBindings.find(x=>x.index===id);
   if(moped.journeyRegion(b.requested)!==moped.journeyRegion(b.road))fail('原付島内の接続地域が異なります');
  }
 }
 return bound;
}
function rebuild(plan,deps){
 const c=plan.context;
 const original=compile({points:plan.points,vehicle:c.vehicle,journey:c.journey,style:c.style,options:c.options},c.selection,deps);
 return bind(original,plan.endpointBindings);
}
function baselineFor(plan,deps){
 const c=plan.context;
 return bind(compile({points:plan.points,vehicle:c.vehicle,journey:'guide',style:'general',options:{}},c.selection,deps),plan.endpointBindings);
}
function compareShared(p,a,b){
 if(p.endpointBindings&&!eq(a.sharedRoadPoints,b.sharedRoadPoints))fail('一般基準・候補間の実道路接続点が異なります');
}
function event(s){return {kind:s.kind,eventId:s.eventId,points:[],meters:0,gpx:null,cues:[],profile:null,referenceOnly:true};}
function verifyStage(s,r,c,deps){
 if(marker(s))return eq(r,event(s));
 if(s.kind==='push-walk')return c.vehicle===0&&s.crossingId==='kanmon-walk'&&r.referenceOnly===true&&r.gpx===null&&r.meters===780&&eq(r.points,[s.from,s.to])&&eq(r.cues,[]);
 const t=client.trackFromGeoJSON(r.evidence);if(!eq(t.points,r.points)||!eq(t.cues,r.cues)||t.meters!==r.meters)return false;
 if(s.kind==='highway'){const h=highway(s.crossingId,deps);return h.api.audit(h.data,r.evidence,t,s.direction).sourceSha256===s.referenceRevision;}
 if(s.kind==='road-tunnel')return [1,2].includes(c.vehicle)&&s.crossingId==='kanmon-road'&&client.auditKanmon125(r.evidence,t,[s.from,s.to]).tunnelRows===1;
 if(s.mopedStage)moped.validateRoad(s.mopedStage,t);
 return client.auditRegionalRoad(r.evidence,t,c.vehicle).roadOnly===true;
}
function create(compiled,deps,{query=client.query,netFetch=fetch,onProgress=()=>{},isCurrent=()=>true,checkpoint=null,cache,alternative=0}={}){
 const c=compiled.context,mode=c.journey==='dig'?1:['beginner','general','explore','fasttravel_priority'].indexOf(c.style);
 // Rebuild to protect restored/modified plans, including selected port IDs.
 if(!eq(compiled,rebuild(compiled,deps)))fail('計画再構成不一致');
 if(![0,1,2].includes(alternative)||alternative&&c.journey!=='dig')fail('候補条件不正');
 const check=()=>{if(!isCurrent())throw Error('計算中止');};
 const verify=(s,r)=>verifyStage(s,r,c,deps);
 async function execute(s,ctx,{signal}){
  check();if(signal.aborted)fail('中止');
  if(marker(s))return event(s);
  if(s.kind==='push-walk')return {kind:s.kind,points:[s.from,s.to],meters:780,cues:[],gpx:null,referenceOnly:true};
  let r;
  if(s.kind==='highway'){const h=highway(s.crossingId,deps);r=await client[h.query](h.data,s.direction,netFetch);}
  else r=await query(s.mopedStage?.via?[s.from,...s.mopedStage.via,s.to]:[s.from,s.to],c.vehicle,mode,netFetch,null,c.options.custom??null,{regionalRoad:s.kind==='road',regionalTunnel:s.kind==='road-tunnel',allowCarFallback:false,...(c.journey==='dig'?{digStyle:c.style,alternativeIndex:s.kind==='road'&&s.leg===compiled.points.length-1?alternative:0}:{})});
  check();if(signal.aborted)fail('中止');
  if(!r?.track||r.baseProfile!==(s.kind==='highway'?'bn_big_general':c.profile))fail('BRF不一致');
  return {kind:s.kind,points:r.track.points,meters:r.track.meters,cues:r.track.cues,gpx:r.gpx,profile:c.profile,evidence:r.regionalEvidence};
 }
 return R.createSession(compiled,{execute,verify,checkpoint,onProgress,...(cache?{cache}:{})});
}
function summarize(p,snapshot,alternative=0){
 if(snapshot?.status!=='complete'||snapshot.results.length!==p.stages.length||snapshot.navigable!==false)fail(snapshot?.failure?.message||'区間未完了');
 const sections=[],events=[];let meters=0,seaMinutes=0,known=true;
 for(const [i,x] of snapshot.results.entries()){
  const s=p.stages[i],r=x.result;if(!eq(s,x.stage))fail('区間順序不一致');R.checkResult(s,r,p.context);
  if(marker(s)){events.push(copy(s));if(s.kind==='ferry'){if(s.minutes===null)known=false;else seaMinutes+=s.minutes;}
   sections.push({kind:s.kind,type:s.kind==='ferry'?'ferry':'bridge',points:[],label:s.kind==='ferry'?'⛴ '+s.fromName+' → '+s.toName+(s.minutes===null?'':('（約'+s.minutes+'分・待ち別）')):'橋参考：'+s.name,source:s.source??null,referenceOnly:true,gpx:null});
  }else if(s.kind==='push-walk'){
   sections.push({kind:s.kind,type:'walk',points:copy(r.points),meters:r.meters,label:'関門人道（押し歩き参考）',referenceOnly:true,color:'#b87925',dash:'6 6',gpx:null});
  }else{meters+=r.meters;sections.push({kind:s.kind,type:'road',points:copy(r.points),meters:r.meters,label:s.kind==='highway'?'高速横断':s.kind==='road-tunnel'?'関門トンネル車道':s.portTo?'乗船港への道路':s.portFrom?'下船港からの道路':'一般道路',color:'#7957b5',width:5,gpx:null});}
 }
 const roads=sections.filter(s=>s.points.length);if(!roads.length)fail('道路なし');
 const closure=p.context.journey==='dig'?L.meters(roads[0].points[0],roads.at(-1).points.at(-1)):null;if(closure!==null&&closure>30)fail('周遊帰着不一致');
 const sharedRoadPoints=p.endpointBindings?R.sharedPoints(p,snapshot.results,{complete:true}):null;
 return {meters,sections,events,seaMinutes:known?seaMinutes:null,overlap:D.overlapSections(sections),closureMeters:closure,...(sharedRoadPoints?{sharedRoadPoints}:{}),alternative,navigable:false,sourceSnapshot:copy(snapshot)};
}
function planningGpx(item){
 if(item?.navigable!==false||!item.sections?.length)fail('計画GPXなし');
 const roads=item.sections.filter(s=>['road','highway','road-tunnel'].includes(s.kind)&&s.points.length>=2);
 if(!roads.length)fail('道路なし');
 return '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="B_Navi" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>道路区間別の計画GPX。船・原付橋参考区間を除外。乗船・下船は現地誘導。</desc></metadata>'+roads.map((s,i)=>'<trk><name>Road '+(i+1)+'</name><trkseg>'+s.points.map(p=>'<trkpt lat="'+p[0]+'" lon="'+p[1]+'"/>').join('')+'</trkseg></trk>').join('')+'</gpx>';
}
async function calculate(spec,selected,deps,opts={}){
 let p=compile(spec,selected,deps);
 const current=opts.isCurrent??(()=>true);
 if(spec.journey==='dig'&&typeof opts.preflight==='function'){
  if(!current())fail('計算中止');
  const bindings=await opts.preflight(p,{isCurrent:current,onProgress:opts.onPreflightProgress??(()=>{}),sameRegion:regionMatch,collectBindings:true});
  if(!current())fail('計算中止');
  p=bind(p,bindings);
 }
 const run=async(plan,alternative=0)=>summarize(plan,await create(plan,deps,{...opts,alternative}).resume(),alternative);
 if(spec.journey==='guide')return {plan:p,item:await run(p),navigable:false};
 const primary=await run(p),baselinePlan=baselineFor(p,deps),baseline=await run(baselinePlan);
 compareShared(p,primary,baseline);
 const budget=L.applyDistanceBudget(baseline.meters,[primary]);
 return {plan:p,baselinePlan,baseline,candidates:budget.accepted,rejected:budget.rejected,navigable:false};
}
async function load(bridgeData,netFetch=fetch){
 const [raw,ref,audits,extra,nref,naudit]=await Promise.all(['ferry_catalogue','ferry_port_road_reference','ferry_port_road_audit','ferry_national_catalogue','ferry_national_port_reference','ferry_national_port_audit'].map(async n=>{const r=await netFetch('./data/'+n+'.json');if(!r.ok)fail('資料取得 HTTP '+r.status);return r.json()}));
 const ferry=F.createCatalogue(raw),nationalFerry=F.extend(raw,extra);return {...bridgeData,ferry,nationalFerry,ports:Port.catalogue(ref,ferry),audits,nationalPorts:Port.catalogue({...nref,ports:[...ref.ports,...nref.ports]},nationalFerry),nationalAudits:{...naudit,checks:[...audits.checks,...naudit.checks]}};
}
function revalidate(plan,snapshot,deps){
 const c=plan.context,rebuilt=rebuild(plan,deps);
 if(!eq(plan,rebuilt))fail('保存計画の再構成不一致');
 const item=summarize(plan,snapshot);
 for(const [i,x] of snapshot.results.entries()){
  if(!verifyStage(x.stage,x.result,c,deps))fail('保存道路原典の再監査不合格');
  if(i){const prev=snapshot.results[i-1],a=marker(prev.stage)?prev.stage.to:prev.result.points.at(-1),b=marker(x.stage)?x.stage.from:x.result.points[0],limit=x.stage.kind==='ferry'||prev.stage.kind==='ferry'?15:marker(x.stage)||marker(prev.stage)?25:30;if(L.meters(a,b)>limit)fail('保存区間の接続不一致');}
 }
 return item;
}
function validateRecord(record,deps){
 if(record?.version!==1||record.kind!=='ferry-journey-plan'||record.navigable!==false)fail('保存形式不正');
 const {plan,snapshot,baselinePlan,baselineSnapshot}=record,item=revalidate(plan,snapshot,deps);
 if(plan.context.journey==='dig'){
  const expected=baselineFor(plan,deps);
  if(!eq(expected,baselinePlan))fail('一般基準計画不一致');
  const baseline=revalidate(baselinePlan,baselineSnapshot,deps);compareShared(plan,item,baseline);if(!L.applyDistanceBudget(baseline.meters,[item]).accepted.length)fail('距離上限超過');
 }else if(baselinePlan!==null||baselineSnapshot!==null)fail('案内基準不正');
 return {record:copy(record),item,navigable:false};
}
function record(result,item,deps){return validateRecord({version:1,kind:'ferry-journey-plan',navigable:false,plan:result.plan,snapshot:item.sourceSnapshot,baselinePlan:result.baselinePlan??null,baselineSnapshot:result.baseline?.sourceSnapshot??null},deps);}
function encode(r,deps){validateRecord(r,deps);const s=JSON.stringify(r);if(s.length>4000000)fail('保存容量超過');return s;}
function decode(s,deps){if(typeof s!=='string'||!s||s.length>4000000)fail('保存資料不正');return validateRecord(JSON.parse(s),deps);}
async function additional(result,deps,alternative,opts={}){
 if(result.plan.context.journey!=='dig'||![1,2].includes(alternative))fail('追加候補不正');
 const p=result.plan,item=summarize(p,await create(p,deps,{...opts,alternative}).resume(),alternative);
 compareShared(p,item,result.baseline);
 const pool=[...(result.pool??result.candidates??[]),...(result.pool?[]:result.rejected??[])];
 if(!pool.some(x=>eq(x.sections.map(s=>s.points),item.sections.map(s=>s.points))))pool.push(item);
 const budget=L.applyDistanceBudget(result.baseline.meters,pool);
 return {...result,pool,candidates:budget.accepted,rejected:budget.rejected,attempted:[...new Set([...(result.attempted??[0]),alternative])]};
}
const api={compile,bind,create,summarize,planningGpx,calculate,load,validateRecord,record,encode,decode,additional};root.BNaviFerryJourney=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
