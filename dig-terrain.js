/* Shared DIG terrain preference geometry. OSM features are evidence, not access permission. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function normalize(p){return {coast:p?.coast===true,mountain:p?.mountain===true,river:p?.river===true}}
function segment(p,a,b){const k=111195,cos=Math.cos(p[0]*Math.PI/180),x=(a[1]-p[1])*k*cos,y=(a[0]-p[0])*k,u=(b[1]-a[1])*k*cos,v=(b[0]-a[0])*k,t=Math.max(0,Math.min(1,-(x*u+y*v)/(u*u+v*v||1)));return Math.hypot(x+t*u,y+t*v)}
function inside(p,g){let hit=false;for(let i=0,j=g.length-1;i<g.length;j=i++){const a=g[i],b=g[j];if((a[0]>p[0])!==(b[0]>p[0])&&p[1]<(b[1]-a[1])*(p[0]-a[0])/(b[0]-a[0])+a[1])hit=!hit}return hit}
function build(elements){
 const rivers=[],forests=[],coasts=[],peaks=[];
 for(const e of elements||[]){const t=e.tags||{},g=(e.geometry||[]).map(p=>[p.lat,p.lon]).filter(p=>p.every(Number.isFinite));
 if(t.natural==='peak'&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)&&Number(t.ele)>=100)peaks.push([e.lat,e.lon]);
 if(g.length<2)continue;
 if(t.natural==='coastline')coasts.push(g);
 if(['river','stream'].includes(t.waterway)&&t.tunnel!=='yes'&&t.covered!=='yes')rivers.push(g);
 if((t.natural==='wood'||t.landuse==='forest')&&g.length>=4&&C.meters(g[0],g.at(-1))<2)forests.push({g,minLat:Math.min(...g.map(p=>p[0])),maxLat:Math.max(...g.map(p=>p[0])),minLon:Math.min(...g.map(p=>p[1])),maxLon:Math.max(...g.map(p=>p[1]))});
 }
 // Index line segments in roughly 500m cells; query nearby only.
 function index(lines){const bins=new Map(),scale=200;for(const g of lines)for(let i=1;i<g.length;i++){const a=g[i-1],b=g[i];const n=Math.max(1,Math.ceil(C.meters(a,b)/300));for(let j=0;j<n;j++){const x=[a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n],y=[a[0]+(b[0]-a[0])*(j+1)/n,a[1]+(b[1]-a[1])*(j+1)/n];const key=Math.floor(x[0]*scale)+':'+Math.floor(x[1]*scale);const list=bins.get(key)||[];list.push([x,y]);bins.set(key,list)}}return p=>{let d=Infinity;const x=Math.floor(p[0]*scale),y=Math.floor(p[1]*scale);for(let i=x-5;i<=x+5;i++)for(let j=y-5;j<=y+5;j++)for(const [a,b] of bins.get(i+':'+j)||[])d=Math.min(d,segment(p,a,b));return d/1000}}
 const coast=index(coasts),river=index(rivers);
 return {coast,river,mountain:p=>{const forest=forests.some(f=>p[0]>=f.minLat&&p[0]<=f.maxLat&&p[1]>=f.minLon&&p[1]<=f.maxLon&&inside(p,f.g));const peak=peaks.some(q=>C.meters(p,q)<=2500);return forest&&peak?1:forest?.65:peak?.35:0},available:{coast:coasts.length>0,river:rivers.length>0,mountain:forests.length>0||peaks.length>0}};
}
function weights(p,features,coastLimit=.5){return {coast:Math.max(0,1-features.coast(p)/coastLimit),river:Math.max(0,1-features.river(p)/.25),mountain:features.mountain(p)}}
function value(w,prefs){const keys=Object.keys(normalize(prefs)).filter(k=>prefs[k]);return keys.length?Math.max(...keys.map(k=>w[k]||0)):0}
function score(sections,features,prefs,coastLimit=.5){let total=0,preferred=0;const meters={coast:0,mountain:0,river:0};for(const s of sections)if(s.type==='road'&&!s.anchorOnly)for(let i=1;i<s.points.length;i++){const a=s.points[i-1],b=s.points[i],d=C.meters(a,b),n=Math.max(1,Math.ceil(d/100));for(let j=0;j<n;j++){const t=(j+.5)/n,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],w=weights(p,features,coastLimit);total+=d/n;preferred+=d/n*value(w,prefs);for(const k of Object.keys(meters))meters[k]+=d/n*w[k]}}return {fraction:total?preferred/total:0,meters,preferredMeters:preferred,totalMeters:total}}
function rank(candidates){if(!candidates.length||!candidates[0].terrain)return candidates;const best=candidates[0];const eligible=candidates.filter(c=>c.terrain&&c.overlap.ratio<=best.overlap.ratio+.05&&c.terrain.fraction>=best.terrain.fraction+.03).sort((a,b)=>b.terrain.fraction-a.terrain.fraction||a.overlap.ratio-b.overlap.ratio);return eligible.length?[eligible[0],...candidates.filter(c=>c!==eligible[0])]:candidates}
const cache=new Map();
async function fetchElements(query,fetcher=fetch){if(cache.has(query))return cache.get(query);let last;for(const endpoint of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter']){try{const r=await fetcher(endpoint,{method:'POST',body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if(!Array.isArray(data.elements)||data.remark)throw Error(data.remark||'OSM応答不正');if(cache.size>=12)cache.delete(cache.keys().next().value);cache.set(query,data.elements);return data.elements}catch(e){last=e}}throw Error('地形データ取得失敗：'+String(last?.message||last))}
function mixPlan(stages){const groups=new Map(),out=new Map();for(const s of stages){if(s.type!=='road'||s.wide||s.mainlandCrossing||!Number.isInteger(s.island)||s.island<0||s.island>5||C.meters(s.from,s.to)<500)continue;const group=groups.get(s.island)||[];group.push(s);groups.set(s.island,group)}
for(const group of groups.values()){const used=new Set();for(let i=0;i<group.length;i++){if(used.has(i))continue;const a=group[i];let best=-1,gap=Infinity;for(let j=i+1;j<group.length;j++){const b=group[j];if(used.has(j))continue;const d=C.meters(a.from,b.to)+C.meters(a.to,b.from);if(d<gap&&d<=1500){best=j;gap=d}}if(best>=0){used.add(i);used.add(best);out.set(stageKey(a),'mountain');out.set(stageKey(group[best]),'coast')}}}return out}
function stageKey(s){return JSON.stringify([s.island,s.checkpoint,s.from,s.to])}
function mixChoice(plan,stage,reverse=false){const t=plan.get(stageKey(stage));return !t?'auto':reverse?(t==='mountain'?'coast':'mountain'):t}
function mixPreferences(t){return {coast:t==='coast',mountain:t==='mountain',river:false}}
function rankMix(candidates){if(!candidates.length)return candidates;const best=candidates[0];const eligible=candidates.filter(c=>c.mix&&c.overlap.ratio<=best.overlap.ratio+.05&&c.mix.score>=.12).sort((a,b)=>b.mix.score-a.mix.score||a.overlap.ratio-b.overlap.ratio);return eligible.length?[eligible[0],...candidates.filter(c=>c!==eligible[0])]:candidates}
function mixScore(sections,stages,plan,features,reverse){if(!features?.available?.mountain||!features?.available?.coast)return null;let mountain=0,coast=0,mountainTotal=0,coastTotal=0;for(let i=0;i<stages.length;i++){const t=mixChoice(plan,stages[i],reverse);if(t==='auto'||sections[i]?.type!=='road')continue;const v=score([sections[i]],features,mixPreferences(t));if(t==='mountain'){mountain+=v.preferredMeters;mountainTotal+=v.totalMeters}else{coast+=v.preferredMeters;coastTotal+=v.totalMeters}}if(!mountainTotal||!coastTotal)return null;return {mountain:mountain/mountainTotal,coast:coast/coastTotal,score:Math.min(mountain/mountainTotal,coast/coastTotal)}}
const api={normalize,build,weights,value,score,rank,fetchElements,mixPlan,mixChoice,mixPreferences,mixScore,rankMix};root.BNaviDigTerrain=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
