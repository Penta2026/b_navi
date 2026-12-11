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
async function generate({points,vehicle,style,router,geometry,refs,query,bridgePreview,onProgress=()=>{},isCurrent=()=>true}){
 const stops=C.validateLoop(points);if(![0,1].includes(vehicle))throw Error('しまなみディグは原付・125cc以下の試験対応です。大型の島渡りは案内モードを利用してね。');
 if(!router.needsSpecialJourney(stops,vehicle))throw Error('島渡りを含む拠点・経由地を指定してね。');
 const stages=router.plan(stops,vehicle,geometry,refs),roadCount=stages.filter(s=>s.type==='road').length;
 if(roadCount>18)throw Error('島内道路区間が多すぎます。経由地を減らして試してね。');
 const check=()=>{if(!isCurrent())throw Error('計算を中止しました')};
 const run=async(kind,alt)=>summarize(await router.compose(stops,vehicle,1,{geometry,refs,bridgePreview,onProgress:s=>{check();onProgress((kind==='baseline'?'基準':'島内ディグ')+' 道路 '+s.index+'/'+s.total)},query:async(p,v,m,stage)=>{check();const r=await query(p,v,style,kind,alt,stage);check();return r}}));
 const baseline=await run('baseline',0);check();
 const candidates=[],errors=[];
 // Use one DIG pass and at most one alternative pass; avoid simultaneous public requests.
 for(const alt of [0,1]){try{const r=await run('dig',alt);if(!candidates.some(c=>JSON.stringify(c.sections.map(s=>s.points))===JSON.stringify(r.sections.map(s=>s.points))))candidates.push({...r,alternative:alt})}catch(e){check();errors.push(String(e.message||e));if(/HTTP (403|429|502|503)|通信エラー/.test(String(e.message)))break}}
 if(!candidates.length)throw Error('島内ディグ候補なし：'+(errors[0]||'道路経路未確認'));
 const budget=C.applyDistanceBudget(baseline.meters,candidates);return {baseline,candidates:budget.accepted,rejected:budget.rejected,maxMeters:budget.maxMeters,errors};
}
const api={roadOverlap,summarize,generate};root.BNaviDigShimanami=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
