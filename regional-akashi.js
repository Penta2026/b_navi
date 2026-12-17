/* Phase 4.2 AkashiNaruto bridge, isolated development adapter.
 * Accepts collected directional OSM research data; no browser adoption.
 * Never substitutes coordinates for a BRouter road response. */
(function(root){'use strict';
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const policy=root.BNaviRegionalRoutePlan||(typeof require==='function'?require('./regional-route-plan.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const dist=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos((a[0]+b[0])/2*Math.PI/180));
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const corridor=p=>valid(p)&&p[0]>=34.15&&p[0]<=34.69&&p[1]>=134.54&&p[1]<=135.10;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dirs=['honshu-to-shikoku','shikoku-to-honshu'];
function reference(data,direction){
 if(data?.schema!==1||!dirs.includes(direction)||!['research-only','reviewed'].includes(data.status)||!/^[a-f0-9]{64}$/.test(data.sourceSha256||''))throw Error('明石・鳴門の資料が未確認');
 const r=data.directions?.[direction];
 if(!r||!Array.isArray(r.line)||r.line.length<3||r.line.length>10000||!r.line.every(corridor)||!same(r.line[0],r.entry)||!same(r.line.at(-1),r.exit)||!r.line.some(p=>same(p,r.mid))||!Number.isFinite(r.meters)||r.meters<76000||r.meters>88000||!Number.isFinite(r.e28Meters)||r.e28Meters<70000||!Array.isArray(r.ways)||!r.ways.every(Number.isSafeInteger))throw Error('明石・鳴門の方向別道路資料が不正');
 const forward=direction===dirs[0];
 if((forward?r.entry:r.exit)[0]<34.64||(forward?r.exit:r.entry)[0]>34.20)throw Error('垂水・鳴門側の接続不一致');
 // Verify both straits, not merely any route between the two IC areas.
 const akashi=p=>p[0]>=34.59&&p[0]<=34.62&&p[1]>=135.00&&p[1]<=135.04;
 const naruto=p=>p[0]>=34.23&&p[0]<=34.25&&p[1]>=134.64&&p[1]<=134.67;
 const a=r.line.findIndex(akashi),b=r.line.findIndex(naruto);
 if(a<0||b<0||(forward?a>=b:b>=a))throw Error('明石海峡・鳴門海峡の順序不一致');
 const length=r.line.slice(1).reduce((n,p,i)=>n+dist(r.line[i],p),0);
 if(Math.abs(length-r.meters)>5)throw Error('明石・鳴門資料の距離不一致');
 return JSON.parse(JSON.stringify(r));
}
function audit(data,raw,track,direction){
 const r=reference(data,direction),fail=m=>{throw Error('明石・鳴門監査：'+m)};
 if(!Array.isArray(track?.points)||track.points.length<2||!track.points.every(corridor)||!Number.isFinite(track.meters)||Math.abs(track.meters-r.meters)>Math.max(160,r.meters*.035))fail('経路形状・距離');
 if(dist(track.points[0],r.entry)>15||dist(track.points.at(-1),r.exit)>15)fail('IC一般道接続');
 const scale=Math.cos(r.line[0][0]*Math.PI/180)*111195;
 const xy=p=>[(p[0]-r.line[0][0])*111195,(p[1]-r.line[0][1])*scale];
 const line=r.line.map(xy);let total=0;
 const segs=line.slice(1).map((b,i)=>{const a=line[i],x=b[0]-a[0],y=b[1]-a[1],l=Math.hypot(x,y),offset=total;total+=l;return {a,x,y,l,offset}}).filter(s=>s.l>0);
 function project(p){const q=xy(p);let best={d:Infinity,s:0};for(const {a,x,y,l,offset} of segs){const t=Math.max(0,Math.min(1,((q[0]-a[0])*x+(q[1]-a[1])*y)/(l*l))),d=Math.hypot(q[0]-a[0]-t*x,q[1]-a[1]-t*y);if(d<best.d)best={d,s:offset+t*l}}return best}
 let progress=0;
 for(let i=1;i<track.points.length;i++){const a=track.points[i-1],b=track.points[i],n=Math.max(1,Math.ceil(dist(a,b)/15));if(n>600)fail('異常な長区間');
  for(let j=0;j<=n;j++){const q=project(a.map((x,k)=>x+(b[k]-x)*j/n));if(q.d>20||q.s<progress-8)fail('E28道路形状・方向');progress=Math.max(progress,q.s)}
 }
 if(progress<total-15)fail('橋区間欠落');
 const rows=raw?.features?.find(f=>f.geometry?.type==='LineString')?.properties?.messages,h=rows?.[0];
 if(!Array.isArray(h)||rows.length<2)fail('道路タグ欠落');
 const ix=['Longitude','Latitude','Distance','WayTags','NodeTags'].map(k=>h.indexOf(k));if(ix.some(i=>i<0))fail('道路タグ形式');
 const [lo,la,di,wi,ni]=ix,bad=/(?:^|\s)(?:motorcycle=no|motorcycle=private|access=no|access=private|vehicle=no|vehicle=private|motor_vehicle=no|motor_vehicle=private|route=ferry)(?:\s|$)/;
 let sum=0,last=0,tail=null,motorway=0,link=0;const classes=[];
 for(const row of rows.slice(1)){
  if(typeof row[wi]!=='string'||typeof row[ni]!=='string'||bad.test(row[wi]+' '+row[ni]))fail('通行条件');
  const p=[Number(row[la])/1e6,Number(row[lo])/1e6],d=Number(row[di]);if(!corridor(p)||!Number.isFinite(d)||d<0)fail('道路タグ座標');
  const q=project(p),kind=row[wi].match(/(?:^|\s)highway=(\S+)/)?.[1];
  if(q.d>20||q.s<last-8||Math.abs(d-(q.s-last))>Math.max(40,d*.06))fail('タグと道路形状の不一致');
  if(kind==='motorway')motorway+=d;else if(kind==='motorway_link')link+=d;
  else if(!/^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(kind||'')||/(?:^|\s)(?:toll=yes|motorroad=yes)(?:\s|$)/.test(row[wi]))fail('道路種別');
  if(d>0)classes.push(kind);sum+=d;last=Math.max(last,q.s);tail=p;
 }
 if(!tail||dist(tail,track.points.at(-1))>15||Math.abs(sum-track.meters)>Math.max(100,track.meters*.025)||motorway<70000||!link||['motorway','motorway_link'].includes(classes[0])||['motorway','motorway_link'].includes(classes.at(-1)))fail('道路タグ網羅・IC接続');
 return {direction,sourceSha256:data.sourceSha256,meters:track.meters,motorway,link,navigable:false};
}
function compile({points,regions,vehicle,journey,style,options={},data}){
 if(vehicle!==2)throw Error('明石・鳴門は125cc超のみ');
 const plan=policy.plan({points,regions,vehicle,journey,style,options,ferryPolicy:'avoid',highwayPolicy:'ask'}),stages=[];
 const add=(kind,from,to,leg,extra={})=>{if(!same(from,to))stages.push({id:'s'+(stages.length+1),kind,from:[...from],to:[...to],leg,...extra})};
 for(const l of plan.legs){
  if(l.type==='road'){add('road',l.from,l.to,l.index);continue}
  const dir=l.fromRegion+'-to-'+l.toRegion;
  if(l.type!=='crossing'||!dirs.includes(dir))throw Error('明石・鳴門以外の横断は未対応');
  const r=reference(data,dir),extra={crossingId:'akashi-naruto',referenceOnly:true};
  add('road',l.from,r.entry,l.index,{...extra,gateRole:'approach'});
  add('highway',r.entry,r.exit,l.index,{...extra,direction:dir,referenceRevision:data.sourceSha256});
  add('road',r.exit,l.to,l.index,{...extra,gateRole:'departure'});
 }
 if(!stages.some(s=>s.kind==='highway'))throw Error('明石・鳴門横断なし');
 return {version:1,context:{vehicle,journey,style,profile:plan.profile,options:plan.options,profileRevision:'phase3-20261217',adapterRevision:'phase4-akashi-dev1',catalogueRevision:data.sourceSha256,highwayPolicy:'ask',ferryPolicy:'avoid'},stages,points:JSON.parse(JSON.stringify(points)),unresolved:[],executable:true,navigable:false};
}
function create(compiled,data,{queryRoad=client.query,queryCrossing=client.queryAkashiNarutoCrossing,netFetch=fetch,onProgress=()=>{},checkpoint=null}={}){
 if(typeof queryCrossing!=='function'||compiled.context.vehicle!==2||compiled.context.catalogueRevision!==data.sourceSha256)throw Error('明石・鳴門計算資料不一致');
 const ctx=compiled.context,mode=ctx.journey==='dig'?1:['beginner','general','explore','fasttravel_priority'].indexOf(ctx.style),custom=ctx.options.custom??null;
 const req=ctx.options.request??{},alt=req.regionalDigAlternative??0;
 if(![0,1,2].includes(alt)||alt&&(ctx.journey!=='dig'||req.regionalDigAlternativeLeg!==compiled.points.length-1))throw Error('追加候補の条件不正');
 const execute=async(s,c,{signal})=>{
  if(signal.aborted)throw Error('CANCELLED');
  let r;
  if(s.kind==='highway'){const ref=reference(data,s.direction);if(!same(ref.entry,s.from)||!same(ref.exit,s.to)||s.referenceRevision!==data.sourceSha256)throw Error('IC区間不一致');r=await queryCrossing(data,s.direction,netFetch)}
  else r=await queryRoad([s.from,s.to],2,mode,netFetch,null,custom,{regionalRoad:true,allowCarFallback:false,...(ctx.journey==='dig'?{digStyle:ctx.style,alternativeIndex:alt&&s.leg===req.regionalDigAlternativeLeg?alt:0}:{})});
  if(signal.aborted)throw Error('CANCELLED');
  if(!r.track||r.baseProfile!==(s.kind==='road'?c.profile:'bn_big_general'))throw Error('道路BRF不一致');
  return {kind:s.kind,points:r.track.points,meters:r.track.meters,cues:r.track.cues,gpx:r.gpx,profile:c.profile,evidence:r.regionalEvidence,...(s.kind==='highway'?{connectorProfile:'bn_big_general (fixed E28)'}:{})};
 };
 const verify=(s,r)=>{const t=client.trackFromGeoJSON(r.evidence);
  if(!same(t.points,r.points)||!same(t.cues,r.cues)||t.meters!==r.meters)return false;
  return s.kind==='highway'?audit(data,r.evidence,t,s.direction).sourceSha256===s.referenceRevision:client.auditRegionalRoad(r.evidence,t,2).roadOnly===true;
 };
 return runner.createSession(compiled,{execute,verify,onProgress,checkpoint});
}
const api={reference,audit,compile,create};root.BNaviRegionalAkashiNaruto=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
