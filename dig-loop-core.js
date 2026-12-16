/* DIG phase 4: bounded candidate generation; no artificial road geometry. */
(function(root){'use strict';
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;
function meters(a,b){const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))}
function length(points){return points.slice(1).reduce((n,p,i)=>n+meters(points[i],p),0)}
function segmentDistance(p,a,b){const r=Math.PI/180,k=111195,cos=Math.cos(p[0]*r);const x=(a[1]-p[1])*k*cos,y=(a[0]-p[0])*k,u=(b[1]-a[1])*k*cos,v=(b[0]-a[0])*k;const t=Math.max(0,Math.min(1,-(x*u+y*v)/(u*u+v*v||1)));return {d:Math.hypot(x+t*u,y+t*v),t}}
function validateLoop(points){if(!Array.isArray(points)||points.length<3||points.length>52||!points.every(valid))throw Error('拠点と経由地が不正です');if(meters(points[0],points.at(-1))>0.01)throw Error('拠点へ戻る周遊経路が必要です');if(points.slice(1,-1).some(p=>meters(p,points[0])<1))throw Error('拠点と異なる経由地が必要です');return points.map(p=>p.slice())}
function verifyTrack(track,stops){const p=track?.points;if(!Array.isArray(p)||p.length<2||p.length>100000||!p.every(valid))throw Error('道路軌跡が不正です');if(meters(p[0],stops[0])>300||meters(p.at(-1),stops.at(-1))>300||meters(p[0],p.at(-1))>50)throw Error('周遊ルートが拠点へ帰着していません');let from=0,frac=0;for(const stop of stops.slice(1,-1)){let found=false;for(let j=from;j<p.length-1;j++){const hit=segmentDistance(stop,p[j],p[j+1]);if(hit.d<=100&&(j>from||hit.t>=frac)){from=j;frac=hit.t;found=true;break}}if(!found)throw Error('指定順の経由地を確認できません');}const distance=length(p);if(!Number.isFinite(distance)||distance<=0)throw Error('周遊距離が不正です');return distance}
// Distance-weighted approximate geometric reuse. No OSM edge IDs available.
// Sample at <=20 m; match earlier, aligned segments within 8 m, either direction.
// Ignore the immediately adjacent 40 m unless travel is reversed (U-turn).
function overlap(points){
 const total=length(points);if(!Number.isFinite(total)||total<=0)throw Error('重複評価の距離が不正です');
 const step=Math.max(20,total/100000),tol=8,cell=Math.max(32,step+2*tol),cos=Math.cos(points[0][0]*Math.PI/180),k=111195;
 const xy=p=>[(p[1]-points[0][1])*k*cos,(p[0]-points[0][0])*k];
 const bins=new Map();let covered=0,repeat=0;
 for(let i=1;i<points.length;i++){const a=xy(points[i-1]),b=xy(points[i]),dx=b[0]-a[0],dy=b[1]-a[1],norm=Math.hypot(dx,dy),dist=meters(points[i-1],points[i]);if(norm===0||dist===0)continue;
 const n=Math.ceil(dist/step),weight=dist/n,ux=dx/norm,uy=dy/norm;
 for(let j=0;j<n;j++){const t=(j+.5)/n,x=a[0]+dx*t,y=a[1]+dy*t,ix=Math.floor(x/cell),iy=Math.floor(y/cell),along=covered+weight/2;let hit=false;
 for(let xx=ix-1;xx<=ix+1&&!hit;xx++)for(let yy=iy-1;yy<=iy+1&&!hit;yy++){const bucket=bins.get(xx+':'+yy);if(!bucket)continue;for(const q of bucket){const dot=ux*q.ux+uy*q.uy;if(Math.abs(dot)<.94)continue;if(dot>0&&along-q.along<40)continue;const rx=x-q.x,ry=y-q.y;if(Math.abs(rx*q.uy-ry*q.ux)<=tol&&Math.abs(rx*q.ux+ry*q.uy)<=q.half+weight/2+2){hit=true;break}}}
 if(hit)repeat+=weight;
 // Index only previously unmatched pieces. This prevents quadratic work on repeated laps.
 if(!hit){const key=ix+':'+iy;let bucket=bins.get(key);if(!bucket)bins.set(key,bucket=[]);bucket.push({x,y,ux,uy,along,half:norm/n/2});}
 covered+=weight;
 }}
 return {meters:total,repeatedMeters:Math.min(total,repeat),ratio:Math.min(1,repeat/total),uniqueMeters:Math.max(0,total-repeat)};
}
function rankCandidates(candidates){return candidates.map(c=>({...c,overlap:overlap(c.track.points)})).sort((a,b)=>a.overlap.ratio-b.overlap.ratio||a.overlap.repeatedMeters-b.overlap.repeatedMeters||a.meters-b.meters||a.alternative-b.alternative)}
// +50% is a soft target; +70% is a hard candidate acceptance ceiling.
// Shorter genuine loops are welcome: never add distance just to reach +30%.
const DISTANCE_POLICY=Object.freeze({preferredMin:1.3,target:1.5,max:1.7});
function applyDistanceBudget(baselineMeters,candidates){
 if(!Number.isFinite(baselineMeters)||baselineMeters<=0)throw Error('基準周遊距離が不正です');
 const maxMeters=baselineMeters*DISTANCE_POLICY.max;
 const accepted=[],rejected=[];
 for(const c of candidates){
  if(!Number.isFinite(c.meters)||c.meters<=0)throw Error('候補距離が不正です');
  const ratio=c.meters/baselineMeters;
  const row={...c,distanceRatio:ratio,extraPercent:(ratio-1)*100,distanceBand:ratio>DISTANCE_POLICY.max?'over':ratio>DISTANCE_POLICY.target?'extended':ratio>=DISTANCE_POLICY.preferredMin?'target':'compact'};
  (c.meters<=maxMeters?accepted:rejected).push(row);
 }
 // Keep overlap as the primary criterion. For near-equivalent overlap (2
 // percentage-point buckets), prefer shorter <=150% loops over extended ones.
 const bucket=c=>Math.floor(c.overlap.ratio/0.02+1e-9);
 accepted.sort((a,b)=>bucket(a)-bucket(b)||Number(a.distanceBand==='extended')-Number(b.distanceBand==='extended')||a.overlap.ratio-b.overlap.ratio||a.meters-b.meters||a.alternative-b.alternative);
 return {accepted,rejected,maxMeters,baselineMeters,policy:DISTANCE_POLICY};
}
function coastalVariant(points,bundled){
 if(typeof bundled!=='function')return null;const out=[points[0]];let added=0;
 for(let i=1;i<points.length;i++){const anchors=bundled(points[i-1],points[i])||[];if(!added&&anchors.length&&points.length+anchors.length<=52){out.push(...anchors.map(a=>a.point));added+=anchors.length}out.push(points[i])}return added?out:null;
}
function preferCoastal(candidates){
 // Explicit coast choice can trade up to 10 overlap percentage points
 // for meaningful extra coastal distance; never override the distance cap.
 if(!candidates.length)return candidates;const best=candidates[0];
 if(!best.coast)return candidates;
 const eligible=candidates.filter(c=>c.coast&&c.overlap.ratio<=best.overlap.ratio+.10&&c.coast.coastalKm>=best.coast.coastalKm+5&&c.coast.fraction>=best.coast.fraction+.03);
 eligible.sort((a,b)=>b.coast.coastalKm-a.coast.coastalKm||a.overlap.ratio-b.overlap.ratio);
 const first=eligible[0];return first?[first,...candidates.filter(c=>c!==first)]:candidates;
}
async function generate({points,vehicle,style,query,onProgress=()=>{},isCurrent=()=>true,coastScore=null,coastalPoints=null}){const stops=validateLoop(points);if(![0,1,2].includes(vehicle)||!['smart','adventure','luxury'].includes(style)||typeof query!=='function')throw Error('ディグ条件が不正です');const check=()=>{if(!isCurrent())throw Error('計算を中止しました')};const candidates=[],errors=[];const request=async (kind,alternative,requested=stops)=>{check();onProgress(kind==='baseline'?'基準周遊距離を計算中':'ディグ候補 '+(alternative+1)+' を計算中');const result=await query(requested,vehicle,style,kind,alternative);check();return {...result,kind,alternative,meters:verifyTrack(result.track,requested)}};
const baseline=await request('baseline',0);for(const alt of [0,1,2]){try{const x=await request('dig',alt);if(!candidates.some(y=>JSON.stringify(y.track.points)===JSON.stringify(x.track.points)))candidates.push(x)}catch(e){check();errors.push({alternative:alt,message:String(e.message||e)});if(/HTTP (403|429|502|503)|watchdog|追加通信を一時停止中|通信エラー/.test(String(e.message)))break}}
if(coastalPoints&&candidates.length&&!errors.some(e=>/HTTP (403|429|502|503)|watchdog|追加通信を一時停止中|通信エラー/.test(e.message))){try{const x=await request('dig',0,coastalPoints);if(!candidates.some(y=>JSON.stringify(y.track.points)===JSON.stringify(x.track.points)))candidates.push(x)}catch(e){check();errors.push({alternative:0,message:String(e.message||e)})}}
if(!candidates.length)throw Error('ディグ候補を取得できません：'+(errors[0]?.message||'候補なし'));const budget=applyDistanceBudget(baseline.meters,rankCandidates(candidates));return {baseline:{...baseline,overlap:overlap(baseline.track.points)},candidates:coastScore?preferCoastal(budget.accepted.map(c=>({...c,coast:coastScore(c.track.points)}))):budget.accepted,rejected:budget.rejected,maxMeters:budget.maxMeters,policy:budget.policy,errors};}
const api={meters,length,validateLoop,verifyTrack,overlap,rankCandidates,DISTANCE_POLICY,applyDistanceBudget,coastalVariant,preferCoastal,generate};root.BNaviDigLoop=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
