/* 15.6.2: standalone rain comparison engine. No UI, state, routing-profile or GPX writes.
 * Adapters supply verified ordered sections and a legal-route query/validator.
 * Fixed sections (bridges, highway connections, walking references) remain identical. */
(function(root){'use strict';
const R=root.BNaviWeatherRouteCore||(typeof require==='function'?require('./weather-route-core.js'):null);
const W=root.BNaviWeather||(typeof require==='function'?require('./weather-core.js'):null);
const POLICY=Object.freeze({maxSamples:36,spacingKm:5,maxExtraRatio:.35,maxExtraKm:40,maxAreas:6,radius:2000,stopBufferKm:2.5,minImprovementKm:.5});
const fixed=s=>s.fixed===true||s.anchorOnly===true||s.referenceOnly===true||s.type!=='road';
function prepare(route){
 const sections=route?.sections;
 if(!Array.isArray(sections)||!sections.length||sections.length>POLICY.maxSamples)throw Error('回避比較の区間数が不正または上限超過です');
 let totalKm=0,gapKm=0,last=null;const stages=[];
 for(let i=0;i<sections.length;i++){
  const s=sections[i],p=s?.points;if(typeof s?.type!=='string'||!Array.isArray(p)||p.length<2||!p.every(W.valid))throw Error('回避比較の区間座標が不正です');
  if(last){const gap=R.km(last,p[0]);if(gap>.15)throw Error('経路に未接続区間があります');gapKm+=gap;totalKm+=gap}
  const edges=[];let length=0;
  for(let j=1;j<p.length;j++){const d=R.km(p[j-1],p[j]);if(d>0){edges.push({a:p[j-1],b:p[j],start:length,end:length+d});length+=d}}
  if(length<=0){if(fixed(s)) {last=p.at(-1);continue}throw Error('距離のない区間があります');}
  stages.push({index:i,type:s.type,fixed:fixed(s),start:totalKm,length,edges,count:1});totalKm+=length;last=p.at(-1);
 }
 if(!stages.length)throw Error('走行距離を確認できません');
 const target=Math.min(POLICY.maxSamples,Math.max(stages.length,Math.ceil(totalKm/POLICY.spacingKm)));
 let count=stages.length;
 while(count<target){let best=stages[0];for(const s of stages)if(s.length/s.count>best.length/best.count)best=s;best.count++;count++}
 const samples=[];
 for(const s of stages){let j=0;for(let i=0;i<s.count;i++){const weightKm=s.length/s.count,d=(i+.5)*weightKm;while(j<s.edges.length-1&&s.edges[j].end<d)j++;const e=s.edges[j],t=Math.max(0,Math.min(1,(d-e.start)/(e.end-e.start)));samples.push({point:e.a.map((v,k)=>v+(e.b[k]-v)*t),distanceKm:s.start+d,weightKm,stageIndex:s.index,fixed:s.fixed})}}
 return {totalKm,gapKm,samples};
}
const codes=new Set([0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99]);
const validForecast=f=>!!f&&[f.precipitation,f.precipitation_probability,f.weather_code].every(Number.isFinite)&&codes.has(f.weather_code)&&f.precipitation>=0&&f.precipitation_probability>=0&&f.precipitation_probability<=100;
const wet=f=>validForecast(f)&&(f.precipitation>0||f.precipitation_probability>=50||[51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99].includes(f.weather_code));
const severe=f=>validForecast(f)&&(f.precipitation>=5||[95,96,99].includes(f.weather_code));
function score(rows,plan){let wetKm=0,severeKm=0,exposure=0,unknownKm=0,unknown=0,fixedWetKm=0;for(const row of rows){const f=row.forecast,w=row.weightKm;if(!validForecast(f)){unknown++;unknownKm+=w;continue}if(wet(f)){wetKm+=w;if(row.fixed)fixedWetKm+=w}if(severe(f))severeKm+=w;exposure+=w*(f.precipitation_probability/100+Math.min(10,f.precipitation)/5+(wet(f)?1:0)+([95,96,99].includes(f.weather_code)?3:0))}
 return {totalKm:plan.totalKm,gapKm:plan.gapKm,wetKm,severeKm,exposure,unknown,unknownKm,fixedWetKm,samples:rows.length};}
function areas(rows,stops,sections){
 const protectedPoints=[...stops,...sections.flatMap(s=>[s.points[0],s.points.at(-1)])],out=[];
 const sorted=rows.filter(r=>!r.fixed&&wet(r.forecast)).sort((a,b)=>Number(severe(b.forecast))-Number(severe(a.forecast))||b.forecast.precipitation-a.forecast.precipitation||b.forecast.precipitation_probability-a.forecast.precipitation_probability);
 for(const r of sorted){if(out.length>=POLICY.maxAreas)break;if(protectedPoints.some(p=>R.km(p,r.point)<POLICY.stopBufferKm)||out.some(n=>n.stageIndex===r.stageIndex&&R.km(n.point,r.point)<3.5))continue;out.push({stageIndex:r.stageIndex,point:r.point.slice(),radius:POLICY.radius})}return out;
}
function preservesStages(base,candidate){
 const a=base?.sections,b=candidate?.sections;if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
 return a.every((s,i)=>{const t=b[i],p=s.points,q=t?.points;if(!t||s.type!==t.type||fixed(s)!==fixed(t)||!Array.isArray(q)||q.length<2||!q.every(W.valid))return false;
  if(fixed(s))return p.length===q.length&&p.every((v,j)=>v[0]===q[j][0]&&v[1]===q[j][1]);
  return R.km(p[0],q[0])<=.15&&R.km(p.at(-1),q.at(-1))<=.15;
 });
}
function prefer(base,candidate,maxDistanceKm=Infinity){return base.unknown===0&&candidate.unknown===0&&candidate.totalKm<=Math.min(maxDistanceKm,base.totalKm*(1+POLICY.maxExtraRatio),base.totalKm+POLICY.maxExtraKm)+1e-6&&candidate.severeKm<=base.severeKm+1e-6&&candidate.wetKm+POLICY.minImprovementKm<base.wetKm&&candidate.exposure<base.exposure}
async function search({baseline,stops,depart,averageKmh=35,client,query,validate,current=()=>true,onProgress=()=>{},signal,maxDistanceKm=Infinity}){
 if(!Array.isArray(stops)||stops.length<2||!stops.every(W.valid)||typeof query!=='function'||typeof validate!=='function'||typeof client?.get!=='function'||!(maxDistanceKm>0))throw Error('雨雲回避の検索条件が不正です');
 const check=()=>{if(signal?.aborted||!current())throw Error('雨雲回避検索を中止しました')};
 const notify=(phase,message,extra={})=>{check();onProgress({phase,message,...extra})};
 async function evaluate(route,phase){check();const plan=prepare(route),rows=R.itinerary(plan,{depart,averageKmh});const data=await R.collect(rows,client,{signal,onProgress:(done,total)=>notify(phase,'降雨予報 '+done+'/'+total,{done,total})});check();return {route,rows:data.rows,score:score(data.rows,plan)}}
 notify('baseline','元の経路の降雨予報を確認中');const base=await evaluate(baseline,'baseline-weather');let best=base,attempts=0;const rejected=[];
 const result=reason=>({baseline,route:best.route,base:base.score,best:best.score,baseRows:base.rows,rows:best.rows,improved:best!==base,attempts,rejected,reason});
 if(base.score.unknown)return result('予報不足のため元の経路を保持');
 if(base.score.wetKm<=POLICY.minImprovementKm)return result('顕著な降雨予測なし');
 const avoid=areas(base.rows,stops,baseline.sections);
 const requests=[{alternativeIndex:1,stageNogos:[]}];
 requests.push(avoid.length?{alternativeIndex:0,stageNogos:avoid}:{alternativeIndex:2,stageNogos:[]});
 for(const option of requests){check();attempts++;notify('route','雨雲回避候補 '+attempts+'/'+requests.length,{attempt:attempts});
  try{const route=await query(option,{signal,baseRows:base.rows});check();if(!preservesStages(baseline,route)||!(await validate(route))){check();rejected.push('区間構造・通行条件・経由地の検証不合格');continue}
   check();const candidate=await evaluate(route,'candidate-weather');if(prefer(base.score,candidate.score,maxDistanceKm)&&(best===base||candidate.score.exposure<best.score.exposure)){best=candidate}else rejected.push('降雨改善・距離・予報条件を満たさない');
  }catch(e){check();rejected.push(String(e?.message||e).slice(0,180))}
 }
 return result(best===base?'改善を確認できる候補なし・元の経路を保持':'降雨予測の少ない候補あり');
}
const api={POLICY,prepare,validForecast,wet,severe,score,areas,preservesStages,prefer,search};root.BNaviWeatherAvoid=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
