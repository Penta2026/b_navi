/* Phase 1: shared regional itinerary planning, NOT a navigable route.
 * No network, BRF edits, map adoption or fabricated road geometry.
 * Geography is a coarse hint; every crossing requires an audited adapter.
 */
(function(root){
'use strict';
const VEHICLES=[0,1,2],ISLANDS=['honshu','shikoku','kyushu','hokkaido'];
const SEEDS={honshu:[36.1,138.1],shikoku:[33.8,133.4],kyushu:[32.8,130.8],hokkaido:[43.5,142.4]};
const stems=['50','125','big'],guideStyles=['beginner','general','explore','fasttravel_priority'],digStyles=['smart','adventure','luxury'];
const POLICY_DATE='2026-12-17';
const jb='https://www.jb-honshi.co.jp/customer_index/guide/faq/qa_riyo.html',small='https://www.jb-honshi.co.jp/customer_index/guide/zihodo/',nexco='https://www.w-nexco.co.jp/faq/09/motorcycle/';
const edge=(id,a,b,kind,vehicles,name,ports,source,adapter)=>Object.freeze({id,a,b,kind,vehicles:Object.freeze(vehicles),name,ports:Object.freeze(ports),source,adapter,paid:true,confirmationRequired:true,checkedDate:POLICY_DATE,operatingStatus:'unverified'});
const ferry=(id,a,b,name,ports,source)=>edge(id,a,b,'ferry',[0,1,2],name,ports,source,'ferry-reference-pending');
const CROSSINGS=Object.freeze([
 edge('shimanami-moped','honshu','shikoku','moped-bridge',[0,1],'しまなみ原付通路',['尾道側','今治側'],small,'shimanami-web'),
 edge('shimanami-highway','honshu','shikoku','highway',[2],'しまなみ高速道路',['尾道側','今治側'],jb,'shimanami-big'),
 edge('seto-highway','honshu','shikoku','highway',[2],'瀬戸大橋',['児島側','坂出側'],jb,'highway-audit-pending'),
 edge('akashi-naruto','honshu','shikoku','highway',[2],'明石海峡大橋・大鳴門橋',['神戸側','鳴門側'],jb,'highway-audit-pending'),
 edge('kanmon-walk','honshu','kyushu','push-walk',[0],'関門トンネル人道',['下関側人道入口','門司側人道入口'],nexco,'kanmon-push'),
 edge('kanmon-road','honshu','kyushu','road-tunnel',[1,2],'関門トンネル車道',['下関側車道入口','門司側車道入口'],nexco,'kanmon-road'),
 edge('kanmon-highway','honshu','kyushu','highway',[2],'関門橋',['下関側','門司側'],nexco,'kanmon-highway-preview'),
 ferry('hiroshima-matsuyama','honshu','shikoku','広島・松山フェリー',['広島港','松山観光港'],'https://setonaikaikisen.co.jp/kouro/cruise/'),
 ferry('kure-matsuyama','honshu','shikoku','呉・松山フェリー',['呉港','松山観光港'],'https://setonaikaikisen.co.jp/kouro/cruise/'),
 ferry('yanai-mitsuhama','honshu','shikoku','柳井・三津浜フェリー',['柳井港','三津浜港'],'https://boyoferry.co.jp/c_fare_a.html'),
 ferry('kobe-takamatsu','honshu','shikoku','神戸・高松フェリー',['神戸港','高松港'],'https://ferry.co.jp/home/kobe-takamatsu/'),
 ferry('misaki-saganoseki','shikoku','kyushu','国道九四フェリー',['三崎港','佐賀関港'],'https://www.koku94.jp/price'),
 ferry('aomori-hakodate','honshu','hokkaido','青函フェリー',['青森港','函館港'],'https://www.seikan-ferry.co.jp/fare/')
]);
function profileFor(vehicle,journey,style){
 if(!VEHICLES.includes(vehicle))throw Error('車種が不正です');
 if(journey==='guide'&&guideStyles.includes(style)&&(style!=='fasttravel_priority'||vehicle===2))return 'bn_'+stems[vehicle]+'_'+style;
 if(journey==='dig'&&digStyles.includes(style))return 'bn_'+stems[vehicle]+'_dig_'+style;
 throw Error('走り方が未登録です');
}
function valid(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154;}
function inside(p,ring){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
 const a=ring[i],b=ring[j];if((a[0]>p[0])!==(b[0]>p[0])&&p[1]<(b[1]-a[1])*(p[0]-a[0])/(b[0]-a[0])+a[1])hit=!hit;
 }return hit;}
function distanceToRing(p,ring){const y=111195,x=y*Math.cos(p[0]*Math.PI/180);let min=Infinity;
 for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],ax=(a[1]-p[1])*x,ay=(a[0]-p[0])*y,dx=(b[1]-a[1])*x,dy=(b[0]-a[0])*y,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/l)):0;min=Math.min(min,Math.hypot(ax+t*dx,ay+t*dy));}return min;}
