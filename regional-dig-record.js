/* Version 4 regional Dig planning record. NOT a legacy navigation record.
 * Recompile with current catalogue and island hints; re-audit all raw routes.
 * GPX is a set of independent road tracks, never a continuous ride across gaps.
 */
(function(root){'use strict';
const policy=root.BNaviRegionalRoutePlan||(typeof require==='function'?require('./regional-route-plan.js'):null);
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const dig=root.BNaviRegionalDig||(typeof require==='function'?require('./regional-dig.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const repair=root.BNaviRegionalEndpointRepair||(typeof require==='function'?require('./regional-endpoint-repair.js'):null);
const loop=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const clone=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>runner.planKey(a)===runner.planKey(b);
const PROFILES=new Set(['phase3-20261217','phase6-20261217-v1']),ADAPTERS=new Set(['phase3-ic-preview-v1','phase3-ic-preview-v2','phase3-ic-preview-v3']),MAX_CHARS=4000000;
function validate(record,deps){
 const {hint,catalogue}=deps;
 if(record?.version!==4||record.kind!=='regional-dig-planning'||record.navigable!==false||typeof hint!=='function'||!catalogue)throw Error('広域ディグ保存形式が不正です');
 const snapshot=record.snapshot,p=snapshot?.regionalPlan,c=p?.context;
 const phase4=c?.adapterRevision==='phase4-seto-dev1'?'seto':c?.adapterRevision==='phase4-akashi-dev1'?'akashi':c?.adapterRevision==='phase4-e76-dev1'?'e76':null;
 const connectorData=phase4?deps[phase4]:null;
 const connector=phase4==='e76'?root.BNaviRegionalE76||(typeof require==='function'?require('./regional-e76.js'):null):phase4==='seto'?root.BNaviRegionalSeto||(typeof require==='function'?require('./regional-seto.js'):null):phase4==='akashi'?root.BNaviRegionalAkashiNaruto||(typeof require==='function'?require('./regional-akashi.js'):null):null;
 if(!p?.executable||c?.journey!=='dig'||!PROFILES.has(c.profileRevision)||(phase4?(!connector||!connectorData||c.catalogueRevision!==connectorData.sourceSha256):(!ADAPTERS.has(c.adapterRevision)||c.catalogueRevision!==catalogue.revision)))throw Error('広域資料・BRF版が異なります。再計算してください');
 const crossing=record.crossing;
 if(!(phase4?(c.vehicle===2?[phase4==='seto'?'seto-highway':phase4==='e76'?'shimanami-highway':'akashi-naruto']:[]):c.vehicle===0?['kanmon-walk']:c.vehicle===1?['kanmon-road']:c.vehicle===2?['kanmon-road','kanmon-highway']:[]).includes(crossing))throw Error('車種別横断条件不一致');
 const req=c.options?.request??{},alt=req.regionalDigAlternative??0;
 if(Object.keys(req).some(k=>!['regionalDigAlternative','regionalDigAlternativeLeg'].includes(k))||![0,1,2].includes(alt)||(alt?req.regionalDigAlternativeLeg!==p.points.length-1:req.regionalDigAlternativeLeg!==undefined))throw Error('未対応の保存計算条件');
 const points=loop.validateLoop(p.points),regions=points.map(x=>phase4?(root.BNaviRegionalShikoku||(typeof require==='function'?require('./regional-shikoku.js'):null)).mainland(x)||hint(x).region:hint(x).region);
 if(regions.some(x=>!x))throw Error('島判定が不確実です');
 const spec={points,regions,vehicle:c.vehicle,journey:'dig',style:c.style,options:c.options,ferryPolicy:'avoid',highwayPolicy:c.vehicle===2?'ask':'avoid',catalogue,profileRevision:c.profileRevision,adapterRevision:c.adapterRevision,enableKanmonIC:crossing==='kanmon-highway'};
 // Earlier archived CLI tests used avoid instead of ask for large tunnel.
 // Both policies are allowed for tunnel only; preserve exact approved plan.
 if(c.vehicle===2&&crossing==='kanmon-road'&&c.highwayPolicy==='avoid')spec.highwayPolicy='avoid';
 const plan=policy.plan(spec),selection=Object.fromEntries(plan.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id===crossing)]));
 let rebuilt=phase4?connector.compile({...spec,data:connectorData}):runner.compile({...spec,selection,approvals:[crossing]});
 if(p.endpointBindings){
  const region=q=>phase4?(root.BNaviRegionalShikoku||(typeof require==='function'?require('./regional-shikoku.js'):null)).mainland(q)||hint(q).region:hint(q).region;
  rebuilt=runner.bindEndpoints(rebuilt,p.endpointBindings,(a,b)=>!!region(a)&&region(a)===region(b));
 }
 if(!rebuilt.executable||!same(p,rebuilt))throw Error('保存計画と現行横断条件が一致しません');
 const candidate=dig.candidate({...snapshot,regionalPlan:rebuilt},deps);
 if(candidate.crossing!==crossing)throw Error('横断不一致');
 const sections=[],transitions=[];let roadMeters=0,walkingMeters=0;
 for(const [i,{stage,result}] of snapshot.results.entries()){
  if(i){const previous=sections[i-1],gap=loop.meters(previous.points.at(-1),result.points[0]);transitions.push({from:previous.id,to:stage.id,gapMeters:gap,manual:gap>0.01||previous.kind==='push-walk'||stage.kind==='push-walk'})}
  if(stage.kind==='push-walk'){
   walkingMeters+=result.meters;sections.push({id:stage.id,kind:stage.kind,type:'walk',referenceOnly:true,points:clone(result.points),meters:result.meters,cues:[],gpx:null});continue;
  }
  const track=repair?.isComposite(result.evidence)?repair.track(rebuilt,stage,result):client.trackFromGeoJSON(result.evidence);
  // Local cue offsets remain local; never offset across an unverified gap.
  const cues=track.cues.map(cue=>({...cue,point:clone(track.points[cue.offset])}));
  roadMeters+=track.meters;sections.push({id:stage.id,kind:stage.kind,type:'road',generalFallback:stage.kind==='road'&&result.evidence?.kind===repair?.GENERAL,points:clone(track.points),meters:track.meters,cues,gpx:null});
 }
 return {record:clone(record),candidate,sections,transitions,roadMeters,walkingMeters,meters:roadMeters+walkingMeters,vehicle:c.vehicle,style:c.style,stops:points,preferences:clone(c.options.custom?.preferences??{}),navigable:false};
}
function create(item,deps){
 if(!item?.sourceSnapshot)throw Error('候補の原典がありません');
 const record={version:4,kind:'regional-dig-planning',navigable:false,crossing:item.crossing,snapshot:clone(item.sourceSnapshot)};
 const validated=validate(record,deps);
 if(validated.candidate.identity!==item.identity||validated.candidate.alternative!==item.alternative)throw Error('候補識別不一致');
 return validated;
}
function roadGpx(record,deps){
 const v=validate(record,deps),roads=v.sections.filter(s=>s.type==='road');
 if(!roads.length)throw Error('道路区間なし');
 const names={road:'Ordinary road','road-tunnel':'Kanmon road tunnel',highway:record.crossing==='seto-highway'?'Seto highway':record.crossing==='akashi-naruto'?'Akashi Naruto highway':record.crossing==='shimanami-highway'?'Shimanami highway':'Kanmon highway'};
 // Separate trk elements, not one flattened line; no rte or automatic cue data.
 return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="B_Navi regional planning preview" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>Planning only. Separate road tracks; gaps and walking sections are not connected. Verify local restrictions.</desc></metadata>'+roads.map(s=>'<trk><name>'+s.id+' '+names[s.kind]+(s.generalFallback?' (general fallback)':'')+'</name><trkseg>'+s.points.map(p=>'<trkpt lat="'+p[0]+'" lon="'+p[1]+'"/>').join('')+'</trkseg></trk>').join('')+'</gpx>';
}
function encode(record,deps){validate(record,deps);const raw=JSON.stringify(record);if(raw.length>MAX_CHARS)throw Error('広域保存資料が端末上限を超えています');return raw}
function decode(raw,deps){if(typeof raw!=='string'||!raw||raw.length>MAX_CHARS)throw Error('保存資料なし、または容量超過');return validate(JSON.parse(raw),deps)}
const api={validate,create,roadGpx,encode,decode};root.BNaviRegionalDigRecord=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
