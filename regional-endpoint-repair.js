/* Phase 6.1c: bounded general BRF endpoint connectors, planning only. */
(function(root){'use strict';
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const KIND='regional-endpoint-composite-v1',MAX_LOCAL=2500,PIN_LIMIT=30;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dist=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
const SPLIT='regional-road-split-v1',GENERAL='regional-general-fallback-v1',BASE_SPLIT='regional-general-corridor-v1',CORRIDOR_DIG='regional-dig-corridor-v1',isComposite=e=>[KIND,SPLIT,GENERAL,BASE_SPLIT,CORRIDOR_DIG].includes(e?.kind);
// Public, audited 125cc general-BRF vertices; these are search targets only.
// Every vehicle and direction is calculated anew and independently audited.
// © OpenStreetMap contributors; routing evidence from BRouter. Source run 50016069813, artifact 17097023686, 2.txt.
const CORRIDOR={"sourceRun":50016069813,"sourceArtifact":17097023686,"sourceFile":"2.txt","sourceSha256":"04e07ab951637466a3decda2815f0af098b6587b9fa54b0301e3e9fa57a19476","sourceProfile":"bn_125_general","meters":207628,"anchors":[{"point":[34.397417,132.459158],"along":0},{"point":[34.400566,132.435644],"along":3033},{"point":[34.378082,132.415838],"along":6404},{"point":[34.367719,132.390433],"along":9067},{"point":[34.355673,132.36166],"along":12037},{"point":[34.344487,132.333465],"along":15056},{"point":[34.345365,132.306537],"along":18039},{"point":[34.325355,132.289933],"along":21002},{"point":[34.302894,132.279293],"along":24004},{"point":[34.282783,132.26219],"along":27021},{"point":[34.265009,132.239885],"along":30061},{"point":[34.24895,132.218797],"along":33115},{"point":[34.226484,132.219638],"along":36018},{"point":[34.20468,132.210251],"along":39023},{"point":[34.203262,132.189426],"along":42059},{"point":[34.184727,132.174074],"along":45014},{"point":[34.169015,132.152591],"along":48003},{"point":[34.148714,132.154474],"along":51004},{"point":[34.126949,132.139333],"along":54029},{"point":[34.111679,132.115805],"along":57002},{"point":[34.101218,132.095146],"along":60023},{"point":[34.091865,132.06541],"along":63057},{"point":[34.089885,132.034991],"along":66013},{"point":[34.073405,132.012661],"along":69008},{"point":[34.060715,131.984888],"along":72072},{"point":[34.052795,131.959266],"along":75007},{"point":[34.051673,131.93454],"along":78036},{"point":[34.040305,131.915051],"along":81005},{"point":[34.041999,131.886419],"along":84019},{"point":[34.042463,131.861597],"along":87030},{"point":[34.04613,131.835574],"along":90056},{"point":[34.048855,131.811108],"along":93043},{"point":[34.065991,131.791055],"along":96143},{"point":[34.073724,131.763762],"along":99070},{"point":[34.072148,131.734883],"along":102001},{"point":[34.077136,131.708455],"along":105066},{"point":[34.075722,131.679806],"along":108066},{"point":[34.060584,131.658685],"along":111030},{"point":[34.047351,131.633785],"along":114111},{"point":[34.039791,131.609498],"along":117047},{"point":[34.053533,131.58694],"along":120067},{"point":[34.058087,131.558177],"along":123003},{"point":[34.050288,131.528642],"along":126027},{"point":[34.050861,131.501478],"along":129008},{"point":[34.045958,131.480381],"along":132003},{"point":[34.028702,131.460202],"along":135017},{"point":[34.031501,131.428891],"along":138058},{"point":[34.031973,131.400049],"along":141048},{"point":[34.032829,131.370828],"along":144009},{"point":[34.031568,131.346212],"along":147019},{"point":[34.016714,131.325718],"along":150046},{"point":[34.016982,131.293089],"along":153185},{"point":[34.026471,131.268571],"along":156014},{"point":[34.027086,131.249738],"along":159023},{"point":[34.005342,131.232694],"along":162016},{"point":[34.003616,131.204404],"along":165112},{"point":[34.014714,131.18828],"along":168025},{"point":[34.035919,131.175391],"along":171013},{"point":[34.045491,131.154205],"along":174003},{"point":[34.055236,131.133394],"along":177030},{"point":[34.064401,131.1081],"along":180034},{"point":[34.050598,131.090484],"along":183065},{"point":[34.061538,131.072523],"along":186038},{"point":[34.061552,131.046243],"along":189020},{"point":[34.050156,131.022227],"along":192022},{"point":[34.034718,131.009778],"along":195008},{"point":[34.011234,130.995157],"along":198027},{"point":[33.997885,130.976278],"along":201004},{"point":[33.995976,130.94764],"along":204019},{"point":[33.977908,130.945074],"along":207001},{"point":[33.975243,130.947809],"along":207523}],"attribution":"© OpenStreetMap contributors; routing evidence from BRouter"};
const corridorTarget=v=>[18000,24000,30000][v];
function corridorPlan(plan,stage){
 const c=plan.context,target=corridorTarget(c.vehicle),refs=CORRIDOR.anchors,last=refs.length-1;
 if(!target||stage.kind!=='road'||!['kanmon-road','kanmon-walk'].includes(stage.crossingId)||!['approach','departure'].includes(stage.gateRole)||stage.mopedStage||stage.portFrom||stage.portTo||c.options?.request?.nogos?.length||dist(stage.from,stage.to)<60000)return null;
 const forward=stage.gateRole==='approach',gate=forward?stage.to:stage.from,user=forward?stage.from:stage.to;
 if(dist(gate,refs[last].point)>1500)return null;
 let nearest=0;
 for(let i=1;i<last;i++)if(dist(user,refs[i].point)<dist(user,refs[nearest].point))nearest=i;
 const access=dist(user,refs[nearest].point),remaining=refs[last].along-refs[nearest].along;
 if(access>25000||remaining<target*2)return null;
 const count=Math.ceil((remaining+access)/target),indexes=[];
 for(let i=1;i<count;i++){
  const goal=refs[nearest].along+remaining*i/count;
  let k=nearest+1;while(k<last-1&&Math.abs(refs[k+1].along-goal)<Math.abs(refs[k].along-goal))k++;
  if(k>=last||k<=nearest||indexes.length&&k<=indexes.at(-1)||dist(refs[k].point,user)<1000||dist(refs[k].point,gate)<1000)return null;
  indexes.push(k);
 }
 if(!indexes.length||indexes.length>15)return null;
 return {forward,indexes:forward?indexes:indexes.reverse(),target};
}
function corridorAnchors(plan,stage,e){
 const p=corridorPlan(plan,stage);
 if(!p||e?.reference!==CORRIDOR.sourceSha256||!Array.isArray(e.indexes)||e.indexes.length!==p.indexes.length)throw Error('一般道路中継資料不一致');
 let changed=0;
 for(const [i,k] of e.indexes.entries()){
  if(!Number.isInteger(k)||k<=0||k>=CORRIDOR.anchors.length-1||Math.abs(k-p.indexes[i])>1||i&&(p.forward?k<=e.indexes[i-1]:k>=e.indexes[i-1]))throw Error('一般道路中継点の範囲・順序不正');
  if(k!==p.indexes[i])changed++;
 }
 if(changed>3)throw Error('一般道路中継点変更上限');
 return [stage.from,...e.indexes.map(k=>CORRIDOR.anchors[k].point),stage.to];
}
function corridorCheck(plan,stage,anchors,i,t,prev){
 const label=stage.id+' 基本道路 '+(i+1)+'/'+(anchors.length-1)+'：';
 if(prev&&!eq(prev.points.at(-1),t.points[0]))throw Error(label+'実道路接続不一致');
 if(prev&&eq(prev.points.at(-2),t.points[1]))throw Object.assign(Error(label+'中継点で即時折返し'),{code:'SPLIT_REVERSAL'});
 if(i<anchors.length-2&&dist(t.points.at(-1),anchors[i+1])>30)throw Error(label+'中継点から30m超過');
 if((i===0&&dist(t.points[0],stage.from)>120)||(i===anchors.length-2&&dist(t.points.at(-1),stage.to)>120))throw Error(label+'外側端点から120m超過');
 if(t.meters>corridorTarget(plan.context.vehicle)*3)throw Error(label+'小区間迂回上限超過');
}
function corridorTrack(plan,stage,e){
 const c=plan.context,isBase=e?.kind===BASE_SPLIT;
 if(stage.kind!=='road'||(isBase?(c.journey!=='guide'||c.style!=='general'||c.profile!==client.profileName(c.vehicle,1)):(e?.kind!==CORRIDOR_DIG||c.journey!=='dig')))throw Error('中継経路のBRF条件不正');
 const anchors=corridorAnchors(plan,stage,e);
 if(!Array.isArray(e.parts)||e.parts.length!==anchors.length-1)throw Error('中継経路の原典数不正');
 const points=[],cues=[];let meters=0,prev=null;
 for(const [i,part] of e.parts.entries()){
  if(part.profile!==c.profile)throw Error('中継経路のBRF不一致');
  const t=rawTrack(part.raw,c.vehicle);corridorCheck(plan,stage,anchors,i,t,prev);
  const offset=points.length-(i?1:0);
  for(const cue of t.cues){if(i&&cue.offset===0||i<e.parts.length-1&&cue.offset===t.points.length-1)continue;cues.push({...cue,offset:cue.offset+offset});}
  for(const q of (i?t.points.slice(1):t.points))points.push(q);
  meters+=t.meters;prev=t;
 }
 if(points.length>100000)throw Error('中継経路の容量超過');
 return {points,cues,meters};
}
function corridorResult(plan,stage,e){
 const t=corridorTrack(plan,stage,e),r={kind:stage.kind,profile:plan.context.profile,...t,gpx:client.gpxFromTrack(t,e.kind===BASE_SPLIT?'regional general corridor (planning only)':'regional dig corridor (planning only)'),evidence:e};
 runner.checkResult(stage,r,plan.context);return r;
}
// Only one unfinished corridor prefix per browser, no uploads or automatic retry.
// Store original audited responses, not a fabricated line; re-audit on every restore.
const PART_STORE='bnavi.regional-base-corridor-prefix.v1',PART_TTL=30*60*1000,PART_MAX=2000000;
let partMemory=null;
function browserPartStore(){try{return root.localStorage??null}catch{return null}}
async function readPartStore(store){
 try{
  const s=store?.getItem(PART_STORE);if(!s||s.length>PART_MAX)return null;
  if(!s.startsWith('gzip:'))return JSON.parse(s);
  if(typeof DecompressionStream!=='function')return null;
  const bytes=Uint8Array.from(atob(s.slice(5)),x=>x.charCodeAt(0)),reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),decoder=new TextDecoder();
  let out='',size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16000000)throw Error('容量超過');out+=decoder.decode(value,{stream:true});}}
  finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(out+decoder.decode());
 }catch{return null}
}
async function writePartStore(store,record,isCurrent){
 try{
  let s=JSON.stringify(record);
  if(s.length>PART_MAX){
   if(typeof CompressionStream!=='function')return false;
   const blob=new Blob([s]);if(blob.size>16000000)return false;
   const bytes=new Uint8Array(await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
   let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   s='gzip:'+btoa(binary);
  }
  if(!store||s.length>PART_MAX||!isCurrent())return false;
  store.setItem(PART_STORE,s);return true;
 }catch{return false}
}
function replayPrefix(plan,stage,e){
 if(e?.kind!==BASE_SPLIT)throw Error('基本道路保存形式不正');
 const anchors=corridorAnchors(plan,stage,e),p=corridorPlan(plan,stage);
 if(!Array.isArray(e.parts)||!e.parts.length||e.parts.length>=anchors.length-1)throw Error('基本道路保存区間数不正');
 if(e.indexes.some((k,i)=>k!==p.indexes[i]&&e.parts.length<i+2))throw Error('未計算中継点の変更不正');
 let prev=null,points=0;
 for(const [i,part] of e.parts.entries()){
  if(part.profile!==plan.context.profile)throw Error('基本道路保存BRF不一致');
  const t=rawTrack(part.raw,plan.context.vehicle);corridorCheck(plan,stage,anchors,i,t,prev);points+=t.points.length;
  if(points>100000)throw Error('基本道路保存容量超過');prev=t;
 }
 return {anchors,prev,changes:e.indexes.filter((k,i)=>k!==p.indexes[i]).length};
}
async function baseCorridor(plan,stage,{query=client.query,netFetch=fetch,onRequest=()=>{},isCurrent=()=>true,onProgress=()=>{},opts={},checkpointStore,clock=()=>Date.now()}={}){
 const p=corridorPlan(plan,stage),c=plan.context;
 if(!p||c.journey!=='guide'||c.style!=='general')throw Error('基本道路分割の対象外');
 let e={kind:BASE_SPLIT,reference:CORRIDOR.sourceSha256,indexes:p.indexes.slice(),parts:[]};
 let anchors=corridorAnchors(plan,stage,e),prev=null,changes=0,stored=false;
 const guard=()=>{if(!isCurrent())throw Object.assign(Error('計算条件が変更されました'),{code:'CANCELLED'})};
 const live=query===client.query&&netFetch===fetch,store=checkpointStore===undefined?(live?browserPartStore():null):checkpointStore;
 const key=runner.planKey({context:c,stage,opts,reference:CORRIDOR.sourceSha256});
 const valid=r=>r?.version===1&&r.key===key&&Array.isArray(r.evidence?.parts)&&Number.isFinite(r.createdAt)&&clock()>=r.createdAt&&clock()-r.createdAt<PART_TTL;
 const disk=await readPartStore(store);guard();
 const candidates=[...(valid(disk)?[disk]:[]),...(live&&valid(partMemory)?[partMemory]:[])].sort((a,b)=>b.evidence.parts.length-a.evidence.parts.length);
 for(const r of candidates){
  try{
   const saved=JSON.parse(JSON.stringify(r.evidence)),verified=replayPrefix(plan,stage,saved);
   e=saved;anchors=verified.anchors;prev=verified.prev;changes=verified.changes;stored=r===disk;
   onProgress(stage.id+' 基本道路 '+e.parts.length+'/'+(anchors.length-1)+' 監査済み小区間を復元');break;
  }catch{/* Invalid stored geometry is never reused. */}
 }
 const persist=async()=>{
  if(e.parts.length>=anchors.length-1||(!live&&!store))return;
  guard();
  const record={version:1,key,createdAt:clock(),evidence:JSON.parse(JSON.stringify(e))};
  if(live)partMemory=record;
  stored=await writePartStore(store,record,isCurrent);guard();
 };
 const request=async(from,to,label)=>{
  guard();onProgress(stage.id+' 基本道路 '+label);guard();
  let r;try{r=await query([from,to],c.vehicle,1,netFetch,onRequest,null,{...opts,regionalRoad:true,allowCarFallback:false,reviewArrival:false,alternativeIndex:0});}
  catch(err){throw Object.assign(Error(stage.id+' 基本道路 '+label+'：'+String(err?.message||err)),{code:err?.code});}
  guard();if(r?.baseProfile!==c.profile||!r.regionalEvidence)throw Error('基本道路の原典なし');
  return {profile:c.profile,raw:r.regionalEvidence,t:rawTrack(r.regionalEvidence,c.vehicle)};
 };
 const part=x=>({profile:x.profile,raw:x.raw});
 try{
 for(let i=e.parts.length;i<anchors.length-1;i++){
  const from=prev?prev.points.at(-1):anchors[i],r=await request(from,anchors[i+1],(i+1)+'/'+(anchors.length-1));
  try{corridorCheck(plan,stage,anchors,i,r.t,prev)}
  catch(err){
   if(err.code!=='SPLIT_REVERSAL'||!i||changes>=3)throw err;
   const before=i>1?rawTrack(e.parts[i-2].raw,c.vehicle):null,start=before?before.points.at(-1):anchors[i-1];
   let recovered=false;
   for(const side of [p.forward?1:-1,p.forward?-1:1]){
    const k=p.indexes[i-1]+side,trial={...e,indexes:e.indexes.slice()};trial.indexes[i-1]=k;
    let aa;try{aa=corridorAnchors(plan,stage,trial)}catch{continue}
    const a=await request(start,aa[i],i+'/'+(anchors.length-1)+' 中継点変更');
    try{corridorCheck(plan,stage,aa,i-1,a.t,before)}catch(x){if(x.code==='SPLIT_REVERSAL')continue;throw x}
    const b=await request(a.t.points.at(-1),aa[i+1],(i+1)+'/'+(anchors.length-1)+' 中継点変更');
    try{corridorCheck(plan,stage,aa,i,b.t,a.t)}catch(x){if(x.code==='SPLIT_REVERSAL')continue;throw x}
    e.indexes=trial.indexes;anchors[i]=aa[i];e.parts.pop();e.parts.push(part(a),part(b));prev=b.t;changes++;recovered=true;break;
   }
   if(!recovered)throw err;
   await persist();continue;
  }
  e.parts.push(part(r));prev=r.t;await persist();
 }
 const result=corridorResult(plan,stage,e);
 if(live&&partMemory?.key===key)partMemory=null;
 // Remove only the matching record; avoid deleting a different tab's plan.
 try{const before=store?.getItem(PART_STORE),current=await readPartStore(store);if(current?.key===key&&isCurrent()&&before===store.getItem(PART_STORE))store.removeItem(PART_STORE)}catch{}
 guard();return result;
 }catch(err){
  if(err?.code==='CANCELLED'||!isCurrent()||!e.parts.length)throw err;
  const suffix=stored?'／監査済み小区間 '+e.parts.length+'/'+(anchors.length-1)+' を端末保存。30分以内に同じ条件で再開':live?'／監査済み小区間 '+e.parts.length+'/'+(anchors.length-1)+' を同じページ内に保持（端末保存不可）':'';
  throw Object.assign(Error(String(err?.message||err)+suffix),{code:err?.code});
 }
}
async function refineCorridor(plan,stage,base,{query=client.query,netFetch=fetch,onRequest=()=>{},isCurrent=()=>true,onProgress=()=>{},custom=null,opts={}}={}){
 const c=plan.context,guide={...plan,context:{...c,journey:'guide',style:'general',profile:client.profileName(c.vehicle,1)}};
 track(guide,stage,base);
 const e={kind:CORRIDOR_DIG,reference:base.evidence.reference,indexes:base.evidence.indexes.slice(),parts:[]},anchors=corridorAnchors(plan,stage,e);
 const guard=()=>{if(!isCurrent())throw Object.assign(Error('計算条件が変更されました'),{code:'CANCELLED'})};
 let prev=null;
 for(const [i,b] of base.evidence.parts.entries()){
  const t=rawTrack(b.raw,c.vehicle),pair=[t.points[0],t.points.at(-1)],label=stage.id+' ディグ短区間 '+(i+1)+'/'+base.evidence.parts.length;
  guard();onProgress(label);guard();
  let r;try{r=await query(pair,c.vehicle,1,netFetch,onRequest,custom,{...opts,regionalRoad:true,allowCarFallback:false,reviewArrival:false,digStyle:c.style});}
  catch(err){throw Object.assign(Error(label+'：'+String(err?.message||err)),{code:err?.code});}
  guard();if(r?.baseProfile!==c.profile||!r.regionalEvidence)throw Error('ディグ短区間の原典なし');
  const actual=rawTrack(r.regionalEvidence,c.vehicle);
  if(!eq(pair[0],actual.points[0])||!eq(pair[1],actual.points.at(-1)))throw Error(label+'：一般道路との端点不一致');
  corridorCheck(plan,stage,anchors,i,actual,prev);
  e.parts.push({profile:c.profile,raw:r.regionalEvidence});prev=actual;
 }
 return corridorResult(plan,stage,e);
}
const generalReasons=['service-paused','dig-incomplete','endpoint-join','distance-budget','fixed-crossing'];
function generalTrack(plan,stage,e){
 const c=plan.context;
 if(c.journey!=='dig'||!['road','road-tunnel'].includes(stage.kind)||e?.kind!==GENERAL||e.sourceProfile!==client.profileName(c.vehicle,1)||!generalReasons.includes(e.reason)||(stage.kind==='road-tunnel')!==(e.reason==='fixed-crossing'))throw Error('一般道路補完の原典不一致');
 if(e.raw?.kind===BASE_SPLIT){
  if(stage.kind!=='road')throw Error('横断区間の一般道路分割は不可');
  return corridorTrack({...plan,context:{...c,journey:'guide',style:'general',profile:e.sourceProfile}},stage,e.raw);
 }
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
 const kind=result.evidence?.kind,split=kind===SPLIT,general=kind===GENERAL,corridor=[BASE_SPLIT,CORRIDOR_DIG].includes(kind),t=general?generalTrack(plan,stage,result.evidence):corridor?corridorTrack(plan,stage,result.evidence):split?splitTrack(plan,stage,result.evidence):validate(plan,stage,result.evidence);
 if(!eq(t.points,result.points)||!eq(t.cues,result.cues)||t.meters!==result.meters||result.profile!==plan.context.profile||result.gpx!==client.gpxFromTrack(t,general?'regional general fallback (planning only)':kind===BASE_SPLIT?'regional general corridor (planning only)':kind===CORRIDOR_DIG?'regional dig corridor (planning only)':split?'regional road split (planning only)':'regional endpoint repair (planning only)'))throw Error('端点補正経路と原典が一致しません');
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
const api={KIND,SPLIT,GENERAL,BASE_SPLIT,CORRIDOR_DIG,isComposite,validate,track,repair,shouldSplit,splitAnchors,split,generalFallback,corridorPlan,baseCorridor,refineCorridor};root.BNaviRegionalEndpointRepair=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
