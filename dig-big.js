/* DIG 126cc+: actual motorway connector between mapped IC access roads.
 * Intermediate islands without stops remain transit only. No small-bike reference lines. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const same=(a,b)=>C.meters(a,b)<2;
function icQuery(points){const lats=points.map(p=>p[0]),lons=points.map(p=>p[1]);const box=[Math.max(33.98,Math.min(...lats)-.08),Math.max(132.85,Math.min(...lons)-.08),Math.min(34.48,Math.max(...lats)+.08),Math.min(133.32,Math.max(...lons)+.08)].join(',');return '[out:json][timeout:25];way["highway"="motorway_link"]('+box+')->.ramps;node(w.ramps)->.rnodes;way(bn.rnodes)["highway"~"^(primary|secondary|tertiary|unclassified|residential)(_link)?$"]["access"!~"^(private|no)$"]["motor_vehicle"!~"^(private|no)$"]["motorcycle"!~"^(private|no)$"]["toll"!="yes"]["motorroad"!="yes"]->.roads;(.ramps;.roads;);out geom;';}
function gates(elements,router){
 const ramps=new Set();for(const e of elements||[])if(e.tags?.highway==='motorway_link'&&!['no','private'].includes(e.tags?.motorcycle)&&!['no','private'].includes(e.tags?.motor_vehicle)&&!['no','private'].includes(e.tags?.access))for(const id of [e.nodes?.[0],e.nodes?.at(-1)])if(id!=null)ramps.add(id);
 const result=[];for(const e of elements||[]){const t=e.tags||{};if(!/^(primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(t.highway||'')||t.toll==='yes'||t.motorroad==='yes'||['access','vehicle','motor_vehicle','motorcycle'].some(k=>['no','private','destination','customers'].includes(t[k])))continue;
 for(let i=0;i<(e.nodes||[]).length;i++)if(ramps.has(e.nodes[i])){const g=e.geometry?.[i],p=[g?.lat,g?.lon];if(valid(p)&&!result.some(q=>same(p,q.point)))result.push({point:p,region:router.journeyRegion(p)})}}
 return result;
}
function plan(stops,router,big,gateList,options){
 C.validateLoop(stops);const trip=big.plan(stops,2,options);if(!trip?.bridgeCount)throw Error('大型しまなみ島渡りがありません');
 const stages=[];const gate=(p,r)=>{const g=gateList.filter(x=>x.region===r&&C.meters(x.point,p)<=18000).sort((a,b)=>C.meters(a.point,p)-C.meters(b.point,p))[0];if(!g)throw Error('指定島のIC一般道接続を確認できません。案内モードを利用してね。');return g.point};
 const road=(from,to,checkpoint,island,checkpointEnd)=>stages.push({type:'road',from,to,checkpoint,island,checkpointEnd,wide:island<0||island>5});
 for(const leg of trip.legs){const from=stops[leg.index-1],to=stops[leg.index];if(!leg.bridges.length){road(from,to,leg.index,leg.from,true);continue}
 const entry=gate(from,leg.from),exit=gate(to,leg.to);
 road(from,entry,leg.index,leg.from,false);stages.push({type:'highway',from:entry,to:exit,checkpoint:leg.index,bridges:leg.bridges,fromRegion:leg.from,toRegion:leg.to});road(exit,to,leg.index,leg.to,true);
 }
 if(stages.length>36)throw Error('区間数が多すぎます');return stages;
}
function checkTrack(stage,track,big,refs){
 const pts=track?.points;if(!Array.isArray(pts)||pts.length<2||pts.length>100000||!pts.every(valid)||C.meters(pts[0],stage.from)>30||C.meters(pts.at(-1),stage.to)>30)throw Error('IC・道路の接続を確認できません（30m以内）');
 if(stage.type==='highway'){big.checkBridgeProximity(track,stage.bridges,refs);if(pts.some(p=>p[0]<33.98||p[0]>34.48||p[1]<132.85||p[1]>133.32))throw Error('しまなみ高速接続範囲外です');if(C.length(pts)>Math.max(12000,C.meters(stage.from,stage.to)*2.5))throw Error('高速接続が大きく遠回りしています');}
 const cues=track.cues||[];if(!Array.isArray(cues)||cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=pts.length||typeof c.desc!=='string'))throw Error('案内指示が不正です');
 return {points:pts,cues};
}
async function generate({points,router,big,refs,gateList,style,query,terrain,preferences,elements=[],isCurrent=()=>true,onProgress=()=>{},autoMix=false}){
 const stages=plan(points,router,big,gateList),S=root.BNaviDigShimanami,T=root.BNaviDigTerrain,cache=new Map(),mix=autoMix?T.mixPlan(stages):new Map();
 const check=()=>{if(!isCurrent())throw Error('計算中止')};
 async function run(kind,alt){const sections=[];for(let i=0;i<stages.length;i++){check();const s=stages[i];onProgress((kind==='baseline'?'基準':'大型ディグ')+' '+(i+1)+'/'+stages.length+(s.type==='highway'?' 高速接続':' 一般道'));
 let track;if(s.type==='road'&&same(s.from,s.to))track={points:[s.from,s.to],cues:[]};else if(s.type==='highway'&&cache.has(i))track=cache.get(i);else{
 const choice=kind==='dig'&&alt>=1&&mix.size?T.mixChoice(mix,s,alt===2):'auto';const selected=autoMix?T.mixPreferences(choice):preferences;const anchors=s.type==='road'&&kind==='dig'&&alt>=1&&terrain&&(!autoMix||choice!=='auto')?S.anchorsForStage(s,elements,router,terrain.coast,2,style,terrain,selected):[];
 const r=await query([s.from,...anchors,s.to],s,kind,anchors.length?0:Math.min(alt,1),choice);check();track=checkTrack(s,r.track,big,refs);if(anchors.some(p=>!track.points.some(q=>C.meters(p,q)<=100)))throw Error('地形経由点未確認');if(s.type==='highway')cache.set(i,track);
 }
 if(sections.length&&C.meters(sections.at(-1).points.at(-1),track.points[0])>30)throw Error('区間の接続が不正です');
 sections.push({...s,...track,label:s.type==='highway'?'しまなみ高速接続':'一般道ディグ',color:s.type==='highway'?'#287a9c':'#7957b5',width:5,anchorOnly:s.type==='road'&&same(s.from,s.to)});
 }const r=S.summarize({sections});return {...r,alternative:alt,terrain:!autoMix&&terrain?T.score(sections,terrain,preferences):null,mix:alt>=1&&mix.size?T.mixScore(sections,stages,mix,terrain,alt===2):null,mixAttempt:alt>=1&&mix.size?(alt===1?'山→海':'海→山'):null};}
 const baseline=await run('baseline',0),candidates=[],errors=[];for(const alt of (mix.size?[0,1,2]:[0,1])){try{const r=await run('dig',alt);if(!candidates.some(c=>JSON.stringify(c.sections.map(s=>s.points))===JSON.stringify(r.sections.map(s=>s.points))))candidates.push(r)}catch(e){check();errors.push(String(e.message||e));if(/HTTP (403|429|502|503)|通信エラー/.test(String(e.message)))break}}
 if(!candidates.length)throw Error(errors[0]||'大型候補なし');const budget=C.applyDistanceBudget(baseline.meters,candidates);return {baseline,candidates:autoMix?T.rankMix(budget.accepted):T.rank(budget.accepted),maxMeters:budget.maxMeters,rejected:budget.rejected,errors,big:true};
}
function validate(record,router,big,refs){if(record?.version!==3||record.vehicle!==2||!['smart','adventure','luxury'].includes(record.style)||!Number.isFinite(record.baselineMeters)||record.baselineMeters<=0)throw Error('大型保存条件不正');const stops=C.validateLoop(record.stops),stages=plan(stops,router,big,record.gates||[]);if(!Array.isArray(record.sections)||record.sections.length!==stages.length)throw Error('大型区間不正');const sections=stages.map((s,i)=>{const r=record.sections[i];if(r.type!==s.type)throw Error('区間種別不正');return {...s,...checkTrack(s,r,big,refs),label:s.type==='highway'?'しまなみ高速接続':'一般道ディグ',color:s.type==='highway'?'#287a9c':'#7957b5',width:5}});for(let i=1;i<sections.length;i++)if(C.meters(sections[i-1].points.at(-1),sections[i].points[0])>30)throw Error('区間接続不正');const meters=sections.reduce((n,s)=>n+C.length(s.points),0);if(meters<=0||meters>record.baselineMeters*C.DISTANCE_POLICY.max)throw Error('距離上限超過');return {...record,stops,sections,meters};}
function merged(record){const track={points:[],cues:[]};for(const s of record.sections){const offset=track.points.length;track.points.push(...s.points);for(const c of s.cues||[])track.cues.push({...c,offset:c.offset+offset,point:s.points[c.offset]})}return track}
// Exact index ranges in the globally densified merged track, including seam vertices.
function roadRanges(record,step=100){let index=-1,prev=null;return record.sections.map(s=>{let start;for(let i=0;i<s.points.length;i++){const p=s.points[i];index+=prev?Math.max(1,Math.ceil(C.meters(prev,p)/step)):1;if(i===0)start=index;prev=p}return {start,end:index,type:s.type,island:s.island,wide:!!s.wide}})}
function detourRange(record,progress,position,router,points,cum){const ranges=roadRanges(record),r=ranges.find(x=>progress>=x.start&&progress<=x.end);if(!r||r.type!=='road'||r.wide||!Number.isInteger(r.island)||r.island<0||r.island>5)throw Error('高速・広域接続では迂回できません');if(!points?.[progress]||!Number.isFinite(cum?.[progress])||C.meters(position,points[progress])>35||router.journeyRegion(position)!==r.island)throw Error('島内一般道の現在位置を確認できません');if((cum[progress]-cum[r.start])*1000<100||(cum[r.end]-cum[progress])*1000<800)throw Error('IC・区間端の近くでは迂回できません');let end=r.end;while(end>progress&&(cum[r.end]-cum[end])*1000<100)end--;return {...r,limit:end}}
function verifyDetour(track,range,router){if(!Array.isArray(track?.points)||track.points.some(p=>!router.inArea(p)||router.journeyRegion(p)!==range.island))throw Error('島内一般道以外への迂回はできません');return true}
const api={icQuery,gates,plan,checkTrack,generate,validate,merged,roadRanges,detourRange,verifyDetour};root.BNaviDigBig=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
