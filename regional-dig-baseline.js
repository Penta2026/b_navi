/* Same stops, vehicle, and approved crossing; general BRF, no Dig tuning. */
(function(root){'use strict';
const get=(name,path)=>root[name]||(typeof require==='function'?require(path):null);
const policy=get('BNaviRegionalRoutePlan','./regional-route-plan.js'),runner=get('BNaviRegionalStageRunner','./regional-stage-runner.js'),records=get('BNaviRegionalDigRecord','./regional-dig-record.js'),client=get('BNaviPublicBrouter','./public-brouter-client.js'),adapter=get('BNaviRegionalKanmon','./regional-kanmon.js'),loop=get('BNaviDigLoop','./dig-loop-core.js');
function phase4For(p,deps){const k=p.context.adapterRevision==='phase4-seto-dev1'?'seto':p.context.adapterRevision==='phase4-akashi-dev1'?'akashi':p.context.adapterRevision==='phase4-e76-dev1'?'e76':null;return k?{data:deps[k],api:k==='e76'?get('BNaviRegionalE76','./regional-e76.js'):k==='seto'?get('BNaviRegionalSeto','./regional-seto.js'):get('BNaviRegionalAkashiNaruto','./regional-akashi.js')}:null;}
function plan(item,deps){
 const v=records.create(item,deps),p=v.record.snapshot.regionalPlan,c=p.context,points=p.points,phase4=phase4For(p,deps),regions=points.map(x=>phase4?get('BNaviRegionalShikoku','./regional-shikoku.js').mainland(x)||deps.hint(x).region:deps.hint(x).region);
 const spec={points,regions,vehicle:c.vehicle,journey:'guide',style:'general',options:{custom:null,request:{}},ferryPolicy:c.ferryPolicy,highwayPolicy:c.highwayPolicy,catalogue:deps.catalogue,profileRevision:c.profileRevision,adapterRevision:c.adapterRevision,enableKanmonIC:item.crossing==='kanmon-highway'};
 const q=policy.plan(spec),selection=Object.fromEntries(q.legs.filter(l=>l.type==='crossing').map(l=>[l.index,l.candidates.findIndex(x=>x.crossings.length===1&&x.crossings[0].id===item.crossing)]));
 let compiled=phase4?phase4.api.compile({...spec,data:phase4.data}):runner.compile({...spec,selection,approvals:[item.crossing]});
 if(p.endpointBindings){
  const region=q=>phase4?get('BNaviRegionalShikoku','./regional-shikoku.js').mainland(q)||deps.hint(q).region:deps.hint(q).region;
  compiled=runner.bindEndpoints(compiled,p.endpointBindings,(a,b)=>!!region(a)&&region(a)===region(b));
 }
 if(!compiled.executable||runner.planKey(compiled.stages)!==runner.planKey(p.stages))throw Error('一般基準の横断・区間不一致');
 return compiled;
}
function audit(item,deps,snapshot){
 const p=plan(item,deps);
 if(snapshot?.status!=='complete'||snapshot.navigable!==false||snapshot.completed!==p.stages.length||snapshot.total!==p.stages.length||snapshot.results?.length!==p.stages.length)throw Error('一般基準未完了');
 let meters=0,walking=0,previous=null;
 for(const [i,x] of snapshot.results.entries()){
  const st=p.stages[i],r=x.result;if(runner.planKey(st)!==runner.planKey(x.stage))throw Error('一般基準区間不一致');runner.checkResult(st,r,p.context);
  if(previous){const gap=loop.meters(previous.result.points.at(-1),r.points[0]),limit=st.crossingId==='kanmon-highway'||previous.stage.crossingId==='kanmon-highway'?15:['seto-highway','akashi-naruto','shimanami-highway'].includes(st.crossingId)||['seto-highway','akashi-naruto','shimanami-highway'].includes(previous.stage.crossingId)?30:st.referenceOnly||previous.stage.referenceOnly?120:30;if(gap>limit)throw Error('一般基準接続不一致')}
  if(st.kind==='push-walk'){if(r.meters!==780||runner.planKey(r.points)!==runner.planKey([st.from,st.to]))throw Error('押し歩き基準不一致');walking+=r.meters}
  else {const t=client.trackFromGeoJSON(r.evidence);if(runner.planKey(t.points)!==runner.planKey(r.points)||runner.planKey(t.cues)!==runner.planKey(r.cues)||t.meters!==r.meters)throw Error('基準原典不一致');
   if(st.kind==='road')client.auditRegionalRoad(r.evidence,t,p.context.vehicle);
   else if(st.kind==='road-tunnel')client.auditKanmon125(r.evidence,t,[st.from,st.to]);
   else if(st.kind==='highway'){const x=phase4For(p,deps);if(x)x.api.audit(x.data,r.evidence,t,st.direction);else get('BNaviRegionalIC','./regional-ic.js').audit(r.evidence,t,st.direction);}
   else throw Error('未対応横断');
  }
  meters+=r.meters;previous=x;
 }
 if(p.endpointBindings&&runner.planKey(runner.sharedPoints(p,snapshot.results,{complete:true}))!==runner.planKey(item.sharedRoadPoints))throw Error('一般BRFとディグの実道路接続点が異なります');
 if(loop.meters(snapshot.results[0].result.points[0],previous.result.points.at(-1))>30)throw Error('一般基準帰着不一致');
 return {identity:item.identity,meters,roadMeters:meters-walking,walkingMeters:walking,profile:p.context.profile,snapshot:JSON.parse(JSON.stringify(snapshot)),navigable:false};
}
async function calculate(item,deps,{onProgress=()=>{},isCurrent=()=>true,netFetch,query}={}){
 const compiled=plan(item,deps);if(!isCurrent())throw Error('計算中止');
 let session,cancelled=false;const phase4=phase4For(compiled,deps),handlers={...(netFetch?{netFetch}:{}),...(query?{query}:{}),onProgress:s=>{if(!isCurrent()){if(!cancelled){cancelled=true;session.cancel()}return}onProgress('一般BRF基準 '+s.completed+'/'+s.total+' 区間 '+s.status)}};session=phase4?phase4.api.create(compiled,phase4.data,{...handlers,...(query?{queryRoad:query}:{})}):adapter.create(compiled,handlers);
 const s=await session.resume();if(!isCurrent())throw Error('計算中止');
 if(s.status!=='complete')throw Error('一般BRF基準 '+s.completed+'/'+s.total+' 区間保持：'+(s.failure?.message||s.status));
 return audit(item,deps,s);
}
function apply(group,baseline){
 if(group.identity!==baseline.identity||!Number.isFinite(baseline.meters)||baseline.meters<=0)throw Error('基準条件不一致');
 const pool=group.pool??group.candidates;
 const b=loop.applyDistanceBudget(baseline.meters,pool);
 return {...group,pool,distanceBaseline:baseline,candidates:b.accepted,rejected:b.rejected,confirmed:null,showAll:false};
}
const api={plan,audit,calculate,apply};root.BNaviRegionalDigBaseline=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
