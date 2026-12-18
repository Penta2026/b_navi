/* Phase 10: small-motorcycle island touring preview. Bridge references never enter GPX. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function roadOverlap(sections){
 const roads=sections.filter(s=>s.type==='road'&&!s.anchorOnly);
 // Evaluate disjoint road polylines without inventing connecting geometry.
 // Pairwise matches are estimated via per-road sample positions and headings.
 const bins=new Map();let total=0,repeated=0;
 for(const s of roads)for(let i=1;i<s.points.length;i++){
 const a=s.points[i-1],b=s.points[i],d=C.meters(a,b);if(!d)continue;const n=Math.ceil(d/20),w=d/n;
 const dx=(b[1]-a[1])*Math.cos(a[0]*Math.PI/180),dy=b[0]-a[0],len=Math.hypot(dx,dy);
 for(let j=0;j<n;j++){const t=(j+.5)/n,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],x=Math.floor(p[0]*4000),y=Math.floor(p[1]*4000),u=dx/len,v=dy/len;let hit=false;
 for(let m=x-1;m<=x+1&&!hit;m++)for(let k=y-1;k<=y+1&&!hit;k++)for(const q of bins.get(m+':'+k)||[]){const dot=u*q.u+v*q.v;if(Math.abs(dot)>=.94&&C.meters(p,q.p)<=14&&(dot<0||total-q.at>40)){hit=true;break}}
 if(hit)repeated+=w;else{const key=x+':'+y,arr=bins.get(key)||[];arr.push({p,u,v,at:total});bins.set(key,arr)}total+=w;
 }}
 return {ratio:total?repeated/total:0,repeatedMeters:repeated,meters:total};
}
function summarize(result){const meters=result.sections.reduce((sum,s)=>sum+C.length(s.points),0);return {...result,meters,overlap:roadOverlap(result.sections)}}
// Discover actual OSM road geometry near the island perimeter, not invented
// shoreline coordinates. One small, bounded request per calculation.
const ROAD_TYPES=/^(primary|secondary|tertiary|unclassified|residential)(?:_link)?$/;
function perimeterQuery(stages,router,preferences={coast:true}){
 const ids=[...new Set(stages.filter(s=>s.type==='road'&&!s.wide&&!s.mainlandCrossing&&Number.isInteger(s.island)&&s.island>=0&&s.island<=5).map(s=>s.island))];
 if(!ids.length)return null;
 return '[out:json][timeout:25];('+ids.map(i=>{const p=router.ISLANDS[i],area='(around:6500,'+p.join(',')+')';return 'way["highway"~"^(primary|secondary|tertiary|unclassified|residential)$"]["access"!~"^(no|private)$"]["motor_vehicle"!~"^(no|private)$"]["motorcycle"!~"^(no|private)$"]'+area+';'+(preferences.coast?'way["natural"="coastline"]'+area+';':'')+(preferences.river?'way["waterway"~"^(river|stream)$"]'+area+';':'')+(preferences.mountain?'way["natural"="wood"]'+area+';way["landuse"="forest"]'+area+';node["natural"="peak"]'+area+';':'');}).join('')+');out tags geom;';
}
function anchorsForStage(stage,elements,router,nearest,vehicle,style,terrain=null,preferences=null){
 if(stage.wide||stage.mainlandCrossing||!Number.isInteger(stage.island)||stage.island<0||stage.island>5)return [];
 const center=router.ISLANDS[stage.island],direct=C.meters(stage.from,stage.to);
 if(direct<500)return [];
 const candidates=[];
 for(const way of elements||[]){
  const t=way.tags||{};
  if(!ROAD_TYPES.test(t.highway||'')||['yes'].includes(t.toll)||['yes'].includes(t.motorroad)||['yes'].includes(t.bridge)||['yes'].includes(t.tunnel)||['yes','designated'].includes(t.footway)||['access','vehicle','motor_vehicle','motorcycle',vehicle===0?'mofa':'moped'].some(k=>['no','private','destination','customers'].includes(t[k])))continue;
  if(t.access==='destination'||t.service||t.construction||t.route==='ferry')continue;
  const g=way.geometry||[];
  for(let i=0;i<g.length;i+=Math.max(1,Math.floor(g.length/10))){
   const p=[g[i].lat,g[i].lon];if(!p.every(Number.isFinite)||!router.inArea(p)||router.journeyRegion(p)!==stage.island)continue;
   const x=C.meters(stage.from,p),y=C.meters(p,stage.to),extra=x+y-direct;
   if(Math.min(x,y)<500||extra>Math.max(2500,direct*.65)||extra<100)continue;
   const coast=nearest(p);const scoreTerrain=terrain&&preferences?root.BNaviDigTerrain.value(root.BNaviDigTerrain.weights(p,terrain,.5),preferences):0;if(terrain&&preferences){if(scoreTerrain<=0)continue}else if(!Number.isFinite(coast)||coast>1.5)continue;
   const radial=C.meters(center,p),cross=(stage.to[1]-stage.from[1])*(p[0]-stage.from[0])-(stage.to[0]-stage.from[0])*(p[1]-stage.from[1]);
   candidates.push({point:p,side:Math.sign(cross),score:(terrain&&preferences?-scoreTerrain*4000:coast*2200)+extra*(style==='smart'?.8:.35)-radial*.12});
  }
 }
 // Relative side stays the same when direction reverses, choosing opposite geographic sides.
 const side=1;
 candidates.sort((a,b)=>(a.side===side?0:1)-(b.side===side?0:1)||a.score-b.score);
 return candidates.length?[candidates[0].point]:[];
}
async function generate({points,vehicle,style,router,geometry,refs,query,bridgePreview,onProgress=()=>{},isCurrent=()=>true,perimeterElements=[],nearestCoast=null,terrain=null,preferences=null,autoMix=false}){
 const stops=C.validateLoop(points);if(![0,1].includes(vehicle))throw Error('しまなみディグは原付・125cc以下に対応しています。大型の島渡りは案内モードを利用してね。');
 if(!router.needsSpecialJourney(stops,vehicle))throw Error('島渡りを含む拠点・経由地を指定してね。');
 const stages=router.plan(stops,vehicle,geometry,refs),roadCount=stages.filter(s=>s.type==='road').length;
 if(roadCount>18)throw Error('島内道路区間が多すぎます。経由地を減らして試してね。');
 const T=root.BNaviDigTerrain, mix=autoMix?T.mixPlan(stages):new Map();const check=()=>{if(!isCurrent())throw Error('計算を中止しました')};
 const run=async(kind,alt)=>summarize(await router.compose(stops,vehicle,1,{geometry,refs,bridgePreview,onProgress:s=>{check();onProgress((kind==='baseline'?'基準':'島内ディグ')+' 道路 '+s.index+'/'+s.total)},query:async(p,v,m,stage)=>{check();const choice=kind==='dig'&&alt>=1&&mix.size?T.mixChoice(mix,stage,alt===2):'auto';const selected=autoMix?T.mixPreferences(choice):preferences;const anchors=kind==='dig'&&alt>=1&&nearestCoast&&(!autoMix||choice!=='auto')?anchorsForStage(stage,perimeterElements,router,nearestCoast,v,style,terrain,selected):[];const requested=anchors.length&&p.length===2?[p[0],...anchors,p[1]]:p;const r=await query(requested,v,style,kind,anchors.length?0:Math.min(alt,1),stage,choice);if(anchors.some(q=>!r.track?.points?.some(z=>C.meters(q,z)<=100)))throw Error('外周道路の経由位置を確認できません');check();return r}}));
 const baseline=await run('baseline',0);check();
 const candidates=[],errors=[];
 // Use one DIG pass and at most one alternative pass; avoid simultaneous public requests.
 for(const alt of (mix.size?[0,1,2]:[0,1])){try{const r=await run('dig',alt);if(!candidates.some(c=>JSON.stringify(c.sections.map(s=>s.points))===JSON.stringify(r.sections.map(s=>s.points))))candidates.push({...r,alternative:alt,mix:alt>=1&&mix.size?T.mixScore(r.sections,stages,mix,terrain,alt===2):null,mixAttempt:alt>=1&&mix.size? (alt===1?'山→海':'海→山'):null})}catch(e){check();errors.push(String(e.message||e));if(/HTTP (403|429|502|503)|通信エラー/.test(String(e.message)))break}}
 if(!candidates.length)throw Error('島内ディグ候補なし：'+(errors[0]||'道路経路未確認'));
 const budget=C.applyDistanceBudget(baseline.meters,candidates);return {baseline,candidates:autoMix?T.rankMix(budget.accepted):terrain&&preferences?root.BNaviDigTerrain.rank(budget.accepted.map(c=>({...c,terrain:root.BNaviDigTerrain.score(c.sections,terrain,preferences,.5)}))):budget.accepted,rejected:budget.rejected,maxMeters:budget.maxMeters,errors};
}
const api={roadOverlap,summarize,perimeterQuery,anchorsForStage,generate};root.BNaviDigShimanami=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
