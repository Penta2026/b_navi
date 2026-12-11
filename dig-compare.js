/* Session-only comparison of DIG routes with identical non-style conditions. */
(function(root){'use strict';
const styles=['smart','adventure','luxury'];
const colors={smart:'#2585ba',adventure:'#d48a26',luxury:'#9661c1'};
const labels={smart:'SMART — 快走',adventure:'ADVENTURE — 探検',luxury:'LUXURY — 景観'};
const terrains=['auto','mountain','coast','river'];
const terrainLabels={auto:'おまかせ',mountain:'山道',coast:'海沿い',river:'川沿い'};
const palette={smart:['#2585ba','#145a90','#009da7','#5367c7'],adventure:['#d48a26','#a95716','#e24e32','#a88c00'],luxury:['#9661c1','#a83d88','#6c44aa','#df639b']};
function key(stops,vehicle,preferences){const {terrain,coast,mountain,river,...other}=preferences||{};return JSON.stringify([stops,Number(vehicle),other])}
function id(style,terrain='auto'){return style+':'+terrain}
function create(){let context=null;const records=new Map(),shown=new Set();let enabled=false;
 function reset(){context=null;records.clear();shown.clear();enabled=false}
 function sync(k){if(context!==k){reset();context=k}}
 function put(k,style,result,index=0,terrain='auto'){sync(k);if(!styles.includes(style)||!terrains.includes(terrain)||!result?.candidates?.[index])return false;const rid=id(style,terrain);records.set(rid,{style,terrain,result,index});shown.add(rid);return true}
 function select(k,style,index,terrain='auto'){if(k!==context)return false;const r=records.get(id(style,terrain));if(!r?.result.candidates[index])return false;r.index=index;return true}
 function rows(k){return k===context?styles.flatMap(style=>terrains.map(terrain=>id(style,terrain))).filter(rid=>records.has(rid)).map(rid=>{const r=records.get(rid),c=r.result.candidates[r.index];return {...r,id:rid,label:labels[r.style]+' ／ '+terrainLabels[r.terrain],color:palette[r.style][terrains.indexOf(r.terrain)],candidate:c,visible:shown.has(rid)}}):[]}
 function visible(rid,on){if(styles.includes(rid))rid=id(rid);if(records.has(rid)){if(on)shown.add(rid);else shown.delete(rid)}}
 function paths(k){if(!enabled)return [];const out=[],bridges=new Set();for(const r of rows(k))if(r.visible){const sections=r.candidate.sections||[{type:'road',points:r.candidate.track.points}];for(const s of sections){if(s.type==='bridge'){const direct=JSON.stringify(s.points),reverse=JSON.stringify(s.points.slice().reverse());const id=direct<reverse?direct:reverse;if(bridges.has(id))continue;bridges.add(id);out.push({...s});}else out.push({...s,type:'road',color:r.color,width:5});}}return out}
 return {reset,sync,put,select,rows,visible,paths,isEnabled:()=>enabled,setEnabled:v=>{enabled=!!v}};
}
const api={key,create,styles,colors,labels};root.BNaviDigCompare=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