function makeLandHints(data,{uncertaintyMeters=2000}={}){
 if(!Number.isFinite(uncertaintyMeters)||uncertaintyMeters<2000)throw Error('粗い海岸線の不確実幅を縮小できません');
 if(data?.version!==1||!Array.isArray(data.lines))throw Error('海岸線参考資料がありません');
 const closed=data.lines.filter(r=>Array.isArray(r)&&r.length>=4&&r.every(valid)&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]);
 const rings={};for(const land of ISLANDS){
  const matches=closed.filter(r=>inside(SEEDS[land],r));
  if(matches.length!==1)throw Error('主要島の参考輪郭を確認できません：'+land);
  rings[land]=matches[0];
 }
 if(new Set(Object.values(rings)).size!==ISLANDS.length)throw Error('島の参考輪郭が重複しています');
 return p=>{
  if(!valid(p))throw Error('座標が不正です');
  const found=ISLANDS.filter(land=>inside(p,rings[land]));
  const distance=Math.min(...ISLANDS.map(land=>distanceToRing(p,rings[land])));
  return {region:found.length===1&&distance>=uncertaintyMeters?found[0]:null,coarseRegion:found.length===1?found[0]:null,source:'Natural Earth 1:50m / coarse hint only',uncertain:found.length!==1||distance<uncertaintyMeters,coastDistanceMeters:Math.round(distance)};
 };
}
function candidates(from,to,vehicle,{ferryPolicy='alternative',highwayPolicy='ask',excluded=[]}={}){
 if(!ISLANDS.includes(from)||!ISLANDS.includes(to)||!VEHICLES.includes(vehicle)||!['alternative','avoid','prefer'].includes(ferryPolicy)||!['ask','allow','avoid'].includes(highwayPolicy)||!Array.isArray(excluded))throw Error('横断条件が不正です');
 if(from===to)return [];
 const available=CROSSINGS.filter(e=>e.vehicles.includes(vehicle)&&!excluded.includes(e.id)&&!(ferryPolicy==='avoid'&&e.kind==='ferry')&&!(highwayPolicy==='avoid'&&e.kind==='highway'));
 const orient=(e,land)=>({...e,from:land,to:e.a===land?e.b:e.a,entry:e.a===land?e.ports[0]:e.ports[1],exit:e.a===land?e.ports[1]:e.ports[0]});
 const direct=available.filter(e=>(e.a===from&&e.b===to)||(e.b===from&&e.a===to)).map(e=>[orient(e,from)]);
 // A land detour via Honshu is a valid candidate for Shikoku-Kyushu even
 // when ferries are permitted. No arbitrary midpoint or road line.
 const via=[];
 for(const e of available.filter(e=>e.a===from||e.b===from)){
  const first=orient(e,from);if(first.to===to)continue;
  for(const f of available.filter(f=>(f.a===first.to&&f.b===to)||(f.b===first.to&&f.a===to)))via.push([first,orient(f,first.to)]);
 }
 const plans=[...direct,...via].map(crossings=>({crossings,ferryCount:crossings.filter(e=>e.kind==='ferry').length,highwayCount:crossings.filter(e=>e.kind==='highway').length,requiresApproval:true,navigable:false,requiresRoadCalculation:true}));
 // Merely a search order, NOT fastest/shortest/cost ranking.
 plans.sort((a,b)=>(ferryPolicy==='prefer'?Number(b.ferryCount>0)-Number(a.ferryCount>0):Number(a.ferryCount>0)-Number(b.ferryCount>0))||a.crossings.length-b.crossings.length||a.highwayCount-b.highwayCount);
 return plans;
}
function plan({points,regions,vehicle,journey,style,options={},ferryPolicy='alternative',highwayPolicy='ask',excluded=[]}){
 if(!Array.isArray(points)||points.length<2||points.length>52||!points.every(valid)||!Array.isArray(regions)||regions.length!==points.length||regions.some(r=>r!==null&&!ISLANDS.includes(r)))throw Error('旅程が不正です');
 if(!options||typeof options!=='object'||Array.isArray(options))throw Error('追加設定が不正です');
 if(journey==='dig'&&(points.length<3||points[0][0]!==points.at(-1)[0]||points[0][1]!==points.at(-1)[1]))throw Error('ディグは拠点へ戻る周遊のみ');
 const profile=profileFor(vehicle,journey,style);
 // Validate policies even on same-land trips.
 candidates('honshu','honshu',vehicle,{ferryPolicy,highwayPolicy,excluded});
 const legs=points.slice(1).map((to,i)=>{
  const from=points[i],a=regions[i],b=regions[i+1],base={index:i+1,from:[...from],to:[...to],fromRegion:a,toRegion:b};
  if(a===null||b===null)return {...base,type:'unresolved',candidates:[],reason:'島の判定が不確実。道路・港接続を照合するまで自動横断しない'};
  if(a===b)return {...base,type:'road',candidates:[],reason:'既存BRFで通常計算'};
  const paths=candidates(a,b,vehicle,{ferryPolicy,highwayPolicy,excluded});
  return {...base,type:paths.length?'crossing':'unresolved',candidates:paths,reason:paths.length?'候補のみ。接続道路・運航・通行規制の照合が必要':'登録済みの許可横断候補なし'};
 });
 return {version:1,vehicle,journey,style,profile,options:JSON.parse(JSON.stringify(options)),ferryPolicy,highwayPolicy,legs,navigable:false,needsVerification:true};
}
// A coarse interior match near the coast may be used only as a Kanmon
// planning hint, never as a road or a permission. Every road remains audited.
function kanmonLandHint(hint,point){
 const h=hint(point);
 if(h.region||!h.coarseRegion)return h;
 const [lat,lon]=point;
 const honshu=h.coarseRegion==='honshu'&&lat>=34.05&&lat<=37.5&&lon>=130.85&&lon<=137.5;
 const kyushu=h.coarseRegion==='kyushu'&&((lat>=30.9&&lat<=33.90&&lon>=129.5&&lon<=131.9)||(lat>33.90&&lat<=33.950&&lon>=130.94&&lon<=131.08));
 return honshu||kyushu?{...h,region:h.coarseRegion,uncertain:true,referenceOnly:true}:h;
}
const api={POLICY_DATE,CROSSINGS,profileFor,makeLandHints,kanmonLandHint,candidates,plan};
root.BNaviRegionalRoutePlan=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
