/* Regional Dig calculation-only candidates. No route adoption or GPX export. */
(function(root){'use strict';
const loop=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const runner=root.BNaviRegionalStageRunner||(typeof require==='function'?require('./regional-stage-runner.js'):null);
const client=root.BNaviPublicBrouter||(typeof require==='function'?require('./public-brouter-client.js'):null);
const repair=root.BNaviRegionalEndpointRepair||(typeof require==='function'?require('./regional-endpoint-repair.js'):null);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clone=x=>JSON.parse(JSON.stringify(x));
function overlapSections(sections){
 // Same approximate, distance-weighted 20m/8m geometric reuse method as
 // dig-loop-core, but never create a segment between disconnected sections.
 // Required crossings are excluded (tunnel, highway, push-walk).
 const roads=sections.filter(s=>s.kind==='road'),total=roads.reduce((n,s)=>n+loop.length(s.points),0);
 if(!(total>0))return {meters:0,repeatedMeters:0,uniqueMeters:0,ratio:0};
 const origin=roads[0].points[0],step=Math.max(20,total/100000),tol=8,cell=Math.max(32,step+2*tol),cos=Math.cos(origin[0]*Math.PI/180),k=111195;
 const xy=p=>[(p[1]-origin[1])*k*cos,(p[0]-origin[0])*k],bins=new Map();let covered=0,repeat=0;
 for(const s of roads)for(let i=1;i<s.points.length;i++){
  const a=xy(s.points[i-1]),b=xy(s.points[i]),dx=b[0]-a[0],dy=b[1]-a[1],norm=Math.hypot(dx,dy),dist=loop.meters(s.points[i-1],s.points[i]);if(!norm||!dist)continue;
  const n=Math.ceil(dist/step),weight=dist/n,ux=dx/norm,uy=dy/norm;
  for(let j=0;j<n;j++){const t=(j+.5)/n,x=a[0]+dx*t,y=a[1]+dy*t,ix=Math.floor(x/cell),iy=Math.floor(y/cell),along=covered+weight/2;let hit=false;
   for(let xx=ix-1;xx<=ix+1&&!hit;xx++)for(let yy=iy-1;yy<=iy+1&&!hit;yy++){for(const q of bins.get(xx+':'+yy)||[]){const dot=ux*q.ux+uy*q.uy;if(Math.abs(dot)<.94||dot>0&&along-q.along<40)continue;const rx=x-q.x,ry=y-q.y;if(Math.abs(rx*q.uy-ry*q.ux)<=tol&&Math.abs(rx*q.ux+ry*q.uy)<=q.half+weight/2+2){hit=true;break}}}
   if(hit)repeat+=weight;else{const key=ix+':'+iy,bucket=bins.get(key)||[];bucket.push({x,y,ux,uy,along,half:norm/n/2});bins.set(key,bucket)}covered+=weight;
  }
 }
 return {meters:total,repeatedMeters:Math.min(total,repeat),uniqueMeters:Math.max(0,total-repeat),ratio:Math.min(1,repeat/total)};
}
function candidate(snapshot,deps={}){
 const p=snapshot?.regionalPlan,c=p?.context;
 if(snapshot?.status!=='complete'||snapshot.navigable!==false||snapshot.diagnosticOnly||!p?.executable||c?.journey!=='dig'||snapshot.completed!==p.stages.length||snapshot.total!==p.stages.length||snapshot.results?.length!==p.stages.length)throw Error('未完了・未監査の周遊は候補にできません');
 loop.validateLoop(p.points);
 let meters=0,walking=0;const sections=[],crossings=new Set();
 for(const [i,x] of snapshot.results.entries()){
  const st=p.stages[i],r=x.result;if(!eq(st,x.stage))throw Error('候補区間の順序不一致');runner.checkResult(st,r,c);
  if(st.crossingId)crossings.add(st.crossingId);
  if(i){const prev=snapshot.results[i-1];const limit=st.crossingId==='kanmon-highway'||prev.stage.crossingId==='kanmon-highway'?15:['seto-highway','akashi-naruto','shimanami-highway'].includes(st.crossingId)||['seto-highway','akashi-naruto','shimanami-highway'].includes(prev.stage.crossingId)?30:st.referenceOnly||prev.stage.referenceOnly?120:30;if(loop.meters(prev.result.points.at(-1),r.points[0])>limit)throw Error('候補区間の接続不一致')}
  if(st.kind==='push-walk'){if(c.vehicle!==0||r.meters!==780||!eq(r.points,[st.from,st.to])||r.gpx!==null)throw Error('押し歩き区間不正');walking+=r.meters}
  else if(repair?.isComposite(r.evidence)){repair.track(p,st,r);}
  else {
   const track=client.trackFromGeoJSON(r.evidence);if(!eq(track.points,r.points)||!eq(track.cues,r.cues)||track.meters!==r.meters)throw Error('候補の生応答不一致');
   if(st.kind==='road')client.auditRegionalRoad(r.evidence,track,c.vehicle);
   else if(st.kind==='road-tunnel'&&c.vehicle!==0)client.auditKanmon125(r.evidence,track,[st.from,st.to]);
   else if(st.kind==='highway'&&c.vehicle===2&&['seto-highway','akashi-naruto','shimanami-highway'].includes(st.crossingId)){
    const seto=st.crossingId==='seto-highway',key=seto?'seto':st.crossingId==='shimanami-highway'?'e76':'akashi',api=key==='e76'?root.BNaviRegionalE76||(typeof require==='function'?require('./regional-e76.js'):null):seto?root.BNaviRegionalSeto||(typeof require==='function'?require('./regional-seto.js'):null):root.BNaviRegionalAkashiNaruto||(typeof require==='function'?require('./regional-akashi.js'):null),data=deps[key]||(typeof require==='function'?require('./data/'+key+'_ic_reference.json'):null);
    if(!api||!data||data.sourceSha256!==c.catalogueRevision||st.referenceRevision!==data.sourceSha256)throw Error('四国横断資料不一致');api.audit(data,r.evidence,track,st.direction);
   }
   else if(st.kind==='highway'&&c.vehicle===2){const ic=root.BNaviRegionalIC||(typeof require==='function'?require('./regional-ic.js'):null);if(ic.audit(r.evidence,track,st.direction).revision!==c.icRevision)throw Error('IC資料不一致')}
   else throw Error('未対応横断');
  }
  const generalFallback=st.kind==='road'&&r.evidence?.kind===repair?.GENERAL;
  meters+=r.meters;sections.push({id:st.id,generalFallback,kind:st.kind,type:st.kind==='push-walk'?'walk':'road',points:clone(r.points),meters:r.meters,referenceOnly:true,navigable:false,gpx:null,color:st.kind==='push-walk'?'#b87925':'#7957b5',width:5,...(st.kind==='push-walk'?{dash:'6 6',label:'人道参考線・押し歩き'}:{label:generalFallback?'通常の道路ルート（好みの条件は未反映）':'道路候補（計画用）'})});
 }
 if(crossings.size!==1)throw Error('横断候補の条件不一致');
 const sharedRoadPoints=p.endpointBindings?runner.sharedPoints(p,snapshot.results,{complete:true}):null;
 const closure=loop.meters(sections[0].points[0],sections.at(-1).points.at(-1));if(closure>30)throw Error('周遊の帰着位置不一致');
 const {regionalDigAlternative,regionalDigAlternativeLeg,...request}=c.options.request??{};
 const identity=runner.planKey({...p,context:{...c,options:{...c.options,request}}});
 return {identity,alternative:regionalDigAlternative??0,crossing:[...crossings][0],meters,roadMeters:meters-walking,walkingMeters:walking,...(sharedRoadPoints?{sharedRoadPoints}:{}),endpointRepaired:snapshot.results.some(x=>repair?.isComposite(x.result.evidence)),longRoadSplit:snapshot.results.some(x=>['regional-road-split-v1','regional-dig-corridor-v1'].includes(x.result.evidence?.kind)),generalFallbackMeters:sections.filter(s=>s.generalFallback).reduce((n,s)=>n+s.meters,0),generalFallbackStages:sections.filter(s=>s.generalFallback).map(s=>s.id),closureMeters:closure,overlap:overlapSections(sections),sections,navigable:false,sourceSnapshot:clone(snapshot)};
}
function add(previous,item){
 if(previous&&previous.identity!==item.identity)throw Error('異なる計画の候補は比較できません');
 if(previous&&item.sharedRoadPoints&&!eq(previous.baseline.sharedRoadPoints,item.sharedRoadPoints))throw Error('候補間の実道路接続点が一致しません');
 const baseline=previous?.baseline??item,items=[...(previous?.pool??previous?.candidates??[])],attempted=[...new Set([...(previous?.attempted??[]),item.alternative])];
 const duplicate=items.some(x=>eq(x.sections.map(s=>s.points),item.sections.map(s=>s.points)));
 // This is the initial Dig candidate, NOT the ordinary-road baseline.
 // Provisional preview ceiling only; production distance policy stays untouched.
 const rejected=[...(previous?.rejected??[])];
 if(!duplicate)items.push(item);
 items.sort((a,b)=>a.overlap.ratio-b.overlap.ratio||a.meters-b.meters||a.alternative-b.alternative);
 const distanceBaseline=previous?.distanceBaseline??null,budget=loop.applyDistanceBudget(distanceBaseline?.meters??baseline.meters,items);return {regionalPreview:true,islandPreview:true,identity:item.identity,baseline,pool:items,candidates:budget.accepted,rejected:budget.rejected,attempted,duplicate,showAll:previous?.showAll??false,distanceBaseline,navigable:false};
}
function paths(result,index=0){const palette=['#7957b5','#2585ba','#26976b'],items=result.showAll?result.candidates:[result.candidates[index]];return items.filter(Boolean).flatMap((c,i)=>c.sections.map(s=>({...s,color:s.kind==='push-walk'?'#b87925':s.generalFallback?'#667788':palette[i%palette.length]})))}
const api={candidate,add,paths,overlapSections};root.BNaviRegionalDig=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
